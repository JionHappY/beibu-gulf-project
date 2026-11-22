<!--
  /**
   * 预测分析模块：纯 API 链路（cargo/container 为后端模型预测的真实吞吐量，
   * activity 为真数据派生「港口吞吐活跃度」指数——berth/traffic 纯合成指标已下架）。
   * 验证 heatmap 图层注册/销毁、纯 2D 业务承载与时间轴驱动的图层增量更新性能。
   * 布局：左 LineChart + BarChart，右 ForecastControlPanel（4×4）；图层控制由全局二级控制台统一挂载
   */
-->
<script setup lang="ts">
import { computed, onUnmounted, watch } from 'vue'

import { AppLayout, GCSPanel, StackSlot, useStackablePanels } from '@/core'
import {
  DEFAULT_LAYER_ORDER,
  forecastLayerId,
  logger,
  useProfileSnapshot,
  useTopPanelOffset,
} from '@/shared'
import { useForecastStore } from '@/stores'
import { useMapStore } from '@/stores'
import type { ForecastSavedState } from '@/stores/forecastStore'

import DiversionPanel from './components/DiversionPanel.vue'
import ForecastConsolePanel from './components/ForecastConsolePanel.vue'
import ForecastControlPanel from './components/ForecastControlPanel.vue'
import { useDiversionShare } from './composables/useDiversionShare'
import { useForecastLayer } from './composables/useForecastLayer'
import { provideForecastOrchestrator } from './composables/useForecastOrchestrator'

/**
 * 图层面板里预测层的展示顺序（面板按「货 → 活 → 箱」排）。
 *
 * 注意：它与注册顺序 `FORECAST_INDICATORS`（货 → 箱 → 活）**不一致** —— 这是既存事实，
 * 本笔只把 key 的来源收到 `forecastLayerId`（原先这里手抄 3 个图层 key 字面量，
 * 指标一改名面板按钮就与目录条目对不上而静默消失），**不改可见顺序**：
 * 面板顺序该不该与注册顺序统一属产品可见口径，须单独裁。
 */
const FORECAST_PANEL_ORDER: string[] = ['cargo', 'activity', 'container'].map(forecastLayerId)

const forecastState = useForecastStore()
// 顶边/中缝与 4×8 外框同源；上块 3.5 格 + 1 格说明带 = 4.5
const topOffsetY = useTopPanelOffset()
const mapStore = useMapStore()

// v4-S9 可视化面板堆叠：整块控制台是一个可拖对象（2026-11-13 恢复）
const STACKABLE_PANELS = [{ id: 'console', label: '预测趋势与对比' }]
const {
  stackItems,
  isStacked,
  onDrop,
  restore: restorePanel,
} = useStackablePanels(STACKABLE_PANELS)

/** G2：分流结论并入预测页——三港能吃到多少，跟着当前时点的年份走 */
const {
  data: shareData,
  ports: sharePorts,
  total: shareTotal,
  year: shareYear,
  failed: shareFailed,
} = useDiversionShare()

/**
 * 二级控制台「分流分析」面板的入参：四货种转移量。
 * 年份必须与当前时点一致——后端对 2027 前返回 400，留着上一年的 transfer 会把
 * 「2026 年」标成 2031 年的构成（份额行同款坑，见 useDiversionShare 的 ports 注释）。
 */
const shareTransfer = computed(() =>
  shareData.value && shareData.value.year === shareYear.value ? shareData.value.transfer : null
)

// v4-S3：三路事务编排器单实例（页面创建并 provide，面板 inject 后发起用户请求——
// AbortController 是实例级持有，两份实例会裂开竞态守卫）。
// ⚠️ 图层能力仍由**页面**自己取（owned-layers 守卫口径：建 owner 册的 composable 必须页面直调），
// 再注入编排器复用——归属随页面作用域，不会因子组件卸载而丢。
const { updateForecastLayer } = useForecastLayer()
const { doForecastUpdate, cancelAll } = provideForecastOrchestrator({ updateForecastLayer })

/** 跳转个人中心（登录）时保存状态，返回恢复；其它路由离开清除快照（对齐浸没/选址页先例） */
useProfileSnapshot({
  save: saveForecastState,
  clear: () => forecastState.clearState(),
})

/** 保存当前状态到 store 快照（requestCache 序列化为数组，避免引用连带清空） */
function saveForecastState(): void {
  forecastState.saveState({
    currentTime: forecastState.currentTime,
    playSpeed: forecastState.playSpeed,
    activeIndicator: forecastState.activeIndicator,
    canalScenario: forecastState.canalScenario,
    confidenceThresholds: { ...forecastState.confidenceThresholds },
    activeForecastLayer: forecastState.activeForecastLayer,
    requestCache: Array.from(forecastState.requestCache.entries()),
  })
}

/** 恢复快照：一次性收口到 store action；renderer watch（immediate）兜底触发加载 */
function restoreForecastState(saved: ForecastSavedState): void {
  forecastState.restoreState(saved)
}

// 初始化必须先于取数触发：watch(immediate) 在 setup 阶段就会发请求，
// 若 reset() 留在 onMounted（晚于 setup），会把刚发起的事务 ID 清零，
// 响应回来被 isTransactionValid 判过期而丢弃 —— SPA 导航进预测页时图表恒空。
// 跳登录返回优先恢复快照（不 reset，避免清掉刚恢复的状态）；无快照才走初始化。
const savedState = forecastState.consumeState()
if (savedState) {
  restoreForecastState(savedState)
} else {
  forecastState.reset()
}

watch(
  () => mapStore.currentRenderer,
  (r) => {
    logger.debug('[ForecastPage] renderer watch triggered:', r ? 'renderer ready' : 'renderer null')
    if (r) {
      logger.debug('[ForecastPage] loading data...')
      void doForecastUpdate()
    } else {
      logger.debug('[ForecastPage] renderer is null, waiting...')
    }
  },
  { immediate: true }
)

// 切离 cargo 时立即复位运河情景（cargo 之外无文献参数口径，后端 400；
// 不进防抖——复位是状态修正不是请求）
watch(
  () => forecastState.activeIndicator,
  (ind) => {
    if (ind !== 'cargo' && forecastState.canalScenario !== 'baseline') {
      forecastState.setCanalScenario('baseline')
    }
  }
)

// v4-S3：参数变化的三路刷新已上移 ForecastControlPanel（防抖 + 发起都在面板——
// 请求归属口径"面板管要什么"）；本页只保留渲染器就绪这一次渲染侧初始化触发。

onUnmounted(() => {
  cancelAll()
  // 图层注销不由本页负责：注册经 useOwnedLayers 登记归属，卸载由 onScopeDispose 统一清
  forecastState.reset()
})
</script>

<template>
  <div class="forecast-page">
    <AppLayout :layer-order="[...DEFAULT_LAYER_ORDER, ...FORECAST_PANEL_ORDER]">
      <template #left>
        <ForecastConsolePanel
          v-if="!isStacked('console')"
          :share-ports="sharePorts"
          :share-total="shareTotal"
          :share-year="shareYear"
          @drop="(z: HTMLElement) => onDrop('console', z)"
        />
      </template>
      <template #right>
        <GCSPanel :w="4" :h="4" anchor="top-right" :offset-x="0" :offset-y="topOffsetY">
          <ForecastControlPanel
            :diversion-ready="sharePorts.length > 0"
            :diversion-failed="shareFailed"
          />
        </GCSPanel>
      </template>
      <!-- 二级控制台业务面板：core 不能 import business，由本页注入 -->
      <template #secondary-console="{ panel }">
        <DiversionPanel
          v-if="panel === 'diversion'"
          :year="shareYear"
          :ports="sharePorts"
          :total="shareTotal"
          :transfer="shareTransfer"
        />
      </template>
    </AppLayout>
    <StackSlot :items="stackItems" @restore="restorePanel" />
  </div>
</template>

<style scoped>
.forecast-page {
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.forecast-page :deep(.GCS-panel) {
  pointer-events: auto;
}
</style>
