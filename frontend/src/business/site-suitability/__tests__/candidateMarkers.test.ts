import { describe, expect, it } from 'vitest'

import { binColor, candidatePointFeatures, type ScoredPoint } from '../candidateMarkers'

function pts(scores: number[]): ScoredPoint[] {
  return scores.map((score, i) => ({ lng: 108 + i * 0.03, lat: 21.6, score }))
}

describe('候选点分档与几何', () => {
  it('按秩切五档：10 个格 ⇒ 每档 2 个，升序对齐', () => {
    const fc = candidatePointFeatures(
      pts([0.52, 0.58, 0.61, 0.64, 0.7, 0.73, 0.78, 0.82, 0.9, 0.96])
    )
    expect(fc.features.map((f) => f.properties.bin)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4])
  })

  it('并列分数也均分五档，且两次构建的档位一致（截图可比）', () => {
    const ties = Array.from({ length: 20 }, (_, i) => ({
      lng: 108 + (i % 5) * 0.03,
      lat: 21.6 + Math.floor(i / 5) * 0.03,
      score: 0.6,
    }))
    const a = candidatePointFeatures(ties).features.map((f) => f.properties.bin)
    const b = candidatePointFeatures(ties).features.map((f) => f.properties.bin)
    expect(a).toEqual(b)
    expect(a.filter((x) => x === 0)).toHaveLength(4)
    expect(a.filter((x) => x === 4)).toHaveLength(4)
  })

  it('保留候选格精确经纬度，输出 Point 而非蓝色方块', () => {
    const [f] = candidatePointFeatures([{ lng: 108.6, lat: 21.7, score: 0.81 }]).features
    expect(f.geometry.type).toBe('Point')
    expect(f.geometry.coordinates).toEqual([108.6, 21.7])
    expect(f.properties).toEqual({ score: 0.81, bin: 0 })
  })

  it('坐标非有限的格被丢弃（不让一条脏点塌掉整层）', () => {
    const withBad = [
      { lng: 108.6, lat: 21.7, score: 0.9 },
      { lng: Number.NaN, lat: 21.7, score: 0.9 },
    ]
    expect(candidatePointFeatures(withBad).features).toHaveLength(1)
  })

  it('空输入返回空要素集，不抛异常', () => {
    expect(candidatePointFeatures([]).features).toHaveLength(0)
  })

  it('五档使用不同的橙黄定位色，越界下标夹到两端', () => {
    expect(binColor(-3)).toBe('#fff7bc')
    expect(binColor(4)).toBe('#d94801')
    expect(binColor(99)).toBe('#d94801')
    expect(new Set(Array.from({ length: 5 }, (_, i) => binColor(i))).size).toBe(5)
  })
})
