import type MapBrowserEvent from 'ol/MapBrowserEvent'

export interface HoverThrottle {
  schedule(evt: MapBrowserEvent<PointerEvent>): void
  cancel(): void
}

/**
 * 按帧合并 pointermove 的 hover 命中：一帧只测最后一个像素，离开后不再排队。
 * 不进 OLRenderer：z016 行数棘轮已到冻结上限；不进 renderers/：渲染器互引禁令。
 */
export function createHoverThrottle(
  onHover: (evt: MapBrowserEvent<PointerEvent>) => void
): HoverThrottle {
  let frame: number | null = null
  let pending: MapBrowserEvent<PointerEvent> | null = null
  return {
    schedule(evt: MapBrowserEvent<PointerEvent>): void {
      pending = evt
      if (frame !== null) return
      frame = requestAnimationFrame(() => {
        frame = null
        const next = pending
        pending = null
        if (next) onHover(next)
      })
    },
    cancel(): void {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      pending = null
    },
  }
}
