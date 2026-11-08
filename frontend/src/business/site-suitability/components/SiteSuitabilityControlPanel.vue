<!--
  新选址分析控制面板（单元五）：五准则权重卡片 + 陆地占比下限。
  滑块统一收进公共组件 SliderSelectCard（与老选址/预测面板同款三态卡片）：
  默认态=按钮，点击进入选择态才渲染滑块，点面板外部回到已选态（状态文案=当前权重）。
  权重拖动写 store（store 内归一化保证和=1），页面防抖后统一刷新。
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { SecondaryConsoleEntry, useSliderFocus } from '@/core'
import { ROW_HEIGHT_CELL, SliderSelectCard, useGCS } from '@/shared'
import { COMPARE_TOLERANCE } from '@/shared/constants'
import { useSiteSuitabilityStore } from '@/stores'

import { CRITERIA } from '../constants/criteria'

const state = useSiteSuitabilityStore()
const { beginSliderFocusOnRange, endSliderFocus } = useSliderFocus()
const { cellPixel, css } = useGCS()
const { cell8px } = css
const smallFontSizeCss = computed(() => `${cellPixel.value * 0.15}px`)
/** 卡片行高系数与 panelCapacity 的 ROW_HEIGHT_CELL 同源（三处控制面板统一 0.8cell） */
const cardHeightCss = computed(() => `${cellPixel.value * ROW_HEIGHT_CELL}px`)

const panelRef = ref<HTMLElement | null>(null)
/** 展开中的准则卡片（单手风琴：同时最多一张卡片处于选择态） */
const selectingKey = ref<string | null>(null)

// 准则清单已提到 ../constants/criteria.ts（雷达图面板共用同一份轴序与文案）

const LAND_FRAC_STEPS = [0.3, 0.5, 0.7]

/** AHP 定稿矩阵一致性：值来自后端 defaults，前端不重算也不手抄 */
const ahpMeta = computed(() => {
  const c = state.ahpConsistency
  return c ? `AHP 定稿矩阵：CR ${c.cr.toFixed(3)} · λmax ${c.lambdaMax.toFixed(3)}` : null
})

function pct(key: keyof typeof state.weights): string {
  return `${Math.round(state.weights[key] * 100)}%`
}

/** 权重写入（归一化由 store.setWeight 保证；滑块组件已抽出 number，不再重复解析事件对象） */
function onWeightInput(key: keyof typeof state.weights, value: number): void {
  state.setWeight(key, value)
}

/** 现场拖乱后一键回到 AHP 定稿权重；不动陆地占比与已有结果 */
function onResetWeights(): void {
  selectingKey.value = null
  state.resetWeights()
}

/** 仅滑块本体进入专注模式：pointerdown 从 range 冒泡到网格，卡片按钮点击不触发 */

/** 点面板外部回到已选态（复刻老选址「点外部确认」；卡片自身 click.stop 不会走到这里） */
function handleGlobalClick(e: MouseEvent): void {
  if (panelRef.value && !panelRef.value.contains(e.target as Node)) selectingKey.value = null
}

onMounted(() => {
  document.addEventListener('click', handleGlobalClick)
})

onUnmounted(() => {
  document.removeEventListener('click', handleGlobalClick)
})
</script>

<template>
  <div ref="panelRef" class="ss-ctrl">
    <!-- 2 列 × 3 行：5 张准则卡片 + 陆地占比（末格）；行高与老选址控制面板同为 0.8cell -->
    <div
      class="criteria-grid"
      data-overflow-exit="scroll"
      @pointerdown="beginSliderFocusOnRange"
      @pointerup="endSliderFocus"
      @pointercancel="endSliderFocus"
    >
      <div
        v-for="c in CRITERIA"
        :key="c.key"
        class="criteria-cell"
        :title="
          c.key === 'access' ? '交通可达为直线距离代理（到最近港口/道路），非路网可达' : undefined
        "
      >
        <!-- 三态选择卡片（公共组件 SliderSelectCard）：默认/选择中滑块/已选 -->
        <SliderSelectCard
          :selecting="selectingKey === c.key"
          :selected="true"
          :label="c.label"
          :status-text="pct(c.key)"
          :slider-value="selectingKey === c.key ? state.weights[c.key] : null"
          :slider-min="0"
          :slider-max="1"
          :slider-step="0.05"
          @toggle="selectingKey = c.key"
          @update:slider-value="(value) => onWeightInput(c.key, value)"
        />
      </div>

      <!-- 末格：陆地占比下限（非滑块；填满网格末槽，避免空槽） -->
      <div class="criteria-cell land-cell">
        <span class="land-label">陆地占比下限</span>
        <div class="frac-row">
          <button
            v-for="s in LAND_FRAC_STEPS"
            :key="s"
            type="button"
            class="frac-btn gcs-chip"
            :class="{ sel: Math.abs(state.minLandFrac - s) < COMPARE_TOLERANCE }"
            @click="state.setMinLandFrac(s)"
          >
            ≥{{ Math.round(s * 100) }}%
          </button>
        </div>
      </div>
    </div>

    <div v-if="ahpMeta" class="ahp-meta" data-testid="ahp-consistency">{{ ahpMeta }}</div>

    <!-- 底部入口位：真实图层开关 + 权重复原；占位按钮按 D3 裁决后再加。 -->
    <div class="action-row">
      <SecondaryConsoleEntry />
      <button
        type="button"
        class="ahp-reset gcs-chip"
        title="恢复 AHP 定稿权重（43% / 8% / 21% / 11% / 17%）"
        @click="onResetWeights"
      >
        恢复定稿
      </button>
    </div>
  </div>
</template>

<style scoped>
.ss-ctrl {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: v-bind(cell8px);
  box-sizing: border-box;
  gap: v-bind(cell8px);
  overflow-y: auto;
}

.action-row {
  flex: 0 0 auto;
  display: flex;
  gap: v-bind(cell8px);
}

.ahp-meta {
  flex: 0 0 auto;
  color: var(--GCS-text-muted);
  font-size: v-bind(smallFontSizeCss);
  line-height: 1.2;
  text-align: center;
}

/* 定稿复原：与图层入口各占 1×2（同高、等宽） */
.ahp-reset {
  flex: 1 1 0;
  min-width: 0;
  height: 40px;
  padding: 0 v-bind(cell8px);
  font-size: v-bind(smallFontSizeCss);
  white-space: nowrap;
}

.criteria-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  grid-auto-rows: v-bind(cardHeightCss);
  gap: v-bind(cell8px);
  overflow-y: auto;
}

.criteria-cell {
  min-width: 0;
}

.land-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: v-bind(cell8px);
}

.land-label {
  font-size: v-bind(smallFontSizeCss);
  color: var(--GCS-text-secondary);
  white-space: nowrap;
}

.frac-row {
  display: flex;
  width: 100%;
  gap: v-bind(cell8px);
}

/* 静态面见 style.css 的 .gcs-chip（F29 收口）；只有随 cell 尺寸走的两项与不换行留在组件内 */
.frac-btn {
  padding: v-bind(cell8px) 0;
  font-size: v-bind(smallFontSizeCss);
  white-space: nowrap;
}
</style>
