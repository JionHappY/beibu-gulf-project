<script setup lang="ts">
/**
 * 单格归因面板 —— 二级控制台的业务引申型内容（owner='business'）。
 *
 * 为什么在 business/site-suitability 而不是 core/layout：数据是选址域的五准则子分与定稿权重，
 * core 不得 import business；槽位经 #business 插槽把渲染权交给页面，页面在 #secondary-console
 * 里按 panel 判型挂上来。面板是纯展示：只把传入的 ScoredXiaoqu 拆成「子分 × 权重 = 贡献」，
 * 不再发请求，也不复制 store 里的算法。
 */
import { computed } from 'vue'

import type { ScoredXiaoqu } from '@/types/xiaoqu'

import { CRITERIA, type SuitabilityCriterionKey } from '../constants/criteria'

interface CriterionRow {
  key: SuitabilityCriterionKey
  label: string
  sub: number
  weight: number
  contribution: number
  /** 条宽按五准则最大贡献归一；全零时保持 0 */
  width: string
}

const props = defineProps<{
  /** 当前选中的候选格；为空时渲染「去名单点一格」空态 */
  candidate: ScoredXiaoqu | null
  /** 与候选格同序的可读名字，点选时由页面定住 */
  name: string
  /** 在候选名单中的名次（1 起）；0 表示不在名单内 */
  rank: number
  /** 候选名单总数 */
  totalCandidates: number
  /** 名单第一名分数，用于显示分差 */
  topScore: number
  /** 定稿权重（已归一，和 = 1） */
  weights: Record<string, number>
}>()

const emit = defineEmits<{ back: [] }>()

const rows = computed<CriterionRow[]>(() => {
  const candidate = props.candidate
  if (!candidate) return []
  const raw = CRITERIA.map((criterion) => {
    const subValue = Number(candidate.breakdown[criterion.key])
    const sub = Number.isFinite(subValue) ? subValue : 0
    const weight = Number(props.weights[criterion.key]) || 0
    return {
      key: criterion.key,
      label: criterion.label,
      sub,
      weight,
      contribution: sub * weight,
    }
  })
  const peak = Math.max(...raw.map((row) => row.contribution), 0)
  return raw.map((row) => ({
    ...row,
    width: peak > 0 ? `${Math.round((row.contribution / peak) * 100)}%` : '0%',
  }))
})

const dominantKey = computed<SuitabilityCriterionKey | null>(() => {
  const peak = Math.max(...rows.value.map((row) => row.contribution), 0)
  if (peak <= 0) return null
  return rows.value.reduce((best, row) => (row.contribution > best.contribution ? row : best)).key
})

const dragKey = computed<SuitabilityCriterionKey | null>(() => {
  if (rows.value.length < 2) return null
  const values = rows.value.map((row) => row.contribution)
  const low = Math.min(...values)
  const high = Math.max(...values)
  if (high - low <= 1e-9) return null
  return rows.value.reduce((worst, row) => (row.contribution < worst.contribution ? row : worst))
    .key
})

const totalContribution = computed(() => rows.value.reduce((sum, row) => sum + row.contribution, 0))

const rankText = computed(() =>
  props.rank > 0 ? `第 ${props.rank} 名 / 共 ${props.totalCandidates} 格` : '名单外'
)

const gapText = computed(() => {
  if (!props.candidate) return ''
  const gap = Math.max(0, props.topScore - props.candidate.score)
  return gap > 0.0005 ? `距第 1 名 ${gap.toFixed(3)} 分` : '已是当前最高分'
})

function pct(value: number): string {
  return `${Math.round(value * 100)}%`
}
</script>

<template>
  <div class="site-attr" data-testid="site-attribution-panel">
    <div class="site-attr__header">
      <span class="site-attr__title">单格归因</span>
      <button type="button" class="site-attr__back" @click="emit('back')">返回图层</button>
    </div>

    <template v-if="candidate">
      <div class="site-attr__hero">
        <div class="site-attr__identity">
          <span class="site-attr__rank">{{ rankText }}</span>
          <span class="site-attr__name" :title="name">{{ name }}</span>
        </div>
        <span class="site-attr__score">{{ candidate.score.toFixed(3) }}</span>
      </div>

      <div class="site-attr__gap">{{ gapText }}</div>

      <div class="site-attr__list" role="list" aria-label="五准则贡献">
        <div
          v-for="row in rows"
          :key="row.key"
          class="site-attr__row"
          :class="{
            'site-attr__row--dominant': row.key === dominantKey,
            'site-attr__row--drag': row.key === dragKey,
          }"
          role="listitem"
        >
          <div class="site-attr__row-head">
            <span class="site-attr__label">{{ row.label }}</span>
            <span v-if="row.key === dominantKey" class="site-attr__tag site-attr__tag--dominant"
              >主导</span
            >
            <span v-else-if="row.key === dragKey" class="site-attr__tag site-attr__tag--drag"
              >拖累</span
            >
            <span class="site-attr__detail">{{ row.sub.toFixed(3) }} × {{ pct(row.weight) }}</span>
            <span class="site-attr__contrib">{{ row.contribution.toFixed(3) }}</span>
          </div>
          <div class="site-attr__bar"><i :style="{ width: row.width }" /></div>
        </div>
      </div>

      <div class="site-attr__foot">
        合计贡献 {{ totalContribution.toFixed(3) }} · 子分 × 定稿权重
      </div>
    </template>

    <p v-else class="site-attr__empty">在左侧候选格名单点选一格，查看它的得分构成。</p>
  </div>
</template>

<style scoped>
.site-attr {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  box-sizing: border-box;
  overflow: hidden;
  color: var(--GCS-text-regular);
  font-size: 10px;
  line-height: 1.3;
}

.site-attr__header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.site-attr__title {
  color: var(--GCS-text-primary);
  font-size: 13px;
  font-weight: 600;
}

.site-attr__back {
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

.site-attr__back:hover {
  border-color: var(--GCS-color-primary);
  color: var(--GCS-color-primary);
}

.site-attr__hero {
  flex: 0 0 auto;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.site-attr__identity {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.site-attr__rank {
  flex: 0 0 auto;
  padding: 2px 4px;
  border-radius: var(--GCS-radius-sm);
  background: var(--GCS-bg-container);
  color: var(--GCS-text-muted);
  white-space: nowrap;
}

.site-attr__name {
  min-width: 0;
  overflow: hidden;
  color: var(--GCS-text-primary);
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.site-attr__score {
  flex: 0 0 auto;
  color: var(--GCS-color-primary);
  font-size: 16px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.site-attr__gap {
  flex: 0 0 auto;
  color: var(--GCS-text-muted);
}

.site-attr__list {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  overflow-y: auto;
}

.site-attr__row {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 3px 0;
  border-bottom: 1px solid var(--GCS-border-light);
}

.site-attr__row:last-child {
  border-bottom: 0;
}

.site-attr__row-head {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.site-attr__label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--GCS-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.site-attr__tag {
  flex: 0 0 auto;
  padding: 0 3px;
  border: 1px solid currentcolor;
  border-radius: var(--GCS-radius-sm);
  font-size: 9px;
  line-height: 1.2;
}

.site-attr__tag--dominant {
  color: var(--GCS-color-primary);
}

.site-attr__tag--drag {
  color: var(--GCS-color-warning);
}

.site-attr__detail {
  flex: 0 0 auto;
  color: var(--GCS-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.site-attr__contrib {
  flex: 0 0 auto;
  min-width: 34px;
  color: var(--GCS-text-primary);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.site-attr__row--dominant .site-attr__label,
.site-attr__row--dominant .site-attr__contrib {
  color: var(--GCS-text-primary);
  font-weight: 600;
}

.site-attr__bar {
  height: 4px;
  overflow: hidden;
  border-radius: var(--GCS-radius-sm);
  background: var(--GCS-bg-container);
}

.site-attr__bar i {
  display: block;
  height: 100%;
  background: var(--GCS-color-primary);
}

.site-attr__row--drag .site-attr__bar i {
  background: var(--GCS-color-warning);
}

.site-attr__foot {
  flex: 0 0 auto;
  color: var(--GCS-text-muted);
}

.site-attr__empty {
  margin: auto 0;
  color: var(--GCS-text-muted);
  line-height: 1.5;
}
</style>
