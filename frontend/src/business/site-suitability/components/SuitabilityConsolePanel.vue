<script setup lang="ts">
/**
 * 选址页左栏可视化台 —— 一整块 4×8 面板（2026-11-12 重做）。
 *
 * 旧结构是「4×8 外框 + 3.5 格雷达 + 1 格说明带 + 3.7 格候选块」三件套：
 * 三块高度相加 8.2 格，比栅格多出 0.2 格，候选块里的名单因此被自己的面板底边切掉半行
 * （用户截图报的「溢出去了」）。重做后只剩一块 4×8：
 *   · 雷达（ECharts，同一份 SuitabilityRadarPanel 与同一个接口）
 *   · 名单标题行（含「共 N 格 / 前 M」口径，testid 未变）
 *   · 名单：行按 flex 均分剩余高度，**永不溢出**——行高随数量收缩，不再靠滚出半行提示
 *   · 底部一行口径说明
 * 内部全部 min-height:0 + overflow:hidden，任何分区都撑不破面板。
 */
import { computed } from 'vue'

import { GCSPanel } from '@/core'
import { useTopPanelOffset } from '@/shared'
import type { SiteSuitabilityResponseParsed } from '@/types/schemas'
import type { ScoredXiaoqu } from '@/types/xiaoqu'

import SuitabilityRadarPanel from './SuitabilityRadarPanel.vue'

const props = defineProps<{
  /** 雷达图数据（与右侧控制面板同一个响应） */
  data: SiteSuitabilityResponseParsed | null
  loading: boolean
  /** 候选格（已按得分降序，最多 10 条） */
  candidates: ScoredXiaoqu[]
  /** 参与计算的格子总数 */
  totalCells: number
  /** 距离既有港口的筛选半径（km） */
  maxPortDistanceKm: number
  /** 与 candidates 同序的可读名字（近地名 + 方位）；缺省时退回原始标识 */
  names: string[]
  /** 最近一次刷新失败的用户可读原因；非空时渲染错误条与重试出口 */
  error?: string | null
}>()

const emit = defineEmits<{
  locate: [item: ScoredXiaoqu]
  /** 候选行同时也是单格归因的入口；locate 保留给地图定位，select 交给页面开二级面板 */
  select: [item: ScoredXiaoqu]
  drop: [zone: HTMLElement]
  retry: []
}>()

function onRowClick(item: ScoredXiaoqu): void {
  emit('locate', item)
  emit('select', item)
}

const topOffsetY = useTopPanelOffset()

// 口径句子必须与 e2e（site-candidates.spec.ts）逐字一致：它断言的是「截断透明」这件事，
// 不是排版细节；改文案就得同笔改用例，不能悄悄少一半。
/** 表头口径：只留「共多少格 / 取前几」，完整筛选条件挪到 title 提示里（用户要求删掉底部那行字） */
const countText = computed(
  () => `共 ${props.totalCells.toLocaleString('zh-CN')} 格 · 取前 ${props.candidates.length}`
)

const countTitle = computed(
  () => `仅含水陆交界格 · 距既有港口 ≤ ${props.maxPortDistanceKm} km · 点击行在地图定位并查看归因`
)

function nameOf(index: number): string {
  return props.names[index] || '未命名区块'
}
</script>

<template>
  <GCSPanel
    :w="4"
    :h="8"
    :offset-y="topOffsetY"
    class="ss-console"
    draggable
    @drop="(z: HTMLElement) => emit('drop', z)"
  >
    <div class="ss-console__body">
      <div class="ss-console__head">
        <span class="ss-console__title">最高分格子 · 五准则画像</span>
      </div>

      <div class="ss-console__radar">
        <SuitabilityRadarPanel :data="data" :loading="loading" />
      </div>

      <div v-if="error" class="ss-console__error" role="alert">
        <span class="ss-console__error-text">{{ error }}</span>
        <button type="button" class="ss-console__retry" @click="emit('retry')">重试</button>
      </div>

      <div class="ss-console__list-head">
        <span class="ss-console__list-title">候选格名单</span>
        <span class="ss-console__count" data-testid="candidate-total" :title="countTitle">
          {{ countText }}
        </span>
      </div>

      <div v-if="candidates.length" class="ss-console__list">
        <button
          v-for="(item, index) in candidates"
          :key="item.id"
          type="button"
          class="ss-row"
          :aria-label="`第 ${index + 1} 名 ${nameOf(index)}，${item.score.toFixed(3)} 分；点击定位并查看归因`"
          @click="onRowClick(item)"
        >
          <span class="cell-rank">{{ index + 1 }}</span>
          <ElTooltip
            :content="`格 #${item.id}`"
            effect="light"
            placement="top"
            popper-class="gcs-cell-tooltip"
            :show-arrow="false"
          >
            <span class="cell-name">{{ nameOf(index) }}</span>
          </ElTooltip>
          <span class="cell-score">{{ item.score.toFixed(3) }}</span>
        </button>
      </div>
      <div v-else class="ss-console__empty">
        {{ loading ? '计算中…' : '暂无候选' }}
      </div>
    </div>
  </GCSPanel>
</template>

<style scoped>
.ss-console {
  overflow: hidden;
}

.ss-console__body {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  box-sizing: border-box;
}

/* 雷达吃掉上半区；ECharts 需要确定高度，min-height 兜住极小视口 */
.ss-console__head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
}

.ss-console__title {
  color: var(--GCS-text-primary);

  /* 与图表标题同档（chartTheme 的 16px/600）：全站标题一个字号 */
  font-size: 16px;
  font-weight: 600;
}

.ss-console__radar {
  /* 固定高度（3.8 格）：ECharts 初始化时若父容器是 flex 弹性高度，
     画布会按当时的高度定格（实测 155 vs 容器 215，雷达因此偏小且贴顶）。
     给确定高度后画布与容器同高，雷达居中。 */
  flex: 0 0 auto;
  height: calc(var(--GCS-cell, 80px) * 3.6);
  overflow: hidden;
}

.ss-console__error {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid var(--GCS-color-danger);
  border-radius: var(--GCS-control-radius, var(--GCS-radius-md));
  color: var(--GCS-color-danger);
  font-size: 12px;
}

.ss-console__error-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ss-console__retry {
  flex: 0 0 auto;
  margin-left: auto;
  padding: 2px 8px;
  border: 1px solid currentcolor;
  border-radius: var(--GCS-radius-sm, 4px);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.ss-console__retry:hover {
  background: var(--GCS-bg-hover);
}

.ss-console__list-head {
  flex: 0 0 auto;
  display: flex;
  align-items: baseline;
  justify-content: flex-start;
  gap: 8px;
}

.ss-console__list-title {
  color: var(--GCS-text-primary);
  font-size: 16px;
  font-weight: 600;
}

.ss-console__count {
  color: var(--GCS-text-muted);
  font-size: 11px;
  white-space: nowrap;
  cursor: help;
}

/* 名单区：flex 均分高度 —— 行高随条数收缩，永远整块落在面板内，不产生半行裁切 */
.ss-console__list {
  flex: 1 1 auto;

  /* 手机档面板高度 auto 时同样要防塌陷（见预测面板同款注释） */
  min-height: calc(var(--GCS-cell, 80px) * 2);
  display: flex;
  flex-direction: column;
  gap: 4px;

  /* 名单保持可滚动，但滚动条不显示；上方雷达优先拿空间 */
  overflow-y: auto;
}

.ss-row {
  flex: 0 0 auto;
  height: 32px;
  display: grid;
  grid-template-columns: 18px 1fr auto;
  gap: 8px;
  align-items: center;
  padding: 0 10px;
  border: 1px solid var(--GCS-border-light);
  border-radius: var(--GCS-control-radius, var(--GCS-radius-md));
  background: var(--GCS-bg-panel);
  color: var(--GCS-text-primary);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition:
    background var(--GCS-duration-base),
    border-color var(--GCS-duration-base);
}

.ss-row:hover {
  background: var(--GCS-bg-hover);
  border-color: var(--GCS-color-primary);
}

.cell-rank {
  color: var(--GCS-text-muted);
  font-variant-numeric: tabular-nums;
}

.cell-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-score {
  color: var(--GCS-text-primary);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.ss-console__empty {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--GCS-text-muted);
  font-size: 12px;
}
</style>
