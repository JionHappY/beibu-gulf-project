<script setup lang="ts">
/**
 * 航线分析业务页（Cesium 引擎驱动）：
 * 控制面板（右上图层控制上方 4×4）选点 → 调 /route/path（Nest + pgRouting）→
 * 路径线 + 端点标记图层；左栏为结果摘要面板。
 * 选点双入口：POI 搜索（Nest /route/pois，2026-09-30 自老选址域迁入）或地图点击（限钦北防三市，见 RouteControlPanel）。
 * 引擎固定 3D（Cesium）：由路由 meta.engine='3d' 经 App 路由守卫统一驱动，本页不再自行切换/还原，
 * 与浸没分析一致——同为 3D 的路由互切时 UnifiedMap 直接复用同一 Viewer，不卸载、不重建上下文。
 * 路径线/端点图层走 BLM 注册（双引擎通用，本页不再暴露 OL 链路）。
 */
import { computed, onUnmounted, type Ref, ref, watch } from 'vue'

import {
  AppLayout,
  GCSPanel,
  isImageOverlayCapable,
  isTiles3DCapable,
  StackSlot,
  tallyGroups,
  type TilesetJson,
  toDataUri,
  useMapControls,
  useOwnedLayers,
  useSecondaryConsole,
  useStackablePanels,
} from '@/core'
import {
  DEFAULT_LAYER_ORDER,
  isFiniteLngLat,
  loadStatic,
  logger,
  showToast,
  useStretchedFourByEightHeight,
  useTopPanelOffset,
} from '@/shared'
import { useMapStore, useTaskStore } from '@/stores'
import type {
  MapRenderer,
  RouteOrigin,
  RoutePathResult,
  RouteQueryPayload,
  RouteReachableItem,
} from '@/types'
import { pingluImageryIndexSchema, tilesetJsonSchema } from '@/types/schemas'
import type { TaskSlot } from '@/types/task'

import RouteControlPanel from './components/RouteControlPanel.vue'
import RouteReachabilityPanel from './components/RouteReachabilityPanel.vue'
import { fitViewForPath } from './composables/pathFit'
import {
  ROUTE_ENDPOINT_LAYER_ID,
  ROUTE_PATH_LAYER_ID,
  useRouteLayer,
} from './composables/useRouteLayer'
import { BEIBU_TILES, beibuTilesLayerId, prepareBeibuTileset } from './constants/beibu3dTiles'
import {
  PINGLU_GROUPS,
  PINGLU_HUB_MAX_SSE,
  PINGLU_IMAGERY_INDEX_URL,
  PINGLU_IMAGERY_LAYER_PREFIX,
  PINGLU_TILESET_URL,
  type PingluImageryIndex,
  pingluLayerId,
  preparePingluHubTileset,
} from './constants/pingluTiles'

/*
 * 平陆运河 3D Tiles 图层（v5：由单个 `pinglu-hubs` 总开关拆成按分组多个图层）。
 *
 * 瓦片集是一棵树，整包加载时用户只能全开全关；「只看青年枢纽」「只看桥」是实际诉求，
 * 故按分组派生后各自成层。派生机制在 core（通用、零业务语义），本页的分组定义在
 * ./constants/pingluTiles（业务语义收口于 business 层）。
 */

/** 影像块图层 id（异步注册，供图层面板 layer-order 用） */
const imageryLayerIds = ref<string[]>([])
/**
 * 本页图层的归属登记（结构约束）：注册即登记，注销由作用域销毁统一负责。
 * 页面因此不需要、也不应该自己调 `manager.remove` —— 这是 921→924 四轮都在
 * 同一个点（本页）复发的那类「注册了没人清」的根因收口。
 */
const ownedLayers = useOwnedLayers('route-analysis')

/**
 * 航线图层的 owner 册在**页面作用域**创建（不是在面板里）——
 *
 * 移动端「收起控制台」会卸载面板（旧抽屉时代 `v-if="open"` 的约束仍成立），
 * 若归属建在面板上，航线图层会随面板一起被 `onScopeDispose` 清掉，而**页面还在、
 * 后端任务照旧跑** ⇒ 用户看到「查询在跑、图上没有线」（N-08）。
 * 图层归属必须与业务同寿，故由页面建册、面板只消费。
 */
const { updateRouteLayers, clearRouteLayers, updateReachableLayer, clearReachableLayer } =
  useRouteLayer()
const { openConsole } = useSecondaryConsole()
/** 当前渲染器是否支持影像块（局部变量收窄，避免属性访问在能力检查里失去 narrowing） */
function canOverlayImagery(): boolean {
  const r = mapStore.currentRenderer
  return !!r && isImageOverlayCapable(r)
}

/**
 * 注册三个枢纽的离线影像块。索引拉取是异步的，且期间渲染器可能被切换，
 * 故注册前再验一次能力，避免把图层登记到已换成 2D 的渲染器上。
 */
/**
 * 🔴 页面是否已卸载。`BusinessLayerManager` 是 App 级 provider（见 `App.vue`），
 * 业务页卸载不会连带清掉它登记的图层；而两处注册都是 `await fetch` 之后才
 * `register`——若只靠 `onUnmounted` 里停 watch，卸载前已发出、卸载后才回来的
 * 那一轮仍会把图层永久挂到别人页面上（3D→3D 互切不重建渲染器，watch 也不触发）。
 */
let disposed = false
/**
 * 本页静态资产请求的取消源（F7）：三处资源加载统一走 loadStatic 并带 signal，
 * onUnmounted abort——离页后未完成的反序列化/注册不再发生（与 disposed 标志互补：
 * 标志挡注册，signal 直接取消在飞请求）。
 */
const staticAbort = new AbortController()

/** 本页两处 tileset.json 静态请求共用：signal 取消源 + schema 单源 */
function loadTileset(url: string) {
  return loadStatic(url, { signal: staticAbort.signal, schema: tilesetJsonSchema })
}

/** 异步回来后渲染器是否仍是同一实例且具备 3D Tiles 能力（两处注册共用） */
function isSameUsableRenderer(renderer: NonNullable<typeof mapStore.currentRenderer>): boolean {
  return !disposed && mapStore.currentRenderer === renderer && isTiles3DCapable(renderer)
}

async function registerImageryLayers(): Promise<void> {
  if (imageryLayerIds.value.length > 0) return
  if (disposed) return
  if (!canOverlayImagery()) return
  try {
    const index: PingluImageryIndex = await loadStatic(PINGLU_IMAGERY_INDEX_URL, {
      signal: staticAbort.signal,
      schema: pingluImageryIndexSchema,
    })
    if (disposed || !canOverlayImagery()) return
    // 局部 ids 收齐后整体赋值：中途抛错/被拒时不把半截 id 留在册上——
    // 旧实现逐条追加，失败后「已注册」判定仍为假，切 2D 不清理、补注册还会重复追加
    const ids: string[] = []
    for (const t of index.tiles) {
      const id = PINGLU_IMAGERY_LAYER_PREFIX + t.name
      const ok = ownedLayers.register(id, {
        label: `${t.label}影像`,
        layerType: 'imageOverlay',
        data: {
          url: `/static/pinglu/imagery/${t.file}`,
          bbox: t.bbox,
          size: [t.width, t.height],
        },
        // 默认开：该图与 3D Tiles 同源同坐标系，用于对照核验模型落位；不需要时在面板关掉
        visible: true,
      })
      if (ok) ids.push(id)
    }
    imageryLayerIds.value = ids
  } catch (e) {
    logger.warn('[RouteAnalysis] 离线影像索引加载失败（已跳过影像图层）:', e)
  }
}

const mapStore = useMapStore()
const taskStore = useTaskStore()
const topOffsetY = useTopPanelOffset()
// 右侧 4×4 控制块 + 0.2 Cell 间距 + 4×4 图层块；结果面板拉伸到同一底边
const resultPanelHeight = useStretchedFourByEightHeight()
const { flyTo } = useMapControls()

// 路径结果面板共用堆叠拖拽（与预测/选址/分流同一方法）
const STACKABLE_PANELS = [{ id: 'result', label: '路径结果' }]
const { stackItems, isStacked, onDrop, restore } = useStackablePanels(STACKABLE_PANELS)

/** v4：本页路由标识（taskStore 按 route 分槽的 key；与 manifest.path 一致） */
const ROUTE_PATH = '/route-analysis'

/** v4：本路由的任务槽（供面板判定拖拽锁定态） */
const routeTaskSlot = computed<TaskSlot | null>(() => taskStore.getSlot(ROUTE_PATH))

/**
 * v4：面板被拖入投递区 ⇒ 该路由的任务「让位排队」。
 *
 * ## 语义（2026-09-19 用户澄清后定稿）
 *
 * 拖拽**不改变面板的显示**（面板始终在原位），它改变的是任务优先级：
 * 该任务从"当前路由任务（high，插队）"降为"后台任务（normal，排队）"。
 * 而优先级由 `taskStore.submit` 的 `route === currentRoute ? 'high' : 'normal'`
 * 自动决定 —— 所以切走后它自然降级、切回来自然升级，**无需任何取回动作**。
 *
 * `setDocked(true)` 只做两件事：① 记录"用户主动让位过"这一审计信息；
 * ② 作为导航环「停靠中保留」的判据。它**不驱动面板显隐**。
 *
 * ## 无槽时为什么给提示而不是静默
 *
 * 用户拖拽的意图是"丢到后台"，若什么都不发生会以为是 bug。
 * 明确告知"先点开始查询"才是诚实反馈。
 */
function handleDock(): void {
  const slot = routeTaskSlot.value
  if (!slot) {
    showToast('请先点击「开始查询」，之后即可把面板拖到后台运行', 'warning')
    return
  }
  taskStore.setDocked(ROUTE_PATH, true)
}

/** 查询摘要（panel emit 汇聚；null = 尚无结果） */
interface RouteSummary {
  fromName: string
  toName: string
  totalKm: number
  totalMin: number
  segCount: number
  totalWithSnapKm: number
  edgeCount: number
  pointCount: number
  mode: RoutePathResult['mode'] | null
  snapFromKm: number
  snapToKm: number
  segments: Array<{ distanceKm: number; durationMin: number; edgeCount: number }>
  /** 起点坐标：时间可达设施的圆心；旧 payload 无此字段时入口不出现 */
  origin?: RouteOrigin
}

const summary = ref<RouteSummary | null>(null)
/** 最近一次查询失败的可读原因；null = 既无结果也无错误（首次进入/已清除） */
const resultError = ref<{ message: string; retryable: boolean } | null>(null)
/** 时间可达设施的圆心：随查询结果落定；面板只能从这里取起点，不读面板内部状态 */
const reachableOrigin = ref<RouteOrigin | null>(null)
const routeModeLabel = computed(() =>
  summary.value?.mode === 'time' ? '最快' : summary.value?.mode === 'distance' ? '最短' : '—'
)

function handleQueryResult(payload: RouteQueryPayload): void {
  const { segments, pointCount, fromName, toName, origin } = payload
  const netM = segments.reduce((s, seg) => s + seg.distanceM, 0)
  const snapFromM = segments.reduce((s, seg) => s + seg.snapDistanceM.from, 0)
  const snapToM = segments.reduce((s, seg) => s + seg.snapDistanceM.to, 0)
  summary.value = {
    fromName,
    toName,
    // 主行只合计路网里程；接驳单独透出，不与路网里程混算
    totalKm: netM / 1000,
    totalMin: segments.reduce((s, seg) => s + seg.durationMin, 0),
    segCount: segments.length,
    totalWithSnapKm: (netM + snapFromM + snapToM) / 1000,
    edgeCount: segments.reduce((s, seg) => s + seg.edgeCount, 0),
    pointCount,
    mode: segments[0]?.mode ?? null,
    snapFromKm: snapFromM / 1000,
    snapToKm: snapToM / 1000,
    segments: segments.map((seg) => ({
      distanceKm: seg.distanceM / 1000,
      durationMin: seg.durationMin,
      edgeCount: seg.edgeCount,
    })),
    origin,
  }
  reachableOrigin.value = origin ?? null
  // 新结果换起点：上一轮可达点不再属于当前路径，先清层（面板仍开着会自行重算）
  clearReachableLayer()
  resultError.value = null
  // 查询完成后把整条路径纳入视野：旧行为相机停在最后一次选点的终点（默认 5km 高度），
  // 111km 路线只看得见末端。高度由 bbox 推导，2D 由渲染器按 heightToZoom 反推。
  const view = fitViewForPath(
    segments.flatMap((s) => s.coordinates),
    netM
  )
  if (view) flyTo(view.center, { height: view.height })
  logger.debug(`[RouteAnalysis] 查询完成: ${segments.length} 段 / ${pointCount} 点`)
}

function handleCleared(): void {
  summary.value = null
  resultError.value = null
  reachableOrigin.value = null
  clearReachableLayer()
}

/** 结果面板入口：只有新结果带起点坐标时才出现（旧结果/失败态无圆心可用） */
function openReachability(): void {
  if (!reachableOrigin.value) return
  openConsole('reachable')
}

function handleReachableResults(items: RouteReachableItem[]): void {
  updateReachableLayer(items)
}

function handleReachableSelect(item: RouteReachableItem): void {
  flyTo([item.lng, item.lat], { height: 4000 })
}

function closeReachability(): void {
  clearReachableLayer()
  openConsole('layers')
}

/** 查询失败/不可达：保留错误原因，页面据此给重试出口（不可达时不给重试按钮） */
function handleQueryCleared(payload: { message: string; retryable: boolean }): void {
  summary.value = null
  resultError.value = payload
  reachableOrigin.value = null
  clearReachableLayer()
}

function retryQuery(): void {
  void panelRef.value?.retryQuery()
}

// ---- 地图点击 → 面板选点（渲染器 click 事件；命中要素或空白区均回传坐标） ----

const panelRef = ref<InstanceType<typeof RouteControlPanel> | null>(null)

function handleRendererClick(event: CustomEvent<{ coordinate: [number, number] | null }>): void {
  const coordinate = event.detail?.coordinate
  if (!coordinate || !Array.isArray(coordinate) || coordinate.length < 2) return
  const lng = Number(coordinate[0])
  const lat = Number(coordinate[1])
  if (!isFiniteLngLat({ lng, lat })) return
  void panelRef?.value?.handleMapPick(lng, lat)
}

// 拾取监听跟随渲染器实例全生命周期（onMounted 一次性注册有两个丢失窗口：
// ①渲染器异步初始化晚于挂载时 getRenderer() 为 null 静默 return；
// ②引擎切换重建渲染器后旧监听随旧实例销毁、新实例无监听——拾取永久失效。
// watch mapStore.currentRenderer 同时覆盖初次就绪与切换重建，immediate 兜挂载前就绪）
//
// ⚠️ 退出时必须解绑（2026-09-11 补）：渲染器是**单例复用**（mapStore.currentRenderer 跨页面
// 存活），若不摘，离页后该 renderer 仍持有本组件的 handleRendererClick 闭包 ⇒
// ①组件实例无法 GC（闭包捕获 panelRef 等）；②在别的业务页点地图会触发本页已卸载的回调。
// 与 CesiumRenderer 的 webglcontextlost / camera.changed 同一类泄漏模式（add 无 remove）。
const stopRendererWatch = watch(
  () => mapStore.currentRenderer,
  (renderer, old) => {
    old?.off?.('click', handleRendererClick)
    renderer?.on?.('click', handleRendererClick)
  },
  { immediate: true }
)

// ---- 平陆运河 3D Tiles 图层（3D Only，按分组拆开） ----
// 与浸没分析的水面/DEM 同款：能力守卫驱动（isTiles3DCapable），业务页不做 getType() 引擎判断。
// 瓦片定位完全由 tileset.json 自带 transform 决定，前端只负责挂载与显隐。
//
// v5：整包 → 5 个分组。派生 tileset 是异步的（要先取一次完整 tileset.json 当模板），
// 故注册整体放进 async 函数，且中途渲染器可能被切走 ⇒ 每步前后都重验能力。
/** 已注册的分组图层 id（非空 ⇔ 已注册；供切引擎时成组清理） */
const pingluLayerIds = ref<string[]>([])

async function registerPingluGroups(): Promise<void> {
  if (pingluLayerIds.value.length > 0) return
  if (disposed) return
  const renderer = mapStore.currentRenderer
  if (!renderer || !isTiles3DCapable(renderer)) return
  try {
    // 取一次完整 tileset 作模板（派生只裁子树，不重新计算任何变换）
    const template: TilesetJson = await loadTileset(PINGLU_TILESET_URL)

    // 异步期间渲染器可能被切走（切 2D / 换实例）或页面已卸载——注册前重验
    if (!isSameUsableRenderer(renderer)) return

    const { counts, unassigned } = tallyGroups(template, PINGLU_GROUPS)
    if (unassigned.length) {
      // 新增瓦片未归属任何分组 ⇒ 界面上不可见。不抛错（不影响其余分组），但必须留痕
      logger.warn('[RouteAnalysis] 3D Tiles 存在未归属分组的内容，将不会在图层中显示:', unassigned)
    }

    const ids: string[] = []
    for (const group of PINGLU_GROUPS) {
      // 派生（含统一 LOD 口径）：2026-10-05 起枢纽自带的「地形与边坡」(z1) 放行
      // ——那是周边高边坡多级台阶的唯一载体，剔除后枢纽整圈没有台阶（用户裁定）。
      // 判据、沿革与回退方式见 constants/pingluTiles 的 PINGLU_DERIVE_OPTIONS。
      // 派生 + GE 校正 + 统一 LOD 切换口径都在本函数里（判据见 constants/pingluTiles
      // 的 preparePingluHubTileset）——页面不再手拼链，链里漏一步单测会红。
      const derived = preparePingluHubTileset(template, group)
      if (!derived) {
        logger.warn(`[RouteAnalysis] 3D Tiles 分组「${group.label}」无命中内容，已跳过`)
        continue
      }
      const id = pingluLayerId(group.id)
      try {
        ownedLayers.register(id, {
          label: `平陆运河 · ${group.label}`,
          layerType: '3dtiles',
          // Data URI：派生结果含绝对 uri，Cesium 的 isDataUri 分支 basePath 为空也不影响
          data: { url: toDataUri(derived), maximumScreenSpaceError: PINGLU_HUB_MAX_SSE },
          // 默认开：与改造前「一个总开关全开」的行为一致，避免用户以为模型消失了
          visible: true,
        })
        ids.push(id)
        logger.debug(`[RouteAnalysis] 3D Tiles 分组已注册: ${id}（${counts[group.id] ?? 0} 块）`)
      } catch (e) {
        // 单分组注册失败不中断其余分组（与浸没分析同款容错）
        logger.warn(`[RouteAnalysis] 3D Tiles 分组「${group.label}」注册失败（已跳过）:`, e)
      }
    }
    pingluLayerIds.value = ids
  } catch (e) {
    logger.warn('[RouteAnalysis] 3D Tiles 瓦片集模板加载失败（已跳过 3D 图层）:', e)
  }
}

/**
 * 「渲染器能力守卫 → 注册 / 反注册」watch 的唯一骨架（本页三条 3D 独占图层共用）。
 *
 * 三条图层（平陆 3D Tiles / 北部湾 3D Tiles / 离线影像）此前各写一份 watch：能力具备
 * 就注册、失去能力就成组反注册并清空 ids —— 时机与清理动作完全相同，差别只在能力判据
 * 与注册函数。收成一处后，新加一条图层不会再漏「切 2D 要清」这一步。
 *
 * 「是否在册」一律由 `ids` 派生（ids 非空 ⇔ 已注册）：此前另有三个布尔标志各自维护，
 * 每次赋值恒等于 `ids.length > 0` —— 两份状态就是两条会分叉的真相。
 */
function watchCapabilityLayers(
  ids: Ref<string[]>,
  capable: (renderer: MapRenderer) => boolean,
  register: () => void | Promise<void>
): () => void {
  return watch(
    () => mapStore.currentRenderer,
    (renderer) => {
      if (!renderer) return
      if (capable(renderer)) {
        void register()
        return
      }
      if (ids.value.length === 0) return
      // 切到 2D 渲染器：该类图层无对应能力，成组移除，避免面板留死开关。
      // 走 unregister 而非直接 remove：归属册要与实际一致，否则卸载时的统一清理会清到已摘的键
      for (const id of ids.value) ownedLayers.unregister(id)
      ids.value = []
    },
    { immediate: true }
  )
}

// 2026-09-28 移除了曾经的兜底图层 `pinglu-madao-model`（整包 + nameFilter:'马道'），
// 三条理由，任一条都足够：
//   ① 它不在模板的 layer-order 里 ⇒ 图层面板没有对应开关，**常驻且用户关不掉**；
//   ② 与 PINGLU_GROUPS 的 `pinglu-madao` 分组内容重复，等于把马道渲染两份；
//   ③（2026-10-05 起失效，留档）它走整包挂载、拿不到派生侧的剪枝 ⇒ 当时
//      枢纽自带的「地形与边坡」层会常驻；现 z1 已按用户裁定放行，此条不再成立。
// 马道枢纽现由 `pinglu-madao` 分组承担：带剪枝、逐条可控、归 owner 册管理。
const stopTilesLayerWatch = watchCapabilityLayers(
  pingluLayerIds,
  isTiles3DCapable,
  registerPingluGroups
)

// ---- 北部湾 3D Tiles 资产（2026-09-28 外部交付包） ----
// 钦州港核心区（**自带地形层**）+ 码头 BIM（**纯构筑物**），清单在 ./constants/beibu3dTiles。
// 与平陆运河那组同款：能力守卫驱动 + 归属登记，页面不自己调 remove。
//
// 这两条并排的意义不在"多两个图层"，而在共存判据：钦州港的 REPLACE 层本身就是地表，
// 与项目 CTB 真地形同时开启会出现两层地面；码头 BIM 只有构件、无地表，不会。详见清单文件头。
//
// 2026-10-03：原三条平陆运河 BIM 枢纽（bim-madao/qishi/qingnian）已从清单移除——它们与
// pinglu-madao/qishi/qingnian 是同一枢纽的两套模型（包围盒逐位相同、锚点差 ~200 m），
// 默认全开即在同一位置渲染两套互相穿插的模型。废弃判据与失效条件见清单文件头。
/** 已注册的资产图层 id（非空 ⇔ 已注册） */
const beibuLayerIds = ref<string[]>([])

async function registerBeibuTiles(): Promise<void> {
  if (beibuLayerIds.value.length > 0) return
  if (disposed) return
  const renderer = mapStore.currentRenderer
  if (!renderer || !isTiles3DCapable(renderer)) return

  const ids: string[] = []
  for (const spec of BEIBU_TILES) {
    const id = beibuTilesLayerId(spec.id)
    try {
      // 外部交付瓦片 GE 相对包围尺度偏小，中高空 SSE 低于阈值会在 root 终止遍历、整片
      // 空白。前端取一次 tileset：绝对化 uri + 校正 GE 后以 Data URI 挂载（机制见
      // prepareTilesetForDataUri），不再把 http url 直接交给 Cesium。
      const raw: TilesetJson = await loadTileset(spec.url)
      // 异步期间渲染器可能被切走或页面卸载——注册前重验
      if (!isSameUsableRenderer(renderer)) return
      // 「哪条走裁剪、哪条走整包」由清单条目自己声明（spec.derive），
      // 分支实现与判据在 prepareBeibuTileset（单测直调它，删掉裁剪分支即红）。
      const prepared = prepareBeibuTileset(raw, spec)
      if (!prepared) {
        // 裁空 ⇒ 不挂空瓦片集：Cesium 会建出一个永远无内容的瓦片集，
        // 表现为「图层开着但什么都没有」，比不注册难发现得多
        logger.warn(`[RouteAnalysis] 北部湾 3D Tiles「${spec.label}」裁剪后无内容，已跳过`)
        continue
      }
      const ok = ownedLayers.register(id, {
        label: spec.label,
        layerType: '3dtiles',
        data: { url: toDataUri(prepared), maximumScreenSpaceError: spec.maximumScreenSpaceError },
        // 默认可见性由清单条目自己声明（见 beibu3dTiles 的 defaultVisible 注释）：
        // 用户要"带回来的全部加载起来"，故全为 true；代价是首屏拉数百 MB，
        // 面板条目按 layer-order 常驻，逐条关即可。
        visible: spec.defaultVisible,
      })
      if (ok) ids.push(id)
    } catch (e) {
      // 单个资产失败不中断其余（与平陆分组同款容错）
      logger.warn(`[RouteAnalysis] 北部湾 3D Tiles「${spec.label}」加载失败（已跳过）:`, e)
    }
  }
  beibuLayerIds.value = ids
}

const stopBeibuWatch = watchCapabilityLayers(beibuLayerIds, isTiles3DCapable, registerBeibuTiles)

// 离线影像块：与 3D Tiles 同款能力守卫驱动（同一骨架）；默认开启，用于与模型对照核验落位
const stopImageryWatch = watchCapabilityLayers(
  imageryLayerIds,
  isImageOverlayCapable,
  registerImageryLayers
)

onUnmounted(() => {
  // 先置标志：挡住"已发出、尚未 resolve"的那轮注册
  disposed = true
  // 再取消在飞静态资产请求（loadStatic 组合信号，abort 直接拒绝）
  staticAbort.abort()
  // 停 watch（否则后续 renderer 变化仍会重新挂上），再摘当前实例上的监听
  stopRendererWatch()
  stopTilesLayerWatch()
  stopBeibuWatch()
  stopImageryWatch()
  mapStore.currentRenderer?.off?.('click', handleRendererClick)
  // 图层注销**不由本页负责**：注册时经 useOwnedLayers 登记归属，作用域销毁自动清。
  // 这正是该结构约束的用意 —— 页面「不需要、也无法」忘记清图层（这里已经没有那个动作）。
  // 2026-10-12 注释收口（A1）：上方原文以现在时叙述「已挂上的图层仍留在 App 级 BLM 里、
  // 本页是漏的那个」——那是本页引入 useOwnedLayers **之前**的故障态，早已不成立；
  // 与紧随其后的「这里已经没有那个动作」直接冲突，会让人以为残留 bug 仍在。
  // 该故障的背景（3D→3D 互切不触发 renderer watch ⇒ 5+3 图层跨路由残留 ⇒ 图层面板溢出）
  // 只作历史留档，勿据此判断现状。
  // 本段只复位本页自己的展示态。
  pingluLayerIds.value = []
  imageryLayerIds.value = []
  beibuLayerIds.value = []
})
</script>

<template>
  <div class="route-analysis-page">
    <AppLayout
      :layer-order="[...DEFAULT_LAYER_ORDER, ROUTE_PATH_LAYER_ID]"
      :exclude-keys="[ROUTE_ENDPOINT_LAYER_ID]"
      :layer-groups="[
        {
          key: 'pinglu-3d',
          label: '平陆运河·三维',
          memberKeys: [...PINGLU_GROUPS.map((g) => pingluLayerId(g.id)), ...imageryLayerIds],
        },
        {
          key: 'beibu-3d',
          label: '钦州港·三维',
          memberKeys: BEIBU_TILES.map((s) => beibuTilesLayerId(s.id)),
        },
      ]"
    >
      <!-- 左下：路径结果摘要面板 -->
      <template #left>
        <GCSPanel
          v-if="!isStacked('result')"
          :w="4"
          :h="resultPanelHeight"
          anchor="top-left"
          :offset-x="0"
          :offset-y="topOffsetY"
          class="route-result-shell"
          title="路径结果"
          title-variant="heading"
          draggable
          @drop="(z: HTMLElement) => onDrop('result', z)"
        >
          <div class="result-panel" :class="{ 'result-panel--empty': !summary }">
            <template v-if="summary">
              <div class="result-hero">
                <span class="hero-value">{{ summary.totalKm.toFixed(1) }}</span>
                <span class="hero-unit">km</span>
                <span class="hero-caption">路网里程</span>
              </div>
              <div class="result-meta">
                约 {{ summary.totalMin.toFixed(1) }} 分钟 · {{ summary.segCount }} 段
              </div>

              <div class="metric-grid">
                <div class="metric">
                  <span class="metric-label">含接驳</span>
                  <strong class="metric-value">{{ summary.totalWithSnapKm.toFixed(1) }} km</strong>
                </div>
                <div class="metric">
                  <span class="metric-label">路网边</span>
                  <strong class="metric-value">{{ summary.edgeCount }} 条</strong>
                </div>
                <div class="metric">
                  <span class="metric-label">路径节点</span>
                  <strong class="metric-value">{{ summary.pointCount }} 个</strong>
                </div>
                <div class="metric">
                  <span class="metric-label">查询口径</span>
                  <strong class="metric-value">{{ routeModeLabel }}</strong>
                </div>
              </div>

              <div class="route-profile">
                <div class="profile-end">
                  <span class="profile-dot profile-dot--from" aria-hidden="true" />
                  <div class="profile-copy">
                    <span class="profile-role"
                      >起点 · 接驳 {{ summary.snapFromKm.toFixed(2) }} km</span
                    >
                    <strong class="profile-name" :title="summary.fromName">{{
                      summary.fromName
                    }}</strong>
                  </div>
                </div>
                <div class="profile-track">
                  <span class="profile-track-label">
                    {{ summary.totalWithSnapKm.toFixed(1) }} km · 约
                    {{ summary.totalMin.toFixed(0) }} 分钟
                  </span>
                </div>
                <div class="profile-end">
                  <span class="profile-dot profile-dot--to" aria-hidden="true" />
                  <div class="profile-copy">
                    <span class="profile-role"
                      >终点 · 接驳 {{ summary.snapToKm.toFixed(2) }} km</span
                    >
                    <strong class="profile-name" :title="summary.toName">{{
                      summary.toName
                    }}</strong>
                  </div>
                </div>
              </div>

              <div class="detail-heading">分段明细</div>
              <div class="segment-list" data-overflow-exit="scroll">
                <div
                  v-for="(segment, index) in summary.segments"
                  :key="segment.distanceKm + '-' + segment.durationMin + '-' + segment.edgeCount"
                  class="segment-row"
                >
                  <span class="segment-rank">{{ index + 1 }}</span>
                  <span class="segment-distance">{{ segment.distanceKm.toFixed(1) }} km</span>
                  <span class="segment-meta">
                    {{ segment.durationMin.toFixed(1) }} 分钟 · {{ segment.edgeCount }} 条边
                  </span>
                </div>
              </div>

              <button
                v-if="summary.origin"
                type="button"
                class="reach-entry"
                @click="openReachability"
              >
                时间可达设施
              </button>

              <p class="result-footnote">路径线已绘制到地图；拖动本面板可让位后台任务。</p>
            </template>

            <div v-else-if="resultError" class="result-empty result-empty--error" role="alert">
              <div class="empty-icon" aria-hidden="true">⚠️</div>
              <div class="empty-title">查询未完成</div>
              <p class="empty-hint">{{ resultError.message }}</p>
              <button
                v-if="resultError.retryable"
                type="button"
                class="empty-retry"
                @click="retryQuery"
              >
                重试
              </button>
              <p v-else class="empty-hint">请调整起点、终点或查询口径后重试。</p>
            </div>

            <div v-else class="result-empty">
              <div class="empty-icon" aria-hidden="true">🧭</div>
              <div class="empty-title">尚未查询路径</div>
              <p class="empty-hint">
                在右侧选择起点与终点，点击「开始查询」后在此查看里程、时长与分段明细。
              </p>
              <ol class="empty-steps">
                <li>搜索或在地图上点选起点、终点</li>
                <li>选择「最短」或「最快」口径</li>
                <li>点击「开始查询」</li>
              </ol>
            </div>
          </div>
        </GCSPanel>
      </template>

      <!-- 右下：图层控制 -->
      <template #right>
        <RouteControlPanel
          ref="panelRef"
          :update-route-layers="updateRouteLayers"
          :clear-route-layers="clearRouteLayers"
          :task-slot="routeTaskSlot"
          :draggable="true"
          @query-result="handleQueryResult"
          @query-cleared="handleQueryCleared"
          @cleared="handleCleared"
          @dock="handleDock"
        />
      </template>
      <template #secondary-console="{ panel }">
        <RouteReachabilityPanel
          v-if="panel === 'reachable'"
          :origin="reachableOrigin"
          @back="closeReachability"
          @results="handleReachableResults"
          @select="handleReachableSelect"
        />
      </template>
    </AppLayout>
    <StackSlot :items="stackItems" @restore="restore" />
  </div>
</template>

<style scoped>
.route-analysis-page {
  width: 100%;
  height: 100%;
  pointer-events: none;
}

/* 面板头（41px）是 slot 之前的兄弟节点：内容若按 100% 取高会连同头部一起溢出。
   由外层 flex 列把头部之外的剩余高度交给内容区，segment-list 再吃掉剩余空间。 */
.route-result-shell {
  display: flex;
  flex-direction: column;
}

.result-panel {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  box-sizing: border-box;

  /* 与右下 POI 下拉的内容左基线对齐：外框 -> 4px 容器 -> 8px 行内距 */
  padding: 8px 20px 12px;
  color: var(--GCS-text-primary);
}

.result-panel--empty {
  justify-content: center;
}

/* 面板标题已迁 GCSPanel title（title-variant="heading"）：原 .panel-header/.header-title
   两段样式由 .GCS-panel__header--heading 承接，此处不再保留重复定义 */

.result-hero {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.hero-value {
  font-size: 32px;
  font-weight: 600;
  line-height: 1.1;
  color: var(--GCS-color-primary);
}

.hero-unit {
  font-size: 14px;
  color: var(--GCS-text-secondary);
}

.hero-caption {
  margin-left: auto;
  font-size: 12px;
  color: var(--GCS-text-muted);
}

.result-meta {
  font-size: 13px;
  color: var(--GCS-text-regular);
}

/* 四项指标改成 1×1 小方块（用户 2026-11-12 口径）：一行四个、0.2 cell 间隔，
   与图层控制按钮同一套规格（圆角 18 / shadow-sm / 0.2cell gap），全站一块规则。
   4×64 + 3×16 = 304 = 面板内容宽，正好铺满。 */
.metric-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px;
}

.metric {
  aspect-ratio: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 4px;
  text-align: center;
  background: var(--GCS-bg-panel);
  border-radius: var(--GCS-radius-md);
  box-shadow: var(--GCS-shadow-sm);
}

.metric-label {
  font-size: 10px;
  color: var(--GCS-text-secondary);
  white-space: nowrap;
}

.metric-value {
  font-size: 13px;
  font-weight: 600;
  color: var(--GCS-text-primary);
  white-space: nowrap;
}

/* 4×8 的中段留给起终点示意：外框固定 640px，摘要本身只有三百多像素，
   不留一块会呼吸的示意区就会剩下半屏空白（2026-11-08 实测）。 */
.route-profile {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 132px;
  padding: 10px 10px 8px;
  background: var(--GCS-bg-container);
  border-radius: var(--GCS-radius-sm);
}

.profile-end {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}

.profile-dot {
  flex: 0 0 auto;
  width: 9px;
  height: 9px;
  margin-top: 4px;
  border: 2px solid var(--GCS-color-primary);
  border-radius: 50%;
  background: var(--GCS-bg-panel);
}

.profile-dot--from {
  background: var(--GCS-color-primary);
}

.profile-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.profile-role {
  font-size: 11px;
  color: var(--GCS-text-muted);
}

.profile-name {
  overflow: hidden;
  font-size: 14px;
  font-weight: 600;
  color: var(--GCS-text-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-track {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  min-height: 38px;
  margin-left: 4px;
  padding-left: 20px;
}

.profile-track::before {
  position: absolute;
  top: -2px;
  bottom: -2px;
  left: 4px;
  border-left: 2px dashed var(--GCS-border-default);
  content: '';
}

.profile-track-label {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--GCS-bg-panel);
  font-size: 11px;
  color: var(--GCS-text-secondary);
  white-space: nowrap;
}

.detail-heading {
  font-size: 13px;
  font-weight: 600;
  color: var(--GCS-text-primary);
}

.segment-list {
  display: flex;
  flex: 0 1 auto;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  max-height: 120px;
  overflow-y: auto;
}

.segment-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  background: var(--GCS-bg-container);
  border-radius: var(--GCS-radius-sm);
}

.segment-rank {
  width: 20px;
  text-align: center;
  color: var(--GCS-text-secondary);
}

.segment-distance {
  font-weight: 600;
  white-space: nowrap;
}

.segment-meta {
  margin-left: auto;
  font-size: 12px;
  color: var(--GCS-text-secondary);
  white-space: nowrap;
}

.reach-entry {
  flex: 0 0 auto;
  padding: 6px 10px;
  border: 1px solid var(--GCS-color-primary);
  border-radius: var(--GCS-radius-sm);
  background: transparent;
  color: var(--GCS-color-primary);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.reach-entry:hover {
  background: var(--GCS-bg-hover);
}

.result-footnote {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--GCS-text-muted);
}

.result-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  text-align: center;
}

.empty-icon {
  font-size: 40px;
  line-height: 1;
}

.empty-title {
  font-size: 16px;
  font-weight: 600;
}

.empty-hint {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--GCS-text-secondary);
}

.empty-steps {
  margin: 4px 0 0;
  padding-left: 20px;
  font-size: 12px;
  line-height: 1.8;
  color: var(--GCS-text-secondary);
  text-align: left;
}

.result-empty--error .empty-title {
  color: var(--GCS-color-danger);
}

.empty-retry {
  margin-top: 4px;
  padding: 6px 18px;
  border: 1px solid var(--GCS-color-primary);
  border-radius: var(--GCS-radius-sm);
  background: transparent;
  color: var(--GCS-color-primary);
  font: inherit;
  cursor: pointer;
}

.empty-retry:hover {
  background: var(--GCS-bg-hover);
}
</style>
