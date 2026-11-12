<script setup lang="ts">
/**
 * 运河情景面板 —— 二级控制台的第二个业务面板（owner='business'）。
 *
 * 为什么从控制面板搬到这里：那四档原先常驻在 4×4 控制面板里占一整行（22px + 间距），
 * 而它只在「货物」指标下生效、且是**低频设置**而不是高频操作；搬进二级控制台后，
 * 控制面板腾出的高度还给了时间轴滑块（原先滑块被挤到只剩 24px 且轨道画不出来）。
 *
 * 数据与禁用判据都沿用原实现：非 cargo 指标下只有「基线」可选（其余三档是本项目的
 * 文献锚点情景，仅对货物吞吐量有系数含义）。
 */
import { computed } from 'vue'

import { useSecondaryConsole } from '@/core'
import { CANAL_SCENARIO_OPTIONS } from '@/shared'
import { useForecastStore } from '@/stores'

const { openConsole } = useSecondaryConsole()
const forecastState = useForecastStore()

/** 仅货物吞吐量吃情景系数；其余指标下非基线三档不可选 */
const scenarioDisabled = computed(() => forecastState.activeIndicator !== 'cargo')

function pickScenario(id: string): void {
  if (scenarioDisabled.value && id !== 'baseline') return
  forecastState.setCanalScenario(id)
}
</script>

<template>
  <div class="scenario-panel" data-testid="scenario-panel">
    <div class="panel-header">
      <span class="panel-title">运河情景</span>
      <button type="button" class="back-btn" @click="openConsole('layers')">返回图层</button>
    </div>

    <div class="panel-subtitle">仅对「货物吞吐量」生效</div>

    <div class="scenario-list" role="radiogroup" aria-label="运河情景">
      <button
        v-for="opt in CANAL_SCENARIO_OPTIONS"
        :key="opt.id"
        type="button"
        role="radio"
        class="scenario-item"
        :class="{ sel: forecastState.canalScenario === opt.id }"
        :aria-checked="forecastState.canalScenario === opt.id"
        :disabled="scenarioDisabled && opt.id !== 'baseline'"
        @click="pickScenario(opt.id)"
      >
        <span class="scenario-name">{{ opt.label }}</span>
        <span class="scenario-mark" aria-hidden="true">
          {{ forecastState.canalScenario === opt.id ? '✓' : '' }}
        </span>
      </button>
    </div>
    <p class="panel-note">
      锚点出处见论文情景章；三港分摊默认按 2022 年现状吞吐量结构（钦 1.74 / 防 1.54 / 北 0.44
      亿吨）。
    </p>
  </div>
</template>

<style scoped>
.scenario-panel {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  box-sizing: border-box;
  color: var(--GCS-text-regular);
  font-size: 10px;
  line-height: 1.3;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

.panel-title {
  color: var(--GCS-text-primary);
  font-size: 13px;
  font-weight: 600;
}

.back-btn {
  flex-shrink: 0;
  height: 20px;
  padding: 0 6px;
  border: 1px solid var(--GCS-border-default);
  border-radius: var(--GCS-radius-sm);
  background: var(--GCS-bg-panel);
  color: var(--GCS-text-regular);
  font-size: 10px;
  cursor: pointer;
}

.back-btn:hover {
  border-color: var(--GCS-color-primary);
  color: var(--GCS-color-primary);
}

.panel-subtitle {
  flex-shrink: 0;
  color: var(--GCS-text-muted);
}

/* 2×2 卡片：与上方指标卡同一种铺法（0.2 cell 间距、等分列），
   这样 4×4 面板从上到下没有大片空带——竖排四行时底部会空出 200px（2026-11-12 实测）。 */
.scenario-list {
  flex: 1 1 auto;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  grid-auto-rows: 1fr;
  gap: 12px;
  min-height: 0;
}

.scenario-item {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 8px;
  border: 1px solid var(--GCS-border-default);
  border-radius: var(--GCS-radius-sm);
  background: var(--GCS-bg-panel);
  color: var(--GCS-text-regular);
  font-size: 13px;
  cursor: pointer;
}

.scenario-item:hover:not(:disabled) {
  border-color: var(--GCS-color-primary);
}

.scenario-item.sel {
  border-color: var(--GCS-color-primary);
  background: var(--GCS-bg-active);
  color: var(--GCS-color-primary);
  font-weight: 600;
}

.scenario-item:disabled {
  color: var(--GCS-text-muted);
  cursor: not-allowed;
  opacity: 0.6;
}

.scenario-mark {
  position: absolute;
  top: 6px;
  right: 8px;
  color: var(--GCS-color-primary);
  font-weight: 600;
}

.panel-note {
  margin: auto 0 0;
  color: var(--GCS-text-muted);
  line-height: 1.5;
}
</style>
