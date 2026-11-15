<script setup lang="ts">
/**
 * 浸没分析模块：数据源经 floodAdapter（数据源适配层）隔离（Nest /flood/* 单模式），
 * 业务图层经 BusinessLayerManager（BLM）独立注册/销毁；3D 渲染器不依赖 2D 引擎独立承载业务，
 * 相机（height<->zoom）2D/3D 切换同步。切换数据源仅改 adapter，业务代码零改动。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import {
  AppLayout,
  GCSPanel,
  isWater3DCapable,
  StackSlot,
  TaskPanelSlot,
  useBusinessLayers,
  useOwnedLayers,
  useSecondaryConsole,
  useStackablePanels,
} from '@/core'
import { floodAdapter } from '@/services'
import {
  DEFAULT_LAYER_ORDER,
  LAYER_FILL_WATER,
  LAYER_KEYS,
  logger,
  showWarning,
  useLatestRequest,
  useProfileSnapshot,
  useStackedSecondOffset,
  useTopPanelOffset,
} from '@/shared'
import { useFloodStore, useTaskStore } from '@/stores'
import { useMapStore } from '@/stores'
import type { AffectedFacility, FloodFeature } from '@/types'
import type { TaskSlot } from '@/types/task'

import AffectedFacilityListPanel from './components/AffectedFacilityListPanel.vue'
import FloodAnalysisReportPanel from './components/FloodAnalysisReportPanel.vue'
import FloodModePanel from './components/FloodModePanel.vue'
import WaterLevelProfilePanel from './components/WaterLevelProfilePanel.vue'
import {
  FLOOD_ANALYSIS_DELAY,
  FLOOD_ROUTE_PATH,
  type FloodAnalysisPayload,
  type FloodImpactPayload,
} from './composables/useFloodRequest'
import { FLOOD_RISK_COLORS, FLOOD_RISK_DEFAULT } from './constants/colors'
import { acceptLateResponse } from './lateResponse'

// waterLevel/portImpact/profile 三 store 已并入 floodStore，统一从此取
const floodStore = useFloodStore()
const topOffsetY = useTopPanelOffset()
const secondTop = useStackedSecondOffset()
const { closeConsole, openConsole } = useSecondaryConsole()

/** 右侧面板模式：图层控制（默认）/ 剖面分析；null = 两个按钮都收起。 */
type FloodPanelMode = 'layers' | 'profile'
const panelMode = ref<FloodPanelMode | null>('layers')

function setPanelMode(mode: FloodPanelMode | null): void {
  panelMode.value = mode
  // 蓝→白：收起当前面板；白→蓝：打开对应面板。两个入口同一时刻只亮一个。
  if (mode === 'layers') openConsole('layers')
  else closeConsole()
}

// ── 港口剖面选择（右上控制台 4×1 表单 ⇄ 剖面分析面板）──────────────────────
/** 港口键 → 主剖面线（钦州含码头/红树林两条，表单直达主剖面「码头」；红树林仍可在剖面面板下拉换选） */
const PORT_PROFILE_MAP = {
  qz: 'qz-wharf-profile',
  fcg: 'fcg-coastline-profile',
  bh: 'bh-beach-profile',
} as const
type FloodPortKey = keyof typeof PORT_PROFILE_MAP

/** 当前选中港口（表单格 active 判据）；默认钦州 = loadProfiles 默认第一条（qz-wharf），天然对齐 */
const activePort = ref<FloodPortKey>('qz')

/** 表单点港口 → 更新 active + 经面板 expose 直达主剖面（面板常驻，is-hidden 隐藏态下同样生效） */
function handleSelectPort(port: FloodPortKey): void {
  activePort.value = port
  waterPanelRef.value?.setConsoleProfile(PORT_PROFILE_MAP[port])
}

/** 剖面面板下拉换选 → 反向回写表单 active（红树林归钦州；剖面 id 首段即港口键） */
function handleProfileIdUpdate(profileId: string): void {
  const port = profileId.split('-')[0]
  if (port === 'qz' || port === 'fcg' || port === 'bh') activePort.value = port
}
// 4×8 外框为两块 4×4 的间距多拉伸 0.2 Cell，下块同步补高，底边与外框齐平
const mapStore = useMapStore()
const taskStore = useTaskStore()

// 可视化面板共用堆叠拖拽（与预测/选址/分流同一方法）
// 一体面板后只剩一个可拖对象
const STACKABLE_PANELS = [{ id: 'console', label: '浸没分析' }]
const { stackItems, onDrop, restore } = useStackablePanels(STACKABLE_PANELS)
const { manager: businessLayerManager } = useBusinessLayers()

/** v4：本页路由标识（taskStore 按 route 分槽的 key）——单一事实源在 useFloodRequest */
const ROUTE_PATH = FLOOD_ROUTE_PATH

/** v4：本路由任务槽（驱动水位控制面板的停靠态） */
const floodTaskSlot = computed<TaskSlot | null>(() => taskStore.getSlot(ROUTE_PATH))

/**
 * v4：面板被拖入投递区 ⇒ 确保本路由有任务，并把该任务标记为「让位排队」。
 *
 * 🔴 不能只 `setDocked(route, true)`：`docked` 标记住在 `TaskSlot` 上，
 *    而槽位只在提交任务时创建。只设标记 ⇒ 槽不存在 ⇒ store 直接 return，
 *    表现为「拖了但没反应」。提交逻辑在面板里（只有它知道"跑什么参数"）。
 *
 * 🔴 2026-09-19 语义修正：`setDocked(true)` **不是**收起面板 ——
 *    面板仍在原位可用；它只是把该路由任务的优先级降为后台排队（由 store 自动判定）。
 */
async function handleDock(): Promise<void> {
  const ok = await waterPanelRef.value?.dockToTask()
  if (ok) return
  // 失败：明确告知用户（不让"拖了没反应"成为静默失败）
  showWarning('任务提交失败，请稍后重试')
}

const route = useRoute()

/**
 * 状态恢复标志：恢复状态时禁止面板自动分析触发重复请求。
 *
 * 🔴 必须是 `ref` 而非 `let`：它会作为 prop 传给面板（`:state-restored`），
 *    普通变量不参与响应式追踪，面板拿到的是渲染那一刻的**快照值**（恒 false）。
 *    面板据此决定"挂载时要不要自动跑首屏"。
 */
const stateRestored = ref(false)

/** 水面高度更新防抖定时器（分析防抖已随请求迁至面板） */
let waterSurfaceTimer: ReturnType<typeof setTimeout> | null = null

/**
 * 水域坐标请求的取消链供给（页面侧）。
 *
 * 只服务于 `registerFloodLayers` 里的水面/DEM 加载（属**渲染**资源，不是分析请求），
 * 故留在页面。分析请求的竞态守卫已迁入 `useFloodRequest`——那边会自己建 signal，
 * 页面这条**不覆盖分析请求**（否则会误 abort 掉面板发出的直连取数）。
 *
 * 🔴 必须用 `createSignal()` **建**，不能只 `getCurrentSignal()` **读**：后者只读已有
 * controller，而本页从无写入点 ⇒ 恒返回 undefined，取消链整体空转（2026-09-24 复查 R2-06/03）。
 * 建在注册入口处顺带得到第二个性质：引擎反复 2D↔3D 时旧的水域坐标请求会被 abort，不再叠请求。
 */
const { createSignal: createFloodSignal, cancel: cancelFloodSignal } = useLatestRequest()

const WATER_SURFACE_ID = LAYER_KEYS.floodWaterSurface

const FLOOD_LAYER_ID = LAYER_KEYS.floodArea
const FACILITY_LAYER_ID = LAYER_KEYS.floodFacilities
/** 洪涝设施点 featureType（与 FACILITY_LAYER_ID 前缀一致，防跨模块同名冲突） */
const FACILITY_FEATURE_TYPE = 'flood-facility-point'

// 水域坐标经 floodAdapter 加载，按 dataSource（fetch/calculate）自动切换取数来源，业务代码零改动
let cachedWaterAreaCoords: [number, number][] | null = null

// 水域坐标加载失败时降级 null（仅水面图层跳过，其余图层照常）：原实现无 try/catch 会抛出未捕获
// rejection，现以 toast 告知且不阻塞其余图层。signal **必传**（可选参数曾让调用点静默传 undefined，
// 于是卸载后的失败照样弹到别的路由上）：aborted 时不告警，卸载由 onUnmounted 的 cancelFloodSignal 触发
async function loadWaterAreaCoordinates(signal: AbortSignal): Promise<[number, number][] | null> {
  if (cachedWaterAreaCoords) return cachedWaterAreaCoords
  try {
    cachedWaterAreaCoords = await floodAdapter.getWaterArea(signal)
    return cachedWaterAreaCoords
  } catch (error) {
    if (!signal.aborted) {
      logger.warn('[FloodAnalysisPage] 水域坐标加载失败，水面图层跳过:', error)
      showWarning('水域数据加载失败，水面图层暂不可用（其余图层正常）')
    }
    return null
  }
}

/** 图层是否已注册（防止重复注册） */
let floodLayersRegistered = false
/** 图层归属登记：注册即登记，卸载由作用域销毁统一清（页面不再手写 remove） */
const ownedLayers = useOwnedLayers('flood-analysis')

/** 移除 Cesium 独占图层（水面/地形山影）入口：引擎切回 2D 时调用，复位注册标志 */
function removeCesiumOnlyLayers() {
  if (businessLayerManager.has(WATER_SURFACE_ID)) businessLayerManager.remove(WATER_SURFACE_ID)
  floodLayersRegistered = false
}

// 首次 register 仅建 catalog 条目（数据未就绪不渲染），API 返回数据后由 updateData 渲染
async function registerFloodLayers(signal: AbortSignal) {
  if (floodLayersRegistered) return

  const waterCoords = await loadWaterAreaCoordinates(signal)
  if (unmounted) return

  floodLayersRegistered = true

  // 坐标加载失败时跳过水面图层注册，避免空坐标渲染
  if (waterCoords) {
    try {
      ownedLayers.register(WATER_SURFACE_ID, {
        label: '水面',
        layerType: 'waterSurface',
        data: { coordinates: waterCoords, height: floodStore.waterLevel },
        options: { color: LAYER_FILL_WATER },
        visible: true,
      })
    } catch (e) {
      // 单图层注册失败（如 Cesium viewer 复用未就绪）不中断后续注册，避免其余图层连带缺失
      logger.warn('[FloodAnalysisPage] 水面图层注册失败（已跳过该层）:', e)
    }
  }

  // 淹没范围/受影响设施图层默认不注册：滑块未操作时面板无开关、地图不渲染；
  // 首次操作滑块由 renderFloodAreas/renderAffectedFacilities 的 has() 兜底自动注册，之后固定显示
}

// 渲染器就绪/引擎变化时维护业务图层：水面/DEM 为 Cesium 独占——3D 注册、2D 移除入口；
// 注册标志随引擎复位，2D→3D 切换后重新注册（不再一次性锁死）
watch(
  () => mapStore.currentRenderer,
  (renderer) => {
    if (renderer) {
      void nextTick(() => {
        // 能力守卫驱动（isWater3DCapable），业务页不再 getType() 判断引擎
        if (isWater3DCapable(renderer)) {
          void registerFloodLayers(createFloodSignal())
        } else {
          removeCesiumOnlyLayers()
        }
      })
    }
  },
  { immediate: true }
)

/** 跳个人中心保存快照，离开其它路由清态（快照守卫公共化，语义与站点/预测页一致） */
useProfileSnapshot({
  save: saveCurrentState,
  clear: () => floodStore.clearState(),
})

function saveCurrentState() {
  floodStore.saveState({
    waterLevel: floodStore.waterLevel,
    floodStatistics: floodStore.floodStatistics,
    floodFeatures: floodStore.floodFeatures,
    floodRiskLevel: floodStore.floodRiskLevel,
    affectedFacilities: floodStore.affectedFacilities,
    totalLoss: floodStore.totalLoss,
  })
}

/** 挂载时恢复保存的状态 */
onMounted(async () => {
  // 渲染回调注入见下方 watch(waterPanelRef)：面板随业务面板懒挂载（菜单打开才出现），
  // 页面 onMounted 时 ref 恒为 null，在 onMounted 注册会被 optional chaining 静默跳过。

  // 恢复路径整体兜底——renderFloodAreas/renderAffectedFacilities 经 BLM updateData
  // 对未注册图层 throw（layerAdapters 数据守卫），async 钩子无 catch 会成 unhandledrejection
  try {
    const savedState = floodStore.consumeState()
    if (savedState) {
      // v4-S3：分析请求已随请求迁到面板。这里只置 stateRestored 抑制面板的自动分析
      // 🔴 必须在 `floodStore.setWaterLevel` **之前**置位：面板会 watch waterLevel，
      //    若先写水位再置标志，面板可能已经因水位变化跑了一轮（恢复场景白跑一次请求）。
      stateRestored.value = true

      floodStore.setWaterLevel(savedState.waterLevel)

      if (savedState.floodStatistics) {
        floodStore.startFloodAnalysis(
          savedState.floodStatistics,
          savedState.floodFeatures,
          savedState.floodRiskLevel
        )
      }

      if (savedState.affectedFacilities) {
        floodStore.setPortImpactResult(savedState.affectedFacilities, savedState.totalLoss ?? 0)
      }

      // 等待图层注册完成
      await nextTick()

      // 主动渲染图层（快照里的数据直接上图，不发请求）
      if (savedState.floodFeatures && savedState.floodFeatures.length > 0) {
        renderFloodAreas(savedState.floodFeatures)
      }
      if (savedState.affectedFacilities && savedState.affectedFacilities.length > 0) {
        renderAffectedFacilities(savedState.affectedFacilities)
      }

      stateRestored.value = false
      return
    }
  } catch (e) {
    logger.warn('[FloodAnalysisPage] 状态恢复失败（图层未就绪等），已跳过恢复:', e)
    stateRestored.value = false
  }

  // 无快照：面板 onMounted 已自行跑过首屏（水位 0），无需页面再触发。
  // 水位为 0 时后端返回空淹没范围，属"合法空结果"，面板不会跳过。
})

// 滑块联动设计：未操作滑块则不注册淹没/设施图层（面板无开关、地图不渲染）；
// 首次操作后自动注册并固定显示；刷新/离开路由回到默认
//
// ── v4-S3：请求归属收进 WaterLevelProfilePanel ───────────────────────────────
// 本页**不再发起任何淹没/影响请求**。滑块（在面板里）变化后直接调 composable 取数，
// 拿到结果通过下方注册的渲染回调写 store + 上图。
//
// 🔴 关键：请**不要**在本页重新引入请求。请求归面板的理由与 forecast 一致——
//    面板拖进 dock 后页面会被卸载，请求若长在页面里，"后台跑"就无从谈起。
//    同时 flood 的滑块拖动走**直连**（不走任务队列），理由见 useFloodRequest 头注释。

/**
 * 渲染回调注册表（与 forecast 页同款注入模式）。
 *
 * 🔴 为什么不让面板自己调渲染？图层 manager 与 store 写入口都在页面的 scope 里，
 *    面板自己 new 一份 composable 只会写进另一份闭包，地图永远不动。
 */
interface FloodRenderers {
  /** 淹没范围 + 统计 → store + 图层 */
  analysis?: (payload: FloodAnalysisPayload) => void
  /** 受影响设施 → store + 图层 */
  impact?: (payload: FloodImpactPayload) => void
  /** 请求真正落地后抬升水面高度。
   *
   * 与下方 `watch(floodStore.waterLevel)` 的分工：那个 watch 是**乐观预览**
   * （滑块一动就跟着抬，手感即时），本回调是**权威落定**（后端实际命中档位，
   * 水位可能被向上取档而 ≠ 滑块值）。两者都跑，后者覆盖前者。
   */
  waterSurface?: (actualWaterLevel: number) => void
}

/** 面板实例（注入渲染回调；请求能力自持于面板内部） */
type FloodPanelExposed = {
  registerRenderers: (r: FloodRenderers) => void
  /** 拖入 dock：以当前水位提交后台任务并置停靠态，返回是否成功 */
  dockToTask: () => Promise<boolean>
  /** 右上控制台港口表单直达：切换剖面线（表单点港口时调用） */
  setConsoleProfile: (profileId: string) => void
}
const waterPanelRef = ref<FloodPanelExposed | null>(null)

/**
 * 面板挂载后注入渲染回调。
 *
 * 剖面面板现常驻右下槽位（图层控制打开时仅 visibility 隐藏），但仍用 watch 等
 * ref 出现即注入：GCSPanel 若因布局/条件重建，onMounted 一次性注册会漏掉新实例，
 * 面板拿到淹没面/受影响设施数据就无处上图（v4-S3 压测复现过该失效）。
 */
watch(
  waterPanelRef,
  (panel) => {
    panel?.registerRenderers({
      analysis: applyFloodAnalysis,
      impact: applyImpactAssessment,
      waterSurface: updateWaterSurfaceHeight,
    })
  },
  { immediate: true }
)

/** 页面已卸载标志：丢弃迟到响应，防止离开后图层复活 */
let unmounted = false

function shouldRenderForCurrentRoute() {
  // 判据本体在 lateResponse.ts（纯函数，单测钉住「渲染器未就绪要放行」这条）
  return acceptLateResponse({
    actualEngine: mapStore.currentRenderer?.getType?.() ?? null,
    expectedEngine: route.meta?.engine as string | undefined,
    unmounted,
  })
}

/**
 * 迟到响应统一闸：路由已切走或页面已卸载 ⇒ 丢弃（防污染别的引擎 / 防离开后图层复活）。
 *
 * 两个 apply 回调原先各自手抄这对判据，注释还一长一短 —— 收成一处后「哪些回调受这条闸约束」
 * 在代码里只有一种答案。两式是等价的布尔合取（都在同一 tick 内同步求值），保留原判序
 * （先路由后卸载）以免改变任何一处既有的求值顺序假设。
 */
function acceptsLateResponse(): boolean {
  return shouldRenderForCurrentRoute()
}

/** 渲染淹没问题（v4-S3：请求已由面板发起，本函数只负责写 store + 上图） */
function applyFloodAnalysis(payload: FloodAnalysisPayload): void {
  if (!acceptsLateResponse()) return

  const { statistics, features, riskLevel, actualWaterLevel } = payload

  logger.debug('[Flood] 更新淹没分析数据:', {
    statistics,
    features: features.length,
    riskLevel,
    actualWaterLevel,
  })

  floodStore.startFloodAnalysis(statistics, features, riskLevel)

  // 在地图上渲染淹没范围
  renderFloodAreas(features)

  // 后端实际命中档位可能与请求水位不同（向上取档）——以其为准抬升水面，
  // 否则水面会停在请求值上，与淹没多边形自相矛盾。
  if (typeof actualWaterLevel === 'number') {
    updateWaterSurfaceHeight(actualWaterLevel)
  }
}

/** 渲染影响评估（v4-S3：同上，只做写 store + 上图） */
function applyImpactAssessment(payload: FloodImpactPayload): void {
  if (!acceptsLateResponse()) return

  const { affectedFacilities, totalLoss } = payload

  logger.debug('[Flood] 更新影响评估数据:', { facilities: affectedFacilities.length, totalLoss })

  floodStore.setPortImpactResult(affectedFacilities, totalLoss)

  // 在地图上渲染受影响设施
  renderAffectedFacilities(affectedFacilities)
}

function renderFloodAreas(features: FloodFeature[]) {
  // 空数组也继续更新（清空图层）：水位回落至无淹没档位时，残留旧多边形会与当前水位不符
  if (!features) return

  const riskLevel = floodStore.floodRiskLevel

  // 幂等上图：首帧注册与后续更新走同一条调用，不再手写「has() ? register : updateData」
  ownedLayers.applyOrUpdate(FLOOD_LAYER_ID, {
    label: '淹没范围',
    layerType: 'geojson',
    visible: true,
    data: { type: 'FeatureCollection', features },
    options: {
      fillColor: riskPalette(riskLevel).fill,
      strokeColor: riskPalette(riskLevel).stroke,
      strokeWidth: 2,
      featureType: 'flood-area',
    },
  })
}

function renderAffectedFacilities(facilities: AffectedFacility[]) {
  // 空数组也继续更新（清空图层）：水位回落无设施被淹时，残留旧 POI 会误导（用户实测问题）
  if (!facilities) return

  // points 图层契约要求 data 为点数组：传 FeatureCollection 会被透传为点数组而报错，故映射为点数组
  // P0-1：无效坐标过滤而非 `|| 0` 伪装 (0,0) 哨兵（crs.ts 自注"不再回退哨兵"）
  const points = facilities
    .filter((f) => Number.isFinite(Number(f.lng)) && Number.isFinite(Number(f.lat)))
    .map((f) => ({
      lng: f.lng,
      lat: f.lat,
      id: f.id,
      name: f.name,
      type: f.type,
      port: f.port,
      loss: f.loss,
      damageRate: f.damageRate,
    }))

  // 幂等上图（同 renderFloodAreas）：注册与更新一条路径
  ownedLayers.applyOrUpdate(FACILITY_LAYER_ID, {
    label: '受影响设施',
    layerType: 'points',
    visible: true,
    data: points,
    options: {
      // 引用调色板常量（同值见 FLOOD_RISK_COLORS['高风险'].stroke），杜绝第二份字面量漂移
      markerColor: FLOOD_RISK_COLORS['高风险'].stroke,
      markerSize: 10,
      featureType: FACILITY_FEATURE_TYPE,
    },
  })
}

/**
 * 风险等级 → 调色板（未识别等级回落默认色板）。
 *
 * 描边/填充此前是两份同形函数，各自重复一遍 `?? FLOOD_RISK_DEFAULT` 回落——
 * 回落口径只有一个（缺等级不等于"没有颜色"），故收成一次解析，调用方各取 `.stroke` / `.fill`。
 */
function riskPalette(riskLevel: string) {
  return FLOOD_RISK_COLORS[riskLevel] ?? FLOOD_RISK_DEFAULT
}

/**
 * 立即抬升水面到指定高度（不做防抖）。
 *
 * 两条调用路径共用：
 *   · 请求落定 → `renderers.waterSurface` → 本函数（权威值，立即可见）
 *   · 滑块拖动 → 下方 watch 防抖 → 本函数（乐观预览，等 `FLOOD_ANALYSIS_DELAY` 合并）
 *
 * 🔴 前置条件：图层已注册 **且** 水域坐标已缓存。前者保证水面在 3D 引擎里存在，
 *    后者保证有几何可抬——两者缺一都直接返回（不注册新图层，那是 `registerFloodLayers` 的事）。
 */
function updateWaterSurfaceHeight(level: number): void {
  if (unmounted) return
  if (!businessLayerManager.has(WATER_SURFACE_ID)) return
  if (!cachedWaterAreaCoords) return

  businessLayerManager.updateData(WATER_SURFACE_ID, {
    data: { coordinates: cachedWaterAreaCoords, height: level },
  })
}

// 水位变化防抖后更新水面高度（与请求同节奏），滑块拖动期间合并为一次几何更新。
// 🔴 这是**几何**更新（水面格网抬高），不是请求——水面坐标已缓存，无需重新取数。
//    请求侧的水位联动在面板里（见 useFloodRequest），此处只跟 store 值走。
watch(
  () => floodStore.waterLevel,
  (newLevel) => {
    if (waterSurfaceTimer) clearTimeout(waterSurfaceTimer)
    waterSurfaceTimer = setTimeout(() => {
      updateWaterSurfaceHeight(newLevel)
    }, FLOOD_ANALYSIS_DELAY)
  }
)

onUnmounted(() => {
  unmounted = true
  // 只 abort **页面自己**的在途渲染取数（水域坐标）；与 taskStore 无关——
  // 拖进 dock 的后端任务必须继续跑（下方 🔴 条），二者不共用取消链。
  cancelFloodSignal()

  // ═══ v4-S3 逐条判定：什么该清、什么绝不能清 ═══
  //
  // ✅ 可清（UI/渲染状态）：
  //   · 在途水域坐标请求 —— cancelFloodSignal()，否则卸载后的失败会弹到别的路由上
  //   · waterSurfaceTimer —— 本页自己的几何防抖；卸载后写图层无意义
  //   · 四个业务图层 —— 图层是"当前引擎上的画"，引擎单例复用，不清会泄漏到别的页
  //   · floodLayersRegistered / cachedWaterAreaCoords —— 注册与缓存标志随组件复位
  //   · resetSubStates —— 对齐既有口径：水位/影响复位，分析数据留在 store 供往返恢复
  //   · 面板自己会 abort 它的直连请求（面板 onUnmounted 负责，见 useFloodRequest.abortInflight）
  //
  // 🔴 不可清（任务状态，属于 taskStore）：
  //   · 后端洪涝任务 —— 严禁在此调 taskStore.cancel()！用户把面板拖进 dock
  //     正是为了"页面不管了它还得跑"；这里取消等于把保活功能当场废掉。
  //     页面自己的 signal（createFloodSignal）只覆盖水面/DEM 加载，不覆盖分析请求。
  if (waterSurfaceTimer) {
    clearTimeout(waterSurfaceTimer)
    waterSurfaceTimer = null
  }

  // 图层注销**不再由本页负责**：水面/淹没/设施/地形山影四处注册都经 useOwnedLayers
  // 登记归属，卸载时由 onScopeDispose 统一清 —— 本页因此没有「忘记清某一层」这个
  // 动作可漏，这正是结构约束要治的那类复发（「注册必注销」从"记得写"变成"没得漏"）。
  // 另：removeCesiumOnlyLayers() 是**主动清**（引擎切回 2D 时调），按既有语义保留直接 remove。

  // 重置注册标志
  floodLayersRegistered = false

  // 2026-09-10（阶段 4）：原 floodAdapter.clearCache()（calculate 档位缓存）已随
  // 双模式移除；水域坐标缓存仍在
  cachedWaterAreaCoords = null

  // 卸载时仅复位子状态（水位/影响评估）——分析数据保留在 store 活状态，
  // 供"跳 /profile → 返回"时 consumeState 恢复（2026-08-11 修复：原同时调
  // resetFloodAnalysis() 清空分析数据，导致往返恢复失效）；
  // 离开非 /profile 路由由 onBeforeRouteLeave 的 clearState() 统一清空。
  floodStore.resetSubStates()
})
</script>

<template>
  <div class="flood-analysis-page">
    <AppLayout
      :layer-order="[...DEFAULT_LAYER_ORDER, WATER_SURFACE_ID, FLOOD_LAYER_ID, FACILITY_LAYER_ID]"
    >
      <template #left>
        <GCSPanel
          :w="4"
          :h="8"
          :offset-y="topOffsetY"
          class="flood-console"
          draggable
          @drop="(z: HTMLElement) => onDrop('console', z)"
        >
          <div class="flood-console__body">
            <div class="flood-console__section flood-console__section--report">
              <FloodAnalysisReportPanel />
            </div>
            <div class="flood-console__section flood-console__section--facilities">
              <AffectedFacilityListPanel />
            </div>
          </div>
        </GCSPanel>
      </template>
      <template #right>
        <!-- v4：可拖拽主控制面板槽；只承载静态占位与两个二级控制台入口，不随页签移动 -->
        <TaskPanelSlot
          :w="4"
          :h="4"
          anchor="top-right"
          :offset-x="0"
          :offset-y="topOffsetY"
          :task-slot="floodTaskSlot"
          @dock="handleDock"
        >
          <FloodModePanel
            :mode="panelMode"
            :active-port="activePort"
            @update:mode="setPanelMode"
            @select-port="handleSelectPort"
          />
        </TaskPanelSlot>
        <!-- 剖面分析常驻同一右下槽位：图层控制打开时由二级控制台覆盖，切到剖面时只关闭控制台。 -->
        <GCSPanel
          :w="4"
          :h="4"
          anchor="top-right"
          :offset-x="0"
          :offset-y="secondTop"
          class="flood-profile-slot"
          :class="{ 'is-hidden': panelMode !== 'profile' }"
        >
          <WaterLevelProfilePanel
            ref="waterPanelRef"
            :state-restored="stateRestored"
            @update:profile-id="handleProfileIdUpdate"
          />
        </GCSPanel>
      </template>
    </AppLayout>
    <StackSlot :items="stackItems" @restore="restore" />
  </div>
</template>

<style scoped>
.flood-analysis-page {
  width: 100%;
  height: 100%;
  position: relative;
  overflow: hidden;
  pointer-events: none;
}

/* 右下剖面面板常驻挂载以保住图表尺寸与请求归属；仅 visibility 隐藏，避免 ECharts 量到 0 宽。 */
.flood-analysis-page :deep(.flood-profile-slot.is-hidden) {
  visibility: hidden;
  pointer-events: none;
}

/* 浸没页面板用半透明底（露出底图，便于对照淹没范围）。
   覆盖 GCSPanel 的 background-color 即可：本规则特异度 0,3,0 高于
   .GCS-panel[data-v] 的 0,2,0，不靠 !important 也能赢。
   原 backdrop-filter: none 已删——GCSPanel 从未声明 backdrop-filter
   （全仓仅 GCSModal 有），该声明无覆盖对象，是玻璃化效果撤除后的残留。 */
.flood-console {
  overflow: hidden;
}

/* 一体面板：上半报告、下半清单，同一圆角内分段，而不是两块带间距的面板拼起来 */
.flood-console__body {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  box-sizing: border-box;
}

.flood-console__section {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.flood-console__section--report {
  /* 报告区按内容高度收口（3×64 + 2×16 + 标题），多出来的高度让给下面的设施清单，
     清单不再被一大截空白顶到面板底部（用户 2026-11-13：清单可以往上顶） */
  flex: 0 0 auto;
}

.flood-console__section--facilities {
  flex: 1 1 auto;
}

/* 清单区的灰色底板去掉（用户 2026-11-13：里面那个色块不需要）：
   面板本身已是白底，再套一块灰底会在同一块面板里出现第二层圆角。 */
.flood-console :deep(.paginated-list-panel .panel-header) {
  justify-content: flex-start;

  /* 与报告区同一左基线：section 已在 body 的 8px 内，这里不再加偏移 */
  padding: 0 0 4px;
}

.flood-console :deep(.paginated-list-panel .header-title) {
  font-size: 16px;
  font-weight: 600;
}

/* 报告面板自带的白色圆角底（rgba(255,255,255,.92) + 18px）在整块控制台里
   又叠了一层——正是用户反复指的那块白。压平，只留最外层面板这一层。 */
.flood-console :deep(.flood-analysis-report-panel) {
  background: transparent;
  border-radius: 0;
}

.flood-console :deep(.no-data-section),
.flood-console :deep(.empty-state),
.flood-console :deep(.gray-container),
.flood-console :deep(.paginated-list-panel) {
  background: transparent;
  box-shadow: none;
  border-radius: 0;
  padding: 0;
}

.flood-analysis-page :deep(.GCS-panel) {
  pointer-events: auto;
  background: var(--GCS-bg-panel-translucent);
}

/* 4×8 外框给一块稳定白底，框内上下两块只做内容 */
.flood-analysis-page :deep(.visual-console-frame) {
  background: var(--GCS-bg-panel);
}

.flood-analysis-page :deep(.visual-console-panel) {
  background: transparent;
  box-shadow: none;
  border-radius: 0;
}
</style>
