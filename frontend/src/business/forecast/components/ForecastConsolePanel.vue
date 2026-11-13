<script setup lang="ts">
/**
 * 预测页左栏可视化台 —— 一整块 4×8 面板（2026-11-12 重做，与选址页同一套模子）。
 *
 * 旧结构是「4×8 外框 + 3.5 格折线 + 1 格说明带 + 3.7 格柱图」，四件套相加 8.2 格，
 * 比栅格多 0.2 格，底部份额行与柱图互相挤。重做后：标题条 → 折线 → 柱图 → 份额行，
 * 全部落在同一块面板内，两张图各占剩余高度的一半。
 *
 * 图表仍是原来的 LineChart / BarChart 组件、同一份 store 数据（接口未动）。
 */
import { computed } from 'vue'

import { GCSPanel } from '@/core'
import { ChartLoading, useTopPanelOffset } from '@/shared'
import { useForecastStore } from '@/stores'
import { BarChart, LineChart } from '@/visualization'

/** 与 useDiversionShare 的 PortShare 同形（结构类型，不复制语义） */
interface PortShare {
  id: string
  name: string
  total: number
  share: number
}

const props = defineProps<{
  sharePorts: PortShare[]
  shareTotal: number
  shareYear: number
}>()

/** 拖拽：面板本身不决定去向，只把「落点元素」透给页面（堆叠槽/任务池由页面判） */
const emit = defineEmits<{ drop: [zone: HTMLElement] }>()

const forecastState = useForecastStore()
const topOffsetY = useTopPanelOffset()

const shareTotalText = computed(() =>
  props.shareTotal.toLocaleString('zh-CN', { maximumFractionDigits: 0 })
)

function sharePct(share: number): string {
  return `${Math.round(share * 100)}%`
}

const isLineFallback = computed(() => forecastState.chart.lineDataSource === 'engine-fallback')
const isBarFallback = computed(() => forecastState.chart.barDataSource === 'engine-fallback')
</script>

<template>
  <GCSPanel
    :w="4"
    :h="8"
    :offset-y="topOffsetY"
    class="fc-console"
    draggable
    @drop="(z: HTMLElement) => emit('drop', z)"
  >
    <div class="fc-console__body">
      <!-- 折线：预测趋势 -->
      <div class="fc-block" data-testid="forecast-line-block">
        <LineChart
          title="预测趋势"
          :x-data="forecastState.chart.lineXData"
          :series="forecastState.chart.lineSeries"
          :x-min="forecastState.chart.lineViewportXMin"
          :x-max="forecastState.chart.lineViewportXMax"
          :y-unit="forecastState.chart.lineUnit"
        />
        <ChartLoading v-if="forecastState.isRequesting" />
        <div
          v-if="isLineFallback"
          class="forecast-fallback-badge"
          data-testid="forecast-fallback-badge-line"
        >
          当前为趋势外推降级结果
        </div>
      </div>

      <!-- 柱图：港口对比（双轴↔单轴切换时按轴数重建实例，见原实现注释） -->
      <div class="fc-block" data-testid="forecast-bar-block">
        <BarChart
          :key="forecastState.chart.barUnitRight ? 'dual' : 'single'"
          title="港口对比"
          :x-data="forecastState.chart.barXData"
          :series="forecastState.chart.barSeries"
          :y-unit="forecastState.chart.barUnit"
          :y-unit-right="forecastState.chart.barUnitRight"
        />
        <div
          v-if="isBarFallback"
          class="forecast-fallback-badge"
          data-testid="forecast-fallback-badge-bar"
        >
          当前为趋势外推降级结果
        </div>
      </div>

      <!-- G2：分流结论（三港分摊）成为面板的最后一行，不再绝对定位压在柱图底部 -->
      <div
        v-if="sharePorts.length"
        class="share-line"
        data-testid="diversion-share"
        :title="`${shareYear} 年口径：西江→运河转移量 ${shareTotalText} 万吨，按港分摊`"
      >
        <span class="share-line__label">西江→运河</span>
        <b class="share-line__total">{{ shareTotalText }}<i>万吨</i></b>
        <span v-for="p in sharePorts" :key="p.id" class="share-line__port">
          {{ p.name }} {{ sharePct(p.share) }}
        </span>
      </div>
    </div>
  </GCSPanel>
</template>

<style scoped>
.fc-console {
  overflow: hidden;
}

.fc-console__body {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  box-sizing: border-box;
}

/* 两张图各吃一半剩余高度；min-height:0 让 ECharts 的 height:100% 有参考 */
.fc-block {
  position: relative;
  flex: 1 1 0;

  /* 手机档面板高度变 auto 时，flex-basis:0 的块会被算成 0，ECharts 画布却停在初始高度
     ⇒ 块内溢出（390px 实测 170px）。给一个下限，块不会被压塌。 */
  min-height: calc(var(--GCS-cell, 80px) * 3);
  overflow: hidden;
}

.share-line {
  flex: 0 0 auto;
  display: flex;
  align-items: baseline;
  gap: 8px;
  height: 20px;
  padding: 0 2px;
  font-size: 11px;
  color: var(--GCS-text-muted);
  white-space: nowrap;
  overflow: hidden;
}

.share-line__label {
  color: var(--GCS-text-muted);
}

.share-line__total {
  color: var(--GCS-text-primary);
  font-size: 13px;
}

.share-line__total i {
  margin-left: 2px;
  font-size: 10px;
  font-style: normal;
  color: var(--GCS-text-muted);
}

.share-line__port {
  color: var(--GCS-text-secondary);
}

/* P1-1 降级角标：绝对定位覆盖在图表右上角，不参与布局流 */
.forecast-fallback-badge {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 1;
  padding: 2px 6px;
  border: 1px solid var(--GCS-color-warning);
  border-radius: var(--GCS-radius-sm);
  color: var(--GCS-color-warning);
  background: var(--GCS-bg-panel);
  font-size: var(--GCS-font-size-xs);
  line-height: 1.4;
  white-space: nowrap;
  pointer-events: none;
}
</style>
