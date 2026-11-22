import { chartColor } from '@/shared'

/** ECharts HTML tooltip 的稳定样式挂点；全局圆角只在 style.css 定义一次 */
export const CHART_TOOLTIP_CLASS = 'gcs-chart-tooltip'
/** ECharts 默认行内写 4px，必须由 extraCssText 覆盖为统一外层圆角 */
export const CHART_TOOLTIP_EXTRA_CSS =
  'border-radius: var(--GCS-radius-lg); max-width: 220px; white-space: normal;'

interface ChartTitleOption {
  text: string | undefined
  left: number
  textStyle: { color: string; fontSize: number; fontWeight: number }
}

/** 图表标题：折线/柱状、桑基、雷达共用，16px/600 与主文字色只在这里改 */
export function chartTitleOption(title: string | undefined, dark: boolean): ChartTitleOption {
  return {
    text: title,
    /* 左对齐：与面板标题、内容同一条左基线（2026-11-13 统一） */
    left: 8,
    textStyle: {
      color: chartColor('textPrimary', dark),
      fontSize: 16,
      fontWeight: 600,
    },
  }
}

/** 轴线：直角坐标 x 轴与雷达轴共用同一主题色 */
export function chartAxisLineOption(dark: boolean): { lineStyle: { color: string } } {
  return { lineStyle: { color: chartColor('axisLine', dark) } }
}
