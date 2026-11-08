// 本页面板清单：位置事实的唯一出处（模板只 v-bind，不写字面量）。
// 左列上下各 3.5 格，中间隔 1 格给 4×8 外框的说明带；control 仍为紧凑档优先保留。
import { definePanels, type PanelSpec } from '@/shared'

export const SITE_SUITABILITY_PANELS: PanelSpec[] = definePanels([
  {
    id: 'radar',
    title: '得分分布雷达',
    zone: 'left',
    order: 1,
    w: 4,
    h: 3.5,
    gapAfter: 1,
    priority: 2,
  },
  { id: 'candidates', title: '候选格名单', zone: 'left', order: 2, w: 4, h: 3.5, priority: 2 },
  { id: 'control', title: '适宜性控制', zone: 'right', order: 1, w: 4, h: 4, priority: 1 },
])
