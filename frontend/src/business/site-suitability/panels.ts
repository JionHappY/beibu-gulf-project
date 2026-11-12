// 本页面板清单：位置事实的唯一出处（模板只 v-bind，不写字面量）。
// 左栏整块 4×8 已收进 SuitabilityConsolePanel（面板内部自有排版），此处只剩右侧控制面板。
import { definePanels, type PanelSpec } from '@/shared'

export const SITE_SUITABILITY_PANELS: PanelSpec[] = definePanels([
  { id: 'control', title: '适宜性控制', zone: 'right', order: 1, w: 4, h: 4, priority: 1 },
])
