<script setup lang="ts">
/**
 * 分流分析面板 —— 二级控制台的业务引申型内容（owner='business' 的第一个）。
 *
 * 为什么在 business/forecast 而不是 core/layout：数据来自预测域（useDiversionShare），
 * core 不得 import business；槽位经 #business 插槽把渲染权交给页面，
 * 页面在 #secondary-console 里按 panel 判型挂上来。
 *
 * 与柱图下那行 share-line 的关系：那行是**结论摘要**（三港百分比一行读完），
 * 本面板是**同一份数据的展开**（分摊条 + 四货种构成 + 年度），不重复取数——
 * 数据由页面传入，面板自己是纯展示，不发请求。
 */
import { computed } from 'vue'

import { useSecondaryConsole } from '@/core'

/** 与 useDiversionShare 的 PortShare 同形（结构类型，不复制语义） */
interface PortShare {
  id: string
  name: string
  total: number
  share: number
}

interface CargoTransfer {
  coal: number
  grain: number
  ironOre: number
  sandCement: number
}

const props = defineProps<{
  /** 当前时点年份（月粒度串取前四位） */
  year: number
  /** 三港分摊，已按总量降序 */
  ports: PortShare[]
  /** 三港合计（万吨） */
  total: number
  /** 四货种转移量；该年无数据时为 null */
  transfer: CargoTransfer | null
}>()

const { openConsole } = useSecondaryConsole()

const CARGO_LABELS: Array<{ key: keyof CargoTransfer; label: string }> = [
  { key: 'coal', label: '煤' },
  { key: 'grain', label: '粮' },
  { key: 'ironOre', label: '铁矿石' },
  { key: 'sandCement', label: '砂石' },
]

const cargoRows = computed(() => {
  const transfer = props.transfer
  if (!transfer) return []
  const peak = Math.max(...CARGO_LABELS.map((c) => transfer[c.key]), 0)
  return CARGO_LABELS.map((c) => ({
    label: c.label,
    value: transfer[c.key],
    // 条宽按本组最大值归一：四货种量级差一个数量级，按总量归一会让小的全成细线
    width: peak > 0 ? `${Math.round((transfer[c.key] / peak) * 100)}%` : '0%',
  }))
})

function pct(share: number): string {
  return `${Math.round(share * 100)}%`
}

/** 总量按万吨保留两位并加千分位：与份额行的整数口径区分开，这里要能看出小数变化 */
function totalText(value: number): string {
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
</script>

<template>
  <div class="diversion-panel" data-testid="diversion-panel">
    <div class="panel-header">
      <span class="panel-title">分流分析</span>
      <button type="button" class="back-btn" @click="openConsole('layers')">返回图层</button>
    </div>

    <div class="panel-subtitle">{{ year }} 年口径 · 西江→平陆运河</div>

    <template v-if="ports.length">
      <div class="total-row">
        <b class="total-value">{{ totalText(total) }}</b
        ><i class="total-unit">万吨</i>
        <span class="total-note">三港合计分摊</span>
      </div>

      <div class="share-list" role="list" aria-label="三港分摊">
        <div v-for="p in ports" :key="p.id" class="share-row" role="listitem">
          <span class="share-name">{{ p.name }}</span>
          <span class="share-bar"><i :style="{ width: pct(p.share) }" /></span>
          <span class="share-pct">{{ pct(p.share) }}</span>
        </div>
      </div>

      <div class="cargo-title">货种构成</div>
      <div class="cargo-list" role="list" aria-label="四货种转移量">
        <div v-for="c in cargoRows" :key="c.label" class="cargo-row" role="listitem">
          <span class="cargo-name">{{ c.label }}</span>
          <span class="cargo-bar"><i :style="{ width: c.width }" /></span>
          <span class="cargo-value">{{ c.value.toFixed(0) }}</span>
        </div>
      </div>
    </template>

    <p v-else class="empty-note">
      该年度无分流数据：权威口径自 2027 年起，时间轴回到 2027 年后再看。
    </p>

    <p class="panel-note">
      口径：西江转移量是年度锚点，同一年内换月数值不变；分摊 = 各港占三港合计的比例，
      货种条按本组最大值归一。
    </p>
  </div>
</template>

<style scoped>
.diversion-panel {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 4px;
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

.total-row {
  display: flex;
  align-items: baseline;
  gap: 3px;
  flex-shrink: 0;
}

.total-value {
  color: var(--GCS-text-primary);
  font-size: 18px;
  line-height: 1;
}

.total-unit,
.total-note {
  color: var(--GCS-text-muted);
}

.total-note {
  margin-left: auto;
}

.share-list,
.cargo-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.share-row,
.cargo-row {
  display: grid;
  grid-template-columns: 40px 1fr 30px;
  gap: 4px;
  align-items: center;
}

.share-bar,
.cargo-bar {
  height: 8px;
  border-radius: var(--GCS-radius-sm);
  background: var(--GCS-bg-panel);
  overflow: hidden;
}

.share-bar i,
.cargo-bar i {
  display: block;
  height: 100%;
  background: var(--GCS-color-primary);
}

.cargo-bar i {
  background: var(--GCS-color-warning);
}

.share-pct,
.cargo-value {
  text-align: right;
  color: var(--GCS-text-primary);
}

.cargo-title {
  margin-top: 2px;
  color: var(--GCS-text-muted);
  flex-shrink: 0;
}

.empty-note {
  margin: 0;
  color: var(--GCS-text-muted);
  line-height: 1.5;
}

.panel-note {
  margin: auto 0 0;
  color: var(--GCS-text-muted);
  line-height: 1.5;
}
</style>
