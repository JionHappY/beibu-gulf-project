import { afterEach, describe, expect, it, vi } from 'vitest'

import type MapBrowserEvent from 'ol/MapBrowserEvent'

import { createHoverThrottle } from '../hoverThrottle'

type HoverEvent = MapBrowserEvent<PointerEvent>

function hoverEvent(id: number): HoverEvent {
  return { id } as unknown as HoverEvent
}

describe('createHoverThrottle', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('一帧只回调最后一个事件；cancel 取消排队中的帧', () => {
    const frames: FrameRequestCallback[] = []
    const cancel = vi.fn()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb)
      return frames.length
    })
    vi.stubGlobal('cancelAnimationFrame', cancel)
    const seen: HoverEvent[] = []
    const throttle = createHoverThrottle((evt) => seen.push(evt))

    throttle.schedule(hoverEvent(1))
    throttle.schedule(hoverEvent(2))
    expect(frames).toHaveLength(1)

    frames[0]?.(0)
    expect(seen).toHaveLength(1)
    expect((seen[0] as unknown as { id: number }).id).toBe(2)

    throttle.schedule(hoverEvent(3))
    throttle.cancel()
    expect(cancel).toHaveBeenCalledWith(2)
  })
})
