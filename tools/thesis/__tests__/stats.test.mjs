import { describe, expect, it } from 'vitest'

import { lisaCluster, spearmanById, topKStats } from '../lib.mjs'

const cells = (scores) => scores.map(([id, score]) => ({ id, score }))

describe('topKStats', () => {
  it('区分Jaccard与原集合替换率', () => {
    const a = cells(Array.from({ length: 50 }, (_, i) => [i + 1, 100 - i]))
    const b = cells([
      ...Array.from({ length: 30 }, (_, i) => [i + 1, 200 - i]),
      ...Array.from({ length: 20 }, (_, i) => [i + 51, 100 - i]),
    ])
    const r = topKStats(a, b, 50)
    expect(r.intersection).toBe(30)
    expect(r.jaccard).toBeCloseTo(3 / 7, 12)
    expect(r.oneMinusJaccard).toBeCloseTo(4 / 7, 12)
    expect(r.replacementRate).toBeCloseTo(0.4, 12)
  })

  it('同分用格ID确定顺序', () => {
    const a = cells([
      [3, 1],
      [1, 1],
      [2, 1],
    ])
    const b = cells([
      [2, 1],
      [3, 1],
      [1, 1],
    ])
    expect(topKStats(a, b, 2).intersection).toBe(2)
  })
})

describe('spearmanById', () => {
  it('按格ID对齐而非按输入顺序或分数排序', () => {
    const a = cells([
      [1, 0.1],
      [2, 0.2],
      [3, 0.3],
    ])
    const b = cells([
      [3, 0.2],
      [1, 0.1],
      [2, 0.3],
    ])
    expect(spearmanById(a, b)).toBe(0.5)
    expect(spearmanById([...a].reverse(), [...b].reverse())).toBe(0.5)
  })

  it('缺格或全集不同直接拒绝', () => {
    const a = cells([
      [1, 0.1],
      [2, 0.2],
    ])
    expect(() => spearmanById(a, cells([[1, 0.1]]))).toThrow('同一全集')
    expect(() => spearmanById(a, cells([[1, 0.1], [3, 0.2]]))).toThrow('缺格 2')
  })
})

describe('lisaCluster', () => {
  it('使用全部邻居均值判定四象限', () => {
    expect(lisaCluster(2, [1, 1, -1])).toBe('HH')
    expect(lisaCluster(2, [-1, -1, 1])).toBe('HL')
    expect(lisaCluster(-2, [1, 1, -1])).toBe('LH')
    expect(lisaCluster(-2, [-1, -1, 1])).toBe('LL')
  })

  it('单个反向邻居不能代表全部邻域', () => {
    expect(lisaCluster(2, [-1, 2, 2])).toBe('HH')
    expect(lisaCluster(2, [1, -2, -2])).toBe('HL')
  })

  it('零均值不属于正高值邻域', () => {
    expect(lisaCluster(2, [-1, 1, 0])).toBe('HL')
    expect(lisaCluster(-2, [-1, 1, 0])).toBe('LL')
  })
})
