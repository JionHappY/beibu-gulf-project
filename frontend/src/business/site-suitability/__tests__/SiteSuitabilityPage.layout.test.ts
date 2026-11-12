// 本页派生位置判据：左栏已收成 SuitabilityConsolePanel 一整块 4×8（内部自排），
// 注册表只剩右侧控制面板 —— 这里只钉它，以及「面板在 1320×800 下不越界」。
import { describe, expect, it } from 'vitest'

import { computeLayout, findOverlaps, PANEL_MARGIN, placementsFor } from '@/shared'

import { SITE_SUITABILITY_PANELS } from '../panels'

describe('SiteSuitabilityPage 布局派生', () => {
  it('1320×800 strict：零重叠 + 不溢出 + 不越界', () => {
    const layout = computeLayout(SITE_SUITABILITY_PANELS, { width: 1320, height: 800 }, 'desktop', {
      strict: true,
    })
    expect(layout.overflow).toEqual([])
    expect(findOverlaps(layout.rects)).toEqual([])
    for (const r of layout.rects) {
      expect(r.x).toBeGreaterThanOrEqual(PANEL_MARGIN)
      expect(r.x + r.w).toBeLessThanOrEqual(1320 - PANEL_MARGIN)
      expect(r.y + r.h).toBeLessThanOrEqual(800 - PANEL_MARGIN)
    }
  })

  it('cell=80 派生值：控制面板 4×4 落右上 1.2', () => {
    expect(placementsFor(SITE_SUITABILITY_PANELS, 80)).toEqual({
      control: { w: 4, h: 4, anchor: 'top-right', offsetX: 0, offsetY: 1.2 },
    })
  })

  it('cell=70 首面板顶边贴标题行底（旧字面量差 2.5px 即红）', () => {
    const first = placementsFor(SITE_SUITABILITY_PANELS, 70).control
    expect(PANEL_MARGIN + first.offsetY * 70).toBeCloseTo(104)
  })
})
