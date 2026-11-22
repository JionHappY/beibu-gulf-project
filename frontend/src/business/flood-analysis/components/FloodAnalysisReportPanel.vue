<script setup lang="ts">
/**
 * 浸没分析报告面板：显示淹没面积、水深、损失等关键信息，随水位变化实时更新。
 * 布局 4×4，左上角。
 */

import { computed } from 'vue'

import { formatLoss } from '@/shared'
import { useFloodStore } from '@/stores'

import { summarizeFacilityTypes } from '../constants/facilityTypeLabels'

const floodStore = useFloodStore()
/**
 * 灰色内容区尺寸：3.8×2.8 cell，距顶部 0.6cell、左右各 0.1cell。
 *
 * 输出 CSS 变量而非内联 width/height/top/left（与 GCSPanel.panelStyle 同源）：
 * 内联属性权重等同 1000，外层想改尺寸只剩 !important 一条路
 * （AppLayout 控制台里要把这个绝对定位块放回普通流，曾因此挂 5 个 !important）；
 * 改成变量后，外层用普通选择器即可覆盖，变量值自然失效。
 */
/** 影响等级：直读评估返回的风险分级（floodStore.floodRiskLevel ← 后端
 *  RISK_LEVEL_BANDS 派生，与滑块动态徽章同一张表）。2026-09-12 重划后统一：
 *  原实现按总损失阈值（1万/5万/10万元）自算第三套分级，阈值停留在早期万元口径，
 *  损失进入亿级后恒为"极高"，分级失效——三套分级并存至此收口为一张表 */
const impactLevel = computed(() => floodStore.floodRiskLevel)

/** 受影响港口列表（从 floodStatistics 提取并类型收窄） */
const affectedPorts = computed<string[]>(() => {
  const ports = floodStore.floodStatistics?.affectedPorts
  return Array.isArray(ports) ? (ports as string[]) : []
})

/**
 * 水深参考档披露（W19 / d056 N-1）：averageDepth/maxDepth 来自 6 档 DEM 反演参考表
 *（源数据无 251 档水深），该表的反演基准比本响应的实际档位低 `depthUnderstatedBy` 米
 * ——后端按 EGM96 等值算出，前端不重算偏移。
 *
 * 判据「有低估才标 *」：旧实现拿参考档标签（理论深度基准面）与实际水位（EGM96）直接比，
 * 基准混用 ⇒ 披露反转：真低估 2.5m 的档（2/5/8/10/15m）不标，唯一不低估的档（请求 2.5m）
 * 反而标。
 */
const depthRefLevel = computed(() => floodStore.floodStatistics?.depthRefLevel)
const depthUnderstatedBy = computed(() => floodStore.floodStatistics?.depthUnderstatedBy ?? 0)
const depthActualLevel = computed<number | null>(() => {
  const stats = floodStore.floodStatistics
  const value = Number(stats?.actualWaterLevel ?? stats?.waterLevel)
  return Number.isFinite(value) ? value : null
})
/**
 * 参考档披露判据：档位不同，或同档但反演基准更低（depthUnderstatedBy > 0）。
 * 只看 depthUnderstatedBy 会漏掉“参考档高于实际档”（后端此时把它钳成 0，W19 只覆盖低估）。
 */
const depthIsReference = computed(() => {
  if (depthUnderstatedBy.value > 0) return true
  const ref = depthRefLevel.value
  const actual = depthActualLevel.value
  return typeof ref === 'number' && actual !== null && ref !== actual
})
const depthHint = computed(() => {
  if (!depthIsReference.value) return ''
  const ref = depthRefLevel.value
  if (depthUnderstatedBy.value > 0) {
    return `参考 ${ref}m 档 DEM 反演值（基准比实际档位低 ${depthUnderstatedBy.value}m）`
  }
  const actual = depthActualLevel.value
  const relation =
    typeof ref === 'number' && actual !== null && ref > actual
      ? '参考档高于实际档位'
      : '参考档与实际档位不同'
  return `参考 ${ref}m 档 DEM 反演值（${relation}，水深按该参考档反演）`
})

/** 设施分类统计（z039④）：聚合结果挂「受影响设施」行 title——后端已有 type，前端不新造数据 */
const facilityTypeSummary = computed(() => summarizeFacilityTypes(floodStore.affectedFacilities))

/** 影响评估是否已成功落地：未成功时设施/损失只能显示 —，不得沿用旧数组冒充本轮结果 */
const impactReady = computed(() => floodStore.impactStatus === 'success')

/**
 * 档位对齐披露（z039④）：请求水位向上取档后，面板/几何用的是**实际档**。
 * 两值不等才披露（请求 4.5 → 实际 5），避免被读成精确水位。
 */
const levelAdjustment = computed(() => {
  const stats = floodStore.floodStatistics
  const requested = Number(stats?.requestedWaterLevel)
  const actual = Number(stats?.actualWaterLevel ?? stats?.waterLevel)
  if (!Number.isFinite(requested) || !Number.isFinite(actual) || requested === actual) return null
  return { requested, actual }
})
const levelHint = computed(() =>
  levelAdjustment.value
    ? `请求 ${levelAdjustment.value.requested}m 档 → 实际取 ${levelAdjustment.value.actual}m 档（向上取档；面板数值与地图几何均按实际档）`
    : ''
)

/** 报告行：label + 值文本 + 可选后缀标注（⇧ / *）+ 可选 title/高亮类 */
interface ReportRow {
  label: string
  value: string
  title?: string
  valueClass?: 'highlight' | 'has-hint'
  mark?: { text: string; class: 'level-adjust-mark' | 'ref-mark'; title?: string }
}

const row = (label: string, value: string, extra: Partial<ReportRow> = {}): ReportRow => ({
  label,
  value,
  ...extra,
})

/** 统计字段缺失时显示 —；真实 0 仍显示 0 */
function formatMetric(value: number | undefined, unit: string): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value} ${unit}` : '—'
}

/**
 * 报告行唯一事实源：模板侧一段 v-for，不再逐行写标签/值的重复结构。
 *
 * 🔴 整张表以 floodStatistics 为门控：没有统计载荷时一行都不渲染，
 *    而不是用 `?? 0` 拼出「0 个 / 0元 / 无风险」——那会把「没拿到」伪装成「真的没有」。
 *    成功响应里的真实 0（水位 0m 的面积/风险）仍有完整 statistics，照常显示 0。
 */
const rows = computed<ReportRow[]>(() => {
  const s = floodStore.floodStatistics
  if (!s) return []
  const depthMark = depthIsReference.value ? { text: '*', class: 'ref-mark' as const } : undefined
  const upMark = levelAdjustment.value
    ? { text: '⇧', class: 'level-adjust-mark' as const, title: levelHint.value }
    : undefined
  const summary = impactReady.value ? facilityTypeSummary.value || undefined : undefined
  const loss = impactReady.value ? formatLoss(floodStore.totalLoss) : null
  const list: ReportRow[] = [
    row('淹没面积', formatMetric(s.floodArea, 'km²'), { mark: upMark }),
    row('平均水深', formatMetric(s.averageDepth, 'm'), { title: depthHint.value, mark: depthMark }),
    row('最大水深', formatMetric(s.maxDepth, 'm'), { title: depthHint.value, mark: depthMark }),
    row('受影响设施', impactReady.value ? `${floodStore.affectedFacilities.length} 个` : '—', {
      title: summary,
      valueClass: summary ? 'has-hint' : undefined,
    }),
    // 预估损失（X4）：以影响评估本轮落地值为准；未落地显示 —，不沿用旧 totalLoss。
    // * 与水深同一「参考值」语义：损失系数按设施类型估算（非实测），角标 + title 双通道披露。
    row('预估损失', loss === null ? '—' : `${loss}元`, {
      valueClass: 'highlight',
      title: '损失系数按设施类型估算（非实测），见 source-registry.json#flood-facility-loss',
      mark: loss === null ? undefined : { text: '*', class: 'ref-mark' },
    }),
    row('影响等级', impactLevel.value),
  ]
  if (affectedPorts.value.length) list.push(row('受影响港口', affectedPorts.value.join('、')))
  return list
})

/** 无数据时的占位文案：区分请求中 / 失败 / 成功空 / 未开始，均不显示伪零 */
const placeholder = computed<string | null>(() => {
  if (floodStore.hasAnalysisData) return null
  if (floodStore.analysisStatus === 'requesting') return '淹没分析中…'
  if (floodStore.analysisStatus === 'failure') return '淹没分析请求失败，暂无数据'
  return '暂无淹没分析结果'
})

/**
 * 旧结果标记：请求失败或成功空时，store 里的旧统计原样保留，
 * 这里显式标注它属于哪一档旧水位，避免被读成当前水位的分析结果。
 */
const staleInfo = computed<{ badge: string; detail: string } | null>(() => {
  const status = floodStore.analysisStatus
  if (!floodStore.hasAnalysisData) return null
  if (status !== 'failure' && status !== 'empty') return null
  const stats = floodStore.floodStatistics
  const oldLevel = stats?.actualWaterLevel ?? stats?.waterLevel ?? stats?.requestedWaterLevel
  const levelText = typeof oldLevel === 'number' ? `（水位 ${oldLevel}m）` : ''
  const cause = status === 'failure' ? '请求失败' : '未返回淹没统计'
  return {
    badge: `上次结果${levelText}`,
    detail: `水位 ${floodStore.waterLevel}m ${cause}，当前仍显示上次结果${levelText}`,
  }
})
</script>

<template>
  <div class="flood-analysis-report-panel">
    <!-- 标题区 -->
    <div class="panel-header">
      <div class="header-title">
        浸没分析报告
        <span v-if="staleInfo" class="stale-badge" :title="staleInfo.detail">{{
          staleInfo.badge
        }}</span>
      </div>
    </div>
    <!-- 灰色内容区：3.8宽×2.8高，距标题下方0.6cell、左右各0.1cell -->
    <div class="report-content">
      <!-- 无数据/失败/成功空一律走占位，不渲染伪零行（见 placeholder）；行集门控见 rows -->
      <div v-if="placeholder" class="report-placeholder">{{ placeholder }}</div>
      <div v-for="item in rows" :key="item.label" class="info-item">
        <span class="info-label">{{ item.label }}</span>
        <span class="info-value" :class="item.valueClass" :title="item.title"
          >{{ item.value
          }}<span v-if="item.mark" :class="item.mark.class" :title="item.mark.title">{{
            item.mark.text
          }}</span></span
        >
      </div>
    </div>
  </div>
</template>

<style scoped>
.flood-analysis-report-panel {
  width: 100%;
  height: 100%;
  padding: 0;
  background: var(--GCS-bg-panel-translucent);
  border-radius: var(--GCS-radius-md);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  position: relative;
}

/* 标题区：居中显示 */
.panel-header {
  display: flex;
  align-items: center;

  /* 左对齐：与选址/预测控制台的标题同一套阅读起点（2026-11-13 统一） */
  justify-content: flex-start;

  /* 与内容区同一条左基线（8px），标题不再比内容更靠里 */
  padding: 8px 8px 0;
  flex-shrink: 0;
}

.header-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--GCS-text-primary);
}

/* 灰色内容区：绝对定位，内容居中。
   尺寸来自内联 CSS 变量（contentStyle），外层可用普通选择器覆盖——内联变量不占权重。 */

/* 内容区改成 2 列「1×1 方块」网格（2026-11-13 重做）：
   原先是按 cell 变量绝对定位的灰底长条，6 行塞在一个大灰块里，行距和留白都很僵。
   现在每项一块（label + 值），与图层控制按钮同规格：圆角 18 / shadow-sm / 0.2cell 间隔。 */
.report-content {
  position: static;
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));

  /* 行高固定 64（与图层控制按钮同档），多出来的高度不塞进行里，
     而是平分到网格上下的留白（align-content:center）——间隔全局统一，不撑大。 */
  grid-auto-rows: 64px;

  /* 从标题下方起排、块铺满列宽（与图层按钮 144×64 同尺寸） */
  place-content: start stretch;
  gap: 16px;

  /* 左右不留额外缩进：块宽 = (内容宽 - 0.2cell)/2 = 144 ≈ 图层按钮的 1.8cell */
  margin: 6px 0 8px;
  background: transparent;
  border-radius: var(--GCS-radius-sm);
  box-sizing: border-box;
  align-items: stretch;
}

/* 旧结果标记：失败/成功空时旧统计仍在，徽章必须一眼可见；
   完整说明（当前水位 + 失败原因）走 title，避免挤占 2.8cell 的行区 */
.stale-badge {
  margin-left: 6px;
  padding: 0 4px;
  font-size: var(--GCS-font-size-xs);
  font-weight: 500;
  color: var(--GCS-color-warning);
  border: 1px solid var(--GCS-color-warning);
  border-radius: var(--GCS-radius-sm);
  cursor: help;
  vertical-align: middle;
}

/* 无数据占位：不渲染任何 0 值行（见 placeholder） */
.report-placeholder {
  font-size: 14px;
  color: var(--GCS-text-muted);
  text-align: center;
}

/* 信息行：左右对齐，占满灰色面板宽度 */
.info-item {
  /* 按图层控制按钮的规格：2 列、每块 64 高、间隔 0.2 cell(16px)、圆角 18 + shadow-sm */
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  padding: 4px 10px;
  background: var(--GCS-bg-panel);
  border-radius: var(--GCS-radius-md);
  box-shadow: var(--GCS-shadow-sm);
}

.info-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.info-label {
  color: var(--GCS-text-secondary);
}

.info-value {
  color: var(--GCS-text-primary);
  font-weight: 500;
}

.info-value.highlight {
  color: var(--GCS-color-danger);
  font-weight: 600;
}

.info-value.has-hint {
  cursor: help;
}

/* 档位对齐标注（⇧）：请求水位向上取档后，提示面板数字用的是实际档 */
.level-adjust-mark {
  margin-left: 2px;
  color: var(--GCS-text-secondary);
  cursor: help;
}

/* 水深参考档位标注（*）：提示该值来自 6 档 DEM 反演参考表而非当前水位 */
.ref-mark {
  margin-left: 2px;
  color: var(--GCS-text-secondary);
  cursor: help;
}
</style>
