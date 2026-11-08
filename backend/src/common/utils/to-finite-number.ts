/**
 * 数值化收口：`Number(x)` 后判有限，不有限就用 fallback。
 *
 * 治的失效：`Number.isFinite(Number(x)) ? Number(x) : fallback` 这形态在服务层被手抄
 * 多份，每次手抄都会漏掉一半——只写 `Number(x) || fallback`（0 被误当缺失）、
 * 只写 `x ?? fallback`（字符串 `"abc"` 变成 NaN 静默进算式）或写
 * `Number.isFinite(x)`（字符串 `"12"` 被当成非法而丢掉合法值）。
 *
 * **`Number(null)` 是 0，本函数不改变这一点**：调用方若要把 null 当「缺失」，
 * 必须自己先判（见 `flood.service.ts` 的 `hasElevation`——那里明确要求 null 与
 * undefined 同判缺失，是刻意的领域语义，不能由通用工具替它决定）。
 */
export function toFiniteNumber(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

/** 与 `toFiniteNumber` 同判据的布尔形态（过滤/门控点用，避免写 `Number.isFinite(toFiniteNumber(x, NaN))`） */
export function isFiniteNumber(value: unknown): boolean {
  return Number.isFinite(Number(value))
}
