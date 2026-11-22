<!--
  新选址分析页（单元五）：**左侧雷达图 + 候选格名单（样式对齐旧版选址页）** + 右控制面板
  （五准则权重卡片）+ 地图候选点位图层。
  链路复刻预测页：状态变化 → 防抖 300ms → 启动事务（取消旧请求）→ 图层更新。
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

import {
  AppLayout,
  GCSPanel,
  StackSlot,
  useMapControls,
  useSecondaryConsole,
  useStackablePanels,
} from '@/core'
import { poiService } from '@/services/poiService'
import { logger, SCORE_MARKER_GRADIENT, usePanelPlacements, useProfileSnapshot } from '@/shared'
import { useMapStore } from '@/stores'
import { useSiteSuitabilityStore } from '@/stores'
import type { ScoredXiaoqu } from '@/types/xiaoqu'

import { cellNames, type NamedPlace } from './cellNames'
import SiteAttributionPanel from './components/SiteAttributionPanel.vue'
import SiteSuitabilityControlPanel from './components/SiteSuitabilityControlPanel.vue'
import SuitabilityConsolePanel from './components/SuitabilityConsolePanel.vue'
import { useSiteSuitabilityLayer } from './composables/useSiteSuitabilityLayer'
import { useSiteSuitabilityRequest } from './composables/useSiteSuitabilityRequest'
import { SITE_SUITABILITY_PANELS } from './panels'

const mapStore = useMapStore()
const state = useSiteSuitabilityStore()
const { flyTo, startBreathing, stopBreathing } = useMapControls()
const placements = usePanelPlacements(SITE_SUITABILITY_PANELS)

// v4-S9 可视化面板堆叠：整块左栏控制台可拖入堆叠槽（2026-11-13 恢复）
const STACKABLE_PANELS = [{ id: 'console', label: '画像与候选格' }]
const {
  stackItems,
  isStacked,
  onDrop,
  restore: restorePanel,
} = useStackablePanels(STACKABLE_PANELS)
/** 列表展示上限：只保留得分前 8（用户 2026-11-12 定），避免把 14 万格全塞进列表 */
const CANDIDATE_LIMIT = 8

/**
 * 格网总格数：候选名单只列前 10，面板上必须写清「总共多少格、取的是前多少」，
 * 否则用户会以为整个格网只有 10 个候选（截断不透明，见 data-audit 的口径要求）。
 */
const totalCells = computed(() => state.data?.features?.length ?? 0)

/**
 * 候选格名单：只取得分前 10，做成隐藏滚动条的单列滚动区。
 * 数据仍映射成 ScoredXiaoqu（带坐标 + breakdown），供点击定位与后续收藏复用。
 */
const candidates = computed<ScoredXiaoqu[]>(() => {
  const features = state.data?.features ?? []
  /** score 降序（同分保持原序，稳定排序不把同分格随机洗牌） */
  const byScoreDesc = (a: (typeof features)[number], b: (typeof features)[number]): number =>
    b.properties.score - a.properties.score
  // 单趟 top-K（K=10）取代「全量 sort」：格网可达 14 万+，对全量做 O(n log n) 排序会在
  // 每次数据落地时白烧几十毫秒（性能取证 2026-10-02）。此处只保留前 K 个并沿途剔除。
  const top: Array<(typeof features)[number]> = []
  for (const f of features) {
    const s = f.properties?.score
    if (!Number.isFinite(s)) continue
    if (top.length < CANDIDATE_LIMIT) {
      top.push(f)
      if (top.length === CANDIDATE_LIMIT) top.sort(byScoreDesc)
      continue
    }
    if (s > top[top.length - 1].properties.score) {
      top[top.length - 1] = f
      top.sort(byScoreDesc)
    }
  }
  if (top.length < CANDIDATE_LIMIT) top.sort(byScoreDesc)
  return top.map((f) => {
    const p = f.properties
    return {
      id: String(p.id),
      name: `格 #${p.id}`,
      lng: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
      score: p.score,
      breakdown: {
        inundation: p.inundation,
        terrain: p.terrain,
        land: p.land,
        access: p.access,
        demand: p.demand,
      },
    }
  })
})

/** 点击候选格 → 地图定位（复用既有 useMapControls 通道，与浸没页/旧版选址同款） */
/**
 * 候选格的可读名字：拿最近的具名地点（港口/堆场/物流园，来自 /route/pois）当锚点，
 * 拼成「XX东块 / XX西南块」，同锚点同方位撞名时追加一号/二号。
 * 地名只是展示层——取不到就退回「未命名区块」，不阻塞选址主链路，也不编造地名。
 */
const places = ref<NamedPlace[]>([])
/** 页面级取消：地名与 defaults 都是辅助取数，离页后不得继续回写/占连接 */
const pageAbort = new AbortController()
/** 页面已卸载：所有 await 之后的 continuation 必须先看这个标记再写状态/开事务 */
let disposed = false

onMounted(async () => {
  try {
    const list = await poiService.searchPois('', 200, pageAbort.signal)
    if (disposed || pageAbort.signal.aborted) return
    places.value = list.map((p) => ({ name: p.name, lng: p.lng, lat: p.lat }))
  } catch (e) {
    if (disposed || pageAbort.signal.aborted) return
    logger.debug('[SiteSuitabilityPage] 地名获取失败，候选格使用兜底名', e)
  }
})

const candidateNames = computed(() => cellNames(candidates.value, places.value))

/** 点选候选格时定住的归因快照：名字与名次在点选瞬间取，避免地名异步到达后面板跳变 */
interface AttributionSelection {
  item: ScoredXiaoqu
  name: string
  rank: number
}

const selectedCandidate = ref<AttributionSelection | null>(null)
const attributionWeights = computed(() => state.normalizedWeights())
const topScore = computed(() => candidates.value[0]?.score ?? 0)
const { openConsole } = useSecondaryConsole()

function openAttribution(item: ScoredXiaoqu): void {
  const index = candidates.value.findIndex((candidate) => candidate.id === item.id)
  // 地名异步到达前 candidateNames 是空串（无锚点时不编造地名），此时退回格 id 标签
  const resolvedName = index >= 0 ? candidateNames.value[index] : ''
  selectedCandidate.value = {
    item,
    name: resolvedName || item.name,
    rank: index + 1,
  }
  openConsole('site-attribution')
}

// 新一批数据落地后旧归因即过期；清掉选中态，面板回到「点选一格」空态
watch(
  () => state.data,
  () => {
    selectedCandidate.value = null
  }
)

function flyToCandidate(item: ScoredXiaoqu): void {
  const { lng, lat } = item
  startBreathing({ lng, lat }, SCORE_MARKER_GRADIENT[SCORE_MARKER_GRADIENT.length - 1])
  flyTo({ lng, lat }, { height: 1000 })
}
const { updateLayer, renderer } = useSiteSuitabilityLayer()
const { startTransaction, cancelAll } = useSiteSuitabilityRequest()

let debounceTimer: ReturnType<typeof setTimeout> | null = null
const DEBOUNCE_DELAY = 300

// 跳转个人中心（登录）时清空交互态（无快照需求——权重为实验性交互）
useProfileSnapshot({
  save: () => undefined,
  clear: () => state.reset(),
})

/**
 * 同一组权重「在途」标记。
 *
 * 默认值回写会触发一次 300ms 防抖的 doUpdate：若首刷请求（AHP 栅格，重）还没回来，
 * 第二次就会 cache miss 再发一遍同样的请求（实测进页面就发两次 /site-suitability/map，
 * 参数逐字相同）。这里按「签名相同且在途」丢弃重复，请求回来后再同权重只会命中缓存。
 */
let inFlightSignature: string | null = null

function requestSignature(): string {
  return JSON.stringify({ w: state.weights, land: state.minLandFrac })
}

async function doUpdate() {
  if (!renderer.value || disposed || pageAbort.signal.aborted) return
  // 权重权威源在后端：首刷前拉一次 defaults（幂等 once；失败走快照兜底）
  await state.loadDefaults(pageAbort.signal)
  // loadDefaults 可能跨卸载才返回：离页后不得再启动事务、写已释放的图层
  if (disposed || pageAbort.signal.aborted) return
  const signature = requestSignature()
  if (signature === inFlightSignature) return
  inFlightSignature = signature
  const { transactionId, signal } = startTransaction()
  try {
    await updateLayer(transactionId, signal)
  } finally {
    if (inFlightSignature === signature) inFlightSignature = null
  }
}

watch(
  () => mapStore.currentRenderer,
  (r) => {
    if (r) {
      logger.debug('[SiteSuitabilityPage] renderer ready, loading...')
      void doUpdate()
    }
  },
  { immediate: true }
)

// 权重/过滤变化 → 防抖 300ms 统一刷新（复刻 ForecastPage 合并监听模式）
watch(
  () => [...Object.values(state.weights), state.minLandFrac],
  () => {
    clearTimeout(debounceTimer ?? undefined)
    debounceTimer = setTimeout(() => doUpdate(), DEBOUNCE_DELAY)
  }
)

onUnmounted(() => {
  disposed = true
  pageAbort.abort()
  stopBreathing()
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  cancelAll()
  state.reset()
})
</script>

<template>
  <div class="ss-page">
    <!-- 选址页结果前置（a1）：控制台先给画像与候选名单，权重放后面 -->
    <AppLayout console-order="left-first">
      <!-- 左侧（样式对齐旧版选址页）：左上雷达图 + 左下候选格名单 -->
      <template #left>
        <SuitabilityConsolePanel
          v-if="!isStacked('console')"
          :data="state.data"
          :loading="state.isRequesting"
          :candidates="candidates"
          :total-cells="totalCells"
          :max-port-distance-km="state.maxPortDistanceKm"
          :names="candidateNames"
          :error="state.errorMessage"
          @locate="flyToCandidate"
          @select="openAttribution"
          @retry="doUpdate"
          @drop="(z: HTMLElement) => onDrop('console', z)"
        />
      </template>
      <template #right>
        <GCSPanel v-bind="placements.control">
          <SiteSuitabilityControlPanel />
        </GCSPanel>
      </template>
      <template #secondary-console="{ panel }">
        <SiteAttributionPanel
          v-if="panel === 'site-attribution'"
          :candidate="selectedCandidate?.item ?? null"
          :name="selectedCandidate?.name ?? ''"
          :rank="selectedCandidate?.rank ?? 0"
          :total-candidates="candidates.length"
          :top-score="topScore"
          :weights="attributionWeights"
          @back="openConsole('layers')"
        />
      </template>
    </AppLayout>
    <StackSlot :items="stackItems" @restore="restorePanel" />
  </div>
</template>

<style scoped>
.ss-page {
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.ss-page :deep(.GCS-panel) {
  pointer-events: auto;
}

/* 4×8 外框内的上下两块只做内容，不再各画一层白底/阴影 */
.ss-page :deep(.visual-console-panel) {
  background: transparent;
  box-shadow: none;
  border-radius: 0;
}

.candidates-body {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

/* 底部渐隐：面板高度不是「行高 + 间距」的整数倍，最后一行必然被切一半（2026-11-12
   用户截图）。覆盖层钉在列表可视区底部，把硬切收成渐出，明确表示「还能往下滚」。
   放在父级而不是列表自身：列表是滚动容器，贴底的伪元素会跟着内容一起滚走。 */
.candidates-body::after {
  content: '';
  position: absolute;
  right: 3px;
  bottom: 6px;
  left: 3px;
  height: 20px;
  background: linear-gradient(to bottom, transparent, var(--GCS-bg-container));
  pointer-events: none;
}

/* 说明行是兄弟节点，列表要自己吃掉剩余高度：height:100% 会连带说明行溢出面板。
   外圈与浅底把滚动区从白面板里托出来，行再各自描边，避免与背景融为一体。 */
.candidate-list {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  margin: 4px 2px 6px;
  padding: 6px 8px;
  overflow-y: auto;
  border: 1px solid var(--GCS-border-default);

  /* 列表容器是面板内的深层表面，取 14px 派生档 */
  border-radius: var(--GCS-radius-sm);
  background: var(--GCS-bg-container);

  /* 滚动条不显示，滚轮/触控仍可用；底部渐隐继续提示还有内容。 */
  scroll-snap-type: y proximity;
}

.candidate-row {
  display: flex;
  flex-shrink: 0;
  scroll-snap-align: start;
  gap: 10px;
  align-items: center;
  padding: 8px 10px;
  background: var(--GCS-bg-panel);
  border: 1px solid var(--GCS-border-light);
  border-radius: var(--GCS-radius-sm);
  color: var(--GCS-text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background var(--GCS-duration-base);
}

.candidate-row:hover {
  background: var(--GCS-bg-hover);
  border-color: var(--GCS-color-primary);
}

.candidate-empty {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  color: var(--GCS-text-muted);
  font-size: var(--GCS-font-size-xs);
}

.list-note {
  margin: 0;
  padding: 6px 10px 0;
  font-size: var(--GCS-font-size-xs);
  color: var(--GCS-text-secondary);
}

/* 候选名单三列（对齐旧版选址页名单的排布：排名 / 名称 / 得分） */
.cell-rank {
  flex-shrink: 0;
  width: 18px;
  text-align: center;
  color: var(--GCS-text-secondary);
}

.cell-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cell-score {
  flex-shrink: 0;
  font-weight: 600;
  color: var(--GCS-text-primary);
}
</style>
