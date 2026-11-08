// 面板派生位置：注册表 → GCSPanel props 的纯函数桥。
// 为什么存在：offset-y 手写字面量只在 cell=80 时与标题行对齐，
// cell=70/90 时差 2.5px 与标题行重叠；公式收表后多档自洽。
// 口径与 computeLayout 桌面堆叠同源（首个 = 标题行 1 格 + 间距，后续累加 h + 间距；
// gapAfter 覆盖单块到下一块的总间距，4×8 外框的说明带靠它留出整格）。
import { computed, type ComputedRef } from 'vue'

import { PANEL_SPACING } from './config'
import { TITLE_H_CELLS, orderedZonePanels } from './layoutEngine'
import type { PanelSpec, PanelZone } from './panelRegistry'
import { useGCS } from './useGCS'

/** GCSPanel 定位 props 子集（w/h 必填，锚点只收上下两角） */
interface PanelPlacement {
  w: number
  h: number
  anchor: 'top-left' | 'top-right'
  offsetX: number
  offsetY: number
}

/** 面板间距的 Cell 值：0.1 Cell（20px）随 cell 档位换算。 */
export function panelGapY(cellPx: number): number {
  const c = cellPx > 0 && Number.isFinite(cellPx) ? cellPx : 80
  return PANEL_SPACING / c
}

/** 桌面首块面板顶边（Cell）：标题行 1 格 + 上下 SAFE_MARGIN；cell=80 时 = 1.25。 */
export function topPanelOffsetY(cellPx: number): number {
  return TITLE_H_CELLS + panelGapY(cellPx)
}

/** 两块 4×4 之间保留 0.1 Cell 间距时，第二块的 offset-y（Cell）；cell=80 时 = 5.5。 */
export function stackedSecondOffsetY(cellPx: number): number {
  return topPanelOffsetY(cellPx) + 4 + panelGapY(cellPx)
}

/** 与两块 4×4（含 0.1 Cell 间距）同底的 4×8 外框高度（Cell）；cell=80 时 = 8.25。 */
export function stretchedFourByEightHeight(cellPx: number): number {
  return 8 + panelGapY(cellPx)
}

/** 4×8 外框内下块高度（Cell）：3.5 格 + 外框拉伸的 0.1 Cell，末边与外框同底。 */
export function stretchedLowerPanelHeight(cellPx: number): number {
  return 3.5 + panelGapY(cellPx)
}

/** 页面内首块面板的响应式 offsetY：与 computeLayout/placementsFor 同源，别再写死 1.25。 */
export function useTopPanelOffset(): ComputedRef<number> {
  const { cellPixel } = useGCS()
  return computed(() => topPanelOffsetY(cellPixel.value))
}

/** 两块 4×4 拼 4×8 时第二块的响应式 offsetY。 */
export function useStackedSecondOffset(): ComputedRef<number> {
  const { cellPixel } = useGCS()
  return computed(() => stackedSecondOffsetY(cellPixel.value))
}

/** 与两块 4×4（含间距）同底的 4×8 外框高度。 */
export function useStretchedFourByEightHeight(): ComputedRef<number> {
  const { cellPixel } = useGCS()
  return computed(() => stretchedFourByEightHeight(cellPixel.value))
}

/** 4×8 外框内下块的响应式高度（与外框底边齐平）。 */
export function useStretchedLowerPanelHeight(): ComputedRef<number> {
  const { cellPixel } = useGCS()
  return computed(() => stretchedLowerPanelHeight(cellPixel.value))
}

/** 注册表 × cell → 每面板定位（cell 非法时按 80 兜底，与 PPS 同口径） */
export function placementsFor(panels: PanelSpec[], cellPx: number): Record<string, PanelPlacement> {
  const c = cellPx > 0 && Number.isFinite(cellPx) ? cellPx : 80
  const gapCells = PANEL_SPACING / c
  const out: Record<string, PanelPlacement> = {}
  for (const zone of ['left', 'right'] as PanelZone[]) {
    const ordered = orderedZonePanels(panels, zone)
    let cursor = topPanelOffsetY(c)
    for (const p of ordered) {
      out[p.id] = {
        w: p.w,
        h: p.h,
        anchor: zone === 'left' ? 'top-left' : 'top-right',
        offsetX: 0,
        offsetY: cursor,
      }
      cursor += p.h + (p.gapAfter ?? gapCells)
    }
  }
  return out
}

/** 页面薄 wrapper：跟随全局 cell 档位（与 GCSPanel 内部同源） */
export function usePanelPlacements(
  panels: PanelSpec[]
): ComputedRef<Record<string, PanelPlacement>> {
  const { cellPixel } = useGCS()
  return computed(() => placementsFor(panels, cellPixel.value))
}
