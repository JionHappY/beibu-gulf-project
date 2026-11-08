import { describe, expect, it } from 'vitest'

import { isFiniteNumber, toFiniteNumber } from '../src/common/utils/to-finite-number'

// E3：`Number.isFinite(Number(x))` 曾手抄 6 份（flood 4 + favorites 1 + 前端 1），
// 收成单点后这里锁住它的两条语义，防止有人把实现改回「||」形态（0 被当缺失）。
describe('toFiniteNumber / isFiniteNumber（数值化单点）', () => {
  it('合法 0 必须原样返回，不被 fallback 顶掉', () => {
    expect(toFiniteNumber(0, 0.8)).toBe(0)
    expect(toFiniteNumber('0', 0.8)).toBe(0)
  })

  it('非有限值回落 fallback（NaN / Infinity / 非数字串）', () => {
    expect(toFiniteNumber('abc', 7)).toBe(7)
    expect(toFiniteNumber(Number.NaN, 7)).toBe(7)
    expect(toFiniteNumber(Number.POSITIVE_INFINITY, 7)).toBe(7)
    expect(toFiniteNumber(undefined, 7)).toBe(7)
  })

  it('null 仍是 Number(null)=0 —— 是否把它当缺失由调用方先判', () => {
    expect(toFiniteNumber(null, 7)).toBe(0)
    expect(isFiniteNumber(null)).toBe(true)
  })

  it('isFiniteNumber 与 toFiniteNumber 同判据（字符串数字算合法）', () => {
    expect(isFiniteNumber('12.5')).toBe(true)
    expect(isFiniteNumber('')).toBe(true) // Number('') === 0，与旧口径一致
    expect(isFiniteNumber('abc')).toBe(false)
    expect(isFiniteNumber(null)).toBe(true)
  })
})
