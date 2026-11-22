import { COMPARE_TOLERANCE } from '@/shared/constants'
// 面板注册表：位置与尺寸的事实单源（布局层通用形状）。
// 为什么是注册表：面板 id/列/顺序/宽高此前散落在页面模板的字面量里，
// 新增面板靠记忆找位置；事实应进数据，约束应进断言。
// 本文件只收通用形状，不收任何页面清单（页面清单归各自归属层声明）。
export type PanelZone = 'left' | 'right'

/** 两列的唯一枚举：布局引擎与页面定位都从这里派生，禁止各自手写 ['left','right']。 */
export const PANEL_ZONES: readonly PanelZone[] = ['left', 'right']

export interface PanelSpec {
  id: string
  title: string
  zone: PanelZone
  order: number
  /** 宽（格），必须为 SUBCELL 的整数倍 */
  w: number
  /** 高（格），必须为 SUBCELL 的整数倍 */
  h: number
  /** 1 = 紧凑档优先保留 */
  priority: 1 | 2 | 3
  defaultCollapsed?: boolean
  /** 与下一块的总间距（格）；缺省走 panelGap。用于 4×8 外框中间留说明带 */
  gapAfter?: number
}

/** 偏移允许刻度：整数 × SUBCELL（旧模板 1.25 之类非倍数字面量在此非法） */
const SUBCELL = 0.5

/** 尺寸非法即抛（注册期拒绝，不靠注释提醒） */
function assertCellMultiple(value: number, what: string): void {
  const ratio = value / SUBCELL
  if (!Number.isFinite(value) || Math.abs(ratio - Math.round(ratio)) > COMPARE_TOLERANCE) {
    throw new Error(`${what}=${value} 不是 ${SUBCELL} 的整数倍（面板尺寸只允许整数×SUBCELL）`)
  }
}

export function definePanels(specs: PanelSpec[]): PanelSpec[] {
  const seen = new Set<string>()
  for (const s of specs) {
    if (seen.has(s.id)) throw new Error(`面板 id 重复: ${s.id}`)
    seen.add(s.id)
    assertCellMultiple(s.w, `${s.id}.w`)
    assertCellMultiple(s.h, `${s.id}.h`)
    if (s.gapAfter != null) assertCellMultiple(s.gapAfter, `${s.id}.gapAfter`)
  }
  // 保留逐项浅拷贝：definePanels 只负责校验，返回副本以保住"入参不被返回物别名"的既有语义
  // （2026-10-12 删掉原先注入的 `collapsible: true` 默认值——该字段全仓零读，属投机预留）
  return specs.map((s) => ({ ...s }))
}
