import { describe, expect, it } from 'vitest'

import { cellNames, directionOf, distanceKm } from '../cellNames'

const PLACES = [
  { name: '钦州港', lng: 108.59, lat: 21.72 },
  { name: '北海港', lng: 109.13, lat: 21.41 },
]

describe('cellNames 候选格可读命名', () => {
  it('取最近的地名，并按方位拼「地名 + 方位 + 块」', () => {
    // 钦州港正东约 0.02°（≈2km）：应得「钦州港东块」
    expect(cellNames([{ lng: 108.61, lat: 21.72 }], PLACES)).toEqual(['钦州港东块'])
    // 北海港正北约 0.02°
    expect(cellNames([{ lng: 109.13, lat: 21.43 }], PLACES)).toEqual(['北海港北块'])
  })

  it('同一地名同一方位的多格追加一号/二号（不出现重名）', () => {
    const cells = [
      { lng: 108.61, lat: 21.72 },
      { lng: 108.615, lat: 21.721 },
      { lng: 108.612, lat: 21.719 },
    ]
    expect(cellNames(cells, PLACES)).toEqual(['钦州港东块', '钦州港东块二号', '钦州港东块三号'])
  })

  it('相邻方位能区分（东北 vs 东）', () => {
    const origin = { lng: 108.59, lat: 21.72 }
    expect(directionOf(origin, { lng: 108.61, lat: 21.74 })).toBe('东北')
    expect(directionOf(origin, { lng: 108.61, lat: 21.72 })).toBe('东')
    expect(directionOf(origin, { lng: 108.59, lat: 21.7 })).toBe('南')
  })

  it('无地名数据时返回空串，不编造地名', () => {
    expect(cellNames([{ lng: 108.6, lat: 21.7 }], [])).toEqual([''])
  })

  it('距离量级正确（同点 0，1° 纬度约 111km）', () => {
    expect(distanceKm({ lng: 108, lat: 21 }, { lng: 108, lat: 21 })).toBe(0)
    const one = distanceKm({ lng: 108, lat: 21 }, { lng: 108, lat: 22 })
    expect(one).toBeGreaterThan(110)
    expect(one).toBeLessThan(112)
  })
})
