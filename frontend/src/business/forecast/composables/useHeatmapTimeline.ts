/**
 * 预测热力图的独立日时钟（C 模式）。
 *
 * 与 store.currentTime 解耦：时间轴/图表仍按月粒度播放（日数据不对外展示），
 * 热力图用一次性取回的日强度序列在 rAF 上连续推进并乒乓循环。
 * 每帧只回调一个归一化强度，由调用方落成图层 opacity —— 零请求、零重建。
 *
 * 日值是后端由官方月报派生的可视化插值、非观测值；这里只把它当强度曲线读，
 * 不产生任何日期标签、不写回 store，也不进任何图表。
 */
import { onScopeDispose, ref, type Ref } from 'vue'

import type { ForecastMapDataParsed } from '@/types/schemas'

/** 日强度序列：类型从 HTTP 边界 schema 派生，不另写一份（K1 §B2） */
export type DailyIntensity = NonNullable<ForecastMapDataParsed['daily']>

/**
 * 业务时间推进速率：36.5 天/秒 = 3 年走半分钟（用户 2026-11-11 定的观看节奏）。
 *
 * 为什么不是按「整轮固定秒数」归一：那会让节奏随数据窗口漂移——同一份代码在 3 年
 * 数据上是 3 年/30 秒，在现在的 15 年（2021-01…2035-12，180 个月）数据上就变成
 * 3 年/6 分钟，「很慢」的体感直接消失。固定天/秒则不管序列多长，演示里看到的
 * 推移速度恒定；代价是整轮时长随数据长度走：当前 5448 天 ≈ 149 秒单向、约 5 分钟往复。
 */
const DAYS_PER_SECOND = 36.5
/** 图层 opacity 区间：留出底色，不让热力层全黑也不让它全透 */
const MIN_OPACITY = 0.2
const MAX_OPACITY = 0.9
/** 单帧最大步进（毫秒）：标签页切回时避免一次跳掉一大段 */
const MAX_FRAME_DELTA_MS = 120

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** 有效序列一次性取出：各港不强行对齐，取最短真实长度（K1 §B7 缺月即短，不补齐） */
function validSeries(daily: DailyIntensity): number[][] {
  return Object.values(daily.ports).filter((series) => Array.isArray(series) && series.length > 0)
}

function lengthOf(series: number[][]): number {
  return series.length > 0 ? Math.min(...series.map((values) => values.length)) : 0
}

function peakOf(series: number[][]): number {
  let total = 0
  for (const values of series) {
    let peak = 0
    for (const value of values) if (value > peak) peak = value
    total += peak
  }
  return total
}

/** 浮点日位置 → 序列内线性插值（单点/空序列不伪造值） */
function sample(values: number[], position: number): number {
  const last = values.length - 1
  const index = clamp(Math.floor(position), 0, last)
  const next = values[Math.min(index + 1, last)]
  return values[index] + (next - values[index]) * clamp(position - index, 0, 1)
}

/**
 * 启动日时钟；注册与注销同作用域（K1 §A1）。
 * 乒乓往复：到末端反向，值连续、无「末帧跳回首帧」的亮度跳变。
 * 返回面为空——强度与日位置都经回调交给唯一消费者，不制造零消费成员。
 */
export function useHeatmapTimeline(
  daily: Ref<DailyIntensity | null>,
  onIntensity: (intensity: number, dayPosition: number) => void
): void {
  const position = ref(0)
  let rafId = 0
  let lastFrame = 0
  let direction = 1
  let disposed = false
  let source: DailyIntensity | null = null
  let series: number[][] = []
  let ceiling = 0
  let length = 0

  function frame(now: number): void {
    if (disposed) return
    rafId = requestAnimationFrame(frame)
    const data = daily.value
    if (!data) return
    if (data !== source) {
      source = data
      series = validSeries(data)
      ceiling = peakOf(series)
      length = lengthOf(series)
      position.value = 0
      direction = 1
      lastFrame = now
      return
    }
    if (length < 2 || ceiling <= 0) return

    const delta = Math.min(MAX_FRAME_DELTA_MS, Math.max(0, now - lastFrame))
    lastFrame = now
    position.value += (delta / 1000) * DAYS_PER_SECOND * direction
    if (position.value >= length - 1) {
      position.value = length - 1
      direction = -1
    }
    if (position.value <= 0) {
      position.value = 0
      direction = 1
    }
    let sum = 0
    for (const values of series) {
      sum += sample(values, Math.min(position.value, values.length - 1))
    }
    const normalized = Math.min(1, sum / ceiling)
    onIntensity(MIN_OPACITY + (MAX_OPACITY - MIN_OPACITY) * normalized, position.value)
  }

  rafId = requestAnimationFrame(frame)
  onScopeDispose(() => {
    disposed = true
    cancelAnimationFrame(rafId)
  })
}
