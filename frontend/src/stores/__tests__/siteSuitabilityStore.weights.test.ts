// @vitest-environment jsdom
/**
 * 归一化权重回归：
 * 旧实现把最后一个键写成 `1 - 前序四舍五入和`，前序整体向上时最后一项变负，
 * 后端 scoring 对 <0 抛错 → 选址接口 400。这里锁住「五项非负 + 和=1 + 4 位小数」。
 */
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import { useSiteSuitabilityStore } from '../siteSuitabilityStore'

const KEYS = ['inundation', 'terrain', 'land', 'access', 'demand'] as const

function expectValidWeights(weights: Record<string, number>): void {
  let sum = 0
  for (const key of KEYS) {
    const value = weights[key]
    expect(value, key).toBeGreaterThanOrEqual(0)
    expect(value, key).toBeLessThanOrEqual(1)
    // 4 位小数，且换算回基点后是整数
    expect(Number.isInteger(Math.round(value * 10000)), key).toBe(true)
    expect(Math.abs(value * 10000 - Math.round(value * 10000)), key).toBeLessThan(1e-9)
    sum += value
  }
  expect(sum).toBeCloseTo(1, 10)
}

describe('siteSuitabilityStore.normalizedWeights', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('拉高一个准则后其余等比压缩，归一到非负且和为 1', () => {
    const store = useSiteSuitabilityStore()
    store.setWeight('inundation', 0.5)
    expectValidWeights(store.normalizedWeights())
  })

  it('审计复现序列：inundation=0.05 后 demand=0，不得出现负权重', () => {
    const store = useSiteSuitabilityStore()
    store.setWeight('inundation', 0.05)
    store.setWeight('demand', 0)
    const weights = store.normalizedWeights()
    expect(weights.demand).toBeGreaterThanOrEqual(0)
    expectValidWeights(weights)
  })

  it('连续拖动 200 次仍保持非负且和为 1', () => {
    const store = useSiteSuitabilityStore()
    for (let i = 0; i < 200; i += 1) {
      const key = KEYS[i % KEYS.length]
      store.setWeight(key, ((i * 37) % 101) / 100)
      expectValidWeights(store.normalizedWeights())
    }
  })
})
