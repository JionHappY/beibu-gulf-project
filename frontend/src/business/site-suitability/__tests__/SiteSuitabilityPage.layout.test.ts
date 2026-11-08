// 本页派生位置双判据：①注册表在 1320×800 strict 下零重叠不溢出不越界；
// ②派生值在 cell=80 时等于旧模板字面量（像素零变化），cell=70 时贴标题行。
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
    const radar = layout.rects.find((r) => r.id === 'radar')!
    const candidates = layout.rects.find((r) => r.id === 'candidates')!
    expect(candidates.y - (radar.y + radar.h)).toBe(80)
    for (const r of layout.rects) {
      expect(r.x).toBeGreaterThanOrEqual(PANEL_MARGIN)
      expect(r.x + r.w).toBeLessThanOrEqual(1320 - PANEL_MARGIN)
      expect(r.y + r.h).toBeLessThanOrEqual(800 - PANEL_MARGIN)
    }
  })

  it('cell=80 派生值按 4×8 口径落在 1.2/5.7', () => {
    expect(placementsFor(SITE_SUITABILITY_PANELS, 80)).toEqual({
      radar: { w: 4, h: 3.5, anchor: 'top-left', offsetX: 0, offsetY: 1.2 },
      candidates: { w: 4, h: 3.5, anchor: 'top-left', offsetX: 0, offsetY: 5.7 },
      control: { w: 4, h: 4, anchor: 'top-right', offsetX: 0, offsetY: 1.2 },
    })
  })

  it('cell=70 首面板顶边贴标题行底（旧字面量差 2.5px 即红）', () => {
    const first = placementsFor(SITE_SUITABILITY_PANELS, 70).radar
    expect(PANEL_MARGIN + first.offsetY * 70).toBeCloseTo(104)
  })
})
