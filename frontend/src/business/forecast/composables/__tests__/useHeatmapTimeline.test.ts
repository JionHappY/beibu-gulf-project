import { effectScope, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type DailyIntensity, useHeatmapTimeline } from '../useHeatmapTimeline'

// 夹具刻意取非恒定日值：若全取同值，线性插值与「整月台阶」不可区分，
// 「停用插值」的违约样本会全绿（C2 §3 夹具不得与生产输入同值）。
const SERIES = [10, 20, 30, 20, 10]
/** 单帧最大日步进 = 120ms × 36.5 天/秒 = 4.38（与 useHeatmapTimeline 的 DAYS_PER_SECOND 同源） */
const MAX_STEP = 4.38

function fixture(): DailyIntensity {
  return { step: 'day', unit: '万吨/日', ports: { p1: [...SERIES], p2: [4, 8, 12] } }
}

let queue: FrameRequestCallback[] = []
let cancelRaf: ReturnType<typeof vi.fn>

function step(now: number): void {
  queue.shift()?.(now)
}

beforeEach(() => {
  queue = []
  cancelRaf = vi.fn()
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    queue.push(cb)
    return queue.length
  })
  vi.stubGlobal('cancelAnimationFrame', cancelRaf)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function collect(calls: Array<[number, number]>): { intensity: number[]; positions: number[] } {
  return {
    intensity: calls.map(([value]) => value),
    positions: calls.map(([, position]) => position),
  }
}

describe('useHeatmapTimeline — rAF 日时钟（在唯一消费者的回调边界上断言）', () => {
  it('数据就绪后每帧回调强度，落在 [0.2, 0.9]', () => {
    const daily = ref<DailyIntensity | null>(fixture())
    const calls: Array<[number, number]> = []
    const scope = effectScope()
    scope.run(() => useHeatmapTimeline(daily, (...args) => calls.push(args)))
    step(1000) // 首帧只初始化数据源，不回调
    expect(calls).toHaveLength(0)
    step(2000)
    step(3000)
    expect(calls.length).toBe(2)
    for (const [value] of calls) {
      expect(value).toBeGreaterThanOrEqual(0.2)
      expect(value).toBeLessThanOrEqual(0.9)
    }
    scope.stop()
  })

  it('强度逐帧连续变化，不是整月台阶（停用插值必红）', () => {
    // 200 天缓升序列 + 16ms 帧（真机 rAF 节拍）：每帧只推进 0.584 天。
    // 关键在「逐帧都变」——把 sample() 的线性插值换成取整，同一天会连着两帧取到同一个值，
    // 这条断言就红（1000ms 帧会一帧跨 4.38 天，取整也帧帧在变，判据退化）。
    const ramp = Array.from({ length: 200 }, (_, i) => 10 + i * 0.1)
    const daily = ref<DailyIntensity | null>({
      step: 'day',
      unit: '万吨/日',
      ports: { p1: [...ramp] },
    })
    const calls: Array<[number, number]> = []
    const scope = effectScope()
    scope.run(() => useHeatmapTimeline(daily, (...args) => calls.push(args)))
    let now = 0
    for (let i = 0; i < 60; i++) {
      now += 16
      step(now)
    }
    const { intensity } = collect(calls)
    expect(intensity.length).toBeGreaterThan(10)
    for (let i = 1; i < intensity.length; i++) {
      expect(intensity[i]).not.toBe(intensity[i - 1])
      expect(Math.abs(intensity[i] - intensity[i - 1])).toBeLessThan(0.2)
    }
    scope.stop()
  })

  it('推进速率钉在 36.5 天/秒（改常量必红）', () => {
    // 长序列保证不会被末端钳制：200 天够跑 5 秒。首帧只做数据源初始化，
    // 之后 10 个 100ms 帧 = 1 秒，应推进 36.5 天——把常量改回 3 这里立刻红。
    const long = Array.from({ length: 200 }, (_, i) => 10 + i * 0.1)
    const daily = ref<DailyIntensity | null>({
      step: 'day',
      unit: '万吨/日',
      ports: { p1: [...long] },
    })
    const calls: Array<[number, number]> = []
    const scope = effectScope()
    scope.run(() => useHeatmapTimeline(daily, (...args) => calls.push(args)))

    let now = 1000
    step(now) // 初始化
    for (let i = 0; i < 10; i++) {
      now += 100
      step(now)
    }
    const { positions } = collect(calls)
    expect(positions).toHaveLength(10)
    // 每帧 100ms × 36.5 天/秒 = 3.65 天；10 帧累计 36.5 天
    expect(positions[positions.length - 1]).toBeCloseTo(36.5, 1)
    scope.stop()
  })

  it('到末端反向播放：位置连续、无「末帧跳回首帧」', () => {
    // 40 天序列：按 36.5 天/秒、每帧 1 秒推进，第 9 帧触底反弹——序列太短会在首帧
    // 就被钳到末端，那样「反向」断言是空转的（本仓对假绿的判据）。
    const long = Array.from({ length: 40 }, (_, i) => 10 + i)
    const daily = ref<DailyIntensity | null>({
      step: 'day',
      unit: '万吨/日',
      ports: { p1: [...long] },
    })
    const calls: Array<[number, number]> = []
    const scope = effectScope()
    scope.run(() => useHeatmapTimeline(daily, (...args) => calls.push(args)))
    let now = 0
    for (let i = 0; i < 30; i++) {
      now += 1000
      step(now)
    }
    const { positions } = collect(calls)
    expect(Math.max(...positions)).toBeLessThanOrEqual(long.length - 1)
    expect(positions.some((value, i) => i > 0 && value < positions[i - 1])).toBe(true)
    for (let i = 1; i < positions.length; i++) {
      expect(Math.abs(positions[i] - positions[i - 1])).toBeLessThanOrEqual(MAX_STEP + 1e-9)
    }
    scope.stop()
  })

  it('数据源切换帧不回调；下一帧从起点重新推进', () => {
    const daily = ref<DailyIntensity | null>(fixture())
    const calls: Array<[number, number]> = []
    const scope = effectScope()
    scope.run(() => useHeatmapTimeline(daily, (...args) => calls.push(args)))
    step(1000)
    step(2000)
    step(3000)
    const before = calls.length
    expect(before).toBeGreaterThan(0)

    daily.value = { step: 'day', unit: '万吨/日', ports: { p1: [...SERIES] } }
    step(4000)
    expect(calls.length).toBe(before)
    step(5000)
    expect(calls[calls.length - 1][1]).toBeLessThanOrEqual(MAX_STEP + 1e-9)
    scope.stop()
  })

  it('scope 注销后撤销 rAF 且不再回调', () => {
    const daily = ref<DailyIntensity | null>(fixture())
    const calls: Array<[number, number]> = []
    const scope = effectScope()
    scope.run(() => useHeatmapTimeline(daily, (...args) => calls.push(args)))
    step(1000)
    step(2000)
    scope.stop()
    expect(cancelRaf).toHaveBeenCalled()
    const before = calls.length
    step(3000)
    expect(calls.length).toBe(before)
  })
})
