import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DataFilesService } from '../src/infra/files/data-files.service'
import {
  deriveDailySeries,
  generateSpatialValues,
} from '../src/modules/forecast/services/forecast-engine'
import { ForecastService } from '../src/modules/forecast/services/forecast.service'

// 日强度派生（热力图连续播放）。判据针对「月累计 → 日均 → 相邻月线性过渡」这条口径：
// 删字面 / 停用 / 等价重构 / 同义改写四条变异都要能被下面的断言挡住。
// 三个月的日均值刻意取 10 / 8 / 9（不同值）：若取同值，插值退化成常数，
// 「停用插值」的违约样本会全绿，判据等于没写（C2 §3 夹具不得与生产输入同值）。
const MONTHLY = [
  { time: '2024-01', value: 310 }, // 31 天 → 日均 10
  { time: '2024-02', value: 232 }, // 2024 闰年 29 天 → 日均 8
  { time: '2024-03', value: 279 }, // 31 天 → 日均 9
]

function makeService(readFile: (p: string) => Promise<string>): ForecastService {
  return new ForecastService(new DataFilesService(readFile))
}

function makeFixture() {
  const historical = []
  for (let i = 0; i < 24; i++) {
    const year = 2024 + Math.floor(i / 12)
    const month = (i % 12) + 1
    historical.push({
      time: `${year}-${String(month).padStart(2, '0')}`,
      value: 300 + i * 5,
      type: 'historical',
    })
  }
  return {
    indicator: 'cargo',
    unit: '万吨',
    data: {
      p1: {
        historical,
        spatial: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [108.590379, 21.726917] },
              properties: { portId: 'p1', portName: '港口A' },
            },
          ],
        },
      },
    },
  }
}

const FIXTURE = makeFixture()

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('deriveDailySeries — 月累计派生日强度', () => {
  it('长度 = 前 n-1 月天数之和 + 1（不做补齐）', () => {
    expect(deriveDailySeries(MONTHLY)).toHaveLength(31 + 29 + 1)
  })

  it('首值 = 首月月累计/当月天数，末值 = 末月日均', () => {
    const series = deriveDailySeries(MONTHLY)
    expect(series[0]).toBeCloseTo(310 / 31, 10)
    expect(series[series.length - 1]).toBeCloseTo(279 / 31, 10)
  })

  it('月内逐日线性过渡，不是整月台阶（停用插值必红）', () => {
    const series = deriveDailySeries(MONTHLY)
    expect(series[15]).toBeCloseTo(10 + (8 - 10) * (15 / 31), 8)
    expect(series[15]).not.toBe(series[0])
    expect(series[45]).toBeCloseTo(8 + (9 - 8) * ((45 - 31) / 29), 8)
  })

  it('闰年 2 月按 29 天均摊，不写死 30 天', () => {
    const series = deriveDailySeries(MONTHLY)
    expect(series).toHaveLength(31 + 29 + 1)
    expect(series[59]).toBeCloseTo(8 + (9 - 8) * (28 / 29), 8)
  })

  it('相邻日变化率比相邻月变化率小一个量级（插值的意义）', () => {
    const series = deriveDailySeries(MONTHLY)
    let maxDaily = 0
    for (let i = 1; i < series.length; i++) {
      maxDaily = Math.max(maxDaily, Math.abs(series[i] - series[i - 1]) / series[i - 1])
    }
    const maxMonthly = Math.max(
      Math.abs(MONTHLY[1].value - MONTHLY[0].value) / MONTHLY[0].value,
      Math.abs(MONTHLY[2].value - MONTHLY[1].value) / MONTHLY[1].value
    )
    expect(maxDaily).toBeLessThan(maxMonthly / 10)
  })

  it('空序列返回空；单点返回该月日均', () => {
    expect(deriveDailySeries([])).toEqual([])
    expect(deriveDailySeries([{ time: '2024-02', value: 290 }])).toEqual([10])
  })

  it('非法月串显式失败，不伪造 30 天', () => {
    expect(() => deriveDailySeries([{ time: '2024-13', value: 1 }])).toThrow('月份越界')
    expect(() => deriveDailySeries([{ time: '2024', value: 1 }])).toThrow('月串不是 YYYY-MM')
  })
})

describe('/forecast/map 的 daily 开关', () => {
  it('不带开关时响应形状与旧版一致（无 daily）；带开关时才有（阳性对照）', async () => {
    const readFile = vi.fn().mockResolvedValue(JSON.stringify(FIXTURE))
    const service = makeService(readFile as unknown as (p: string) => Promise<string>)

    const plain = (await service.getMapData('cargo', '2024-01')) as Record<string, unknown>
    expect(plain).not.toHaveProperty('daily')

    const withDaily = (await service.getMapData(
      'cargo',
      '2024-01',
      1.0,
      'baseline',
      true
    )) as Record<string, unknown>
    expect(withDaily).toHaveProperty('daily')
    const daily = withDaily.daily as { step: string; unit: string; ports: Record<string, number[]> }
    expect(daily.step).toBe('day')
    expect(daily.unit).toBe('万吨/日')
    expect(Object.keys(daily.ports)).toContain('p1')
    expect(daily.ports.p1.length).toBeGreaterThan(60)
    expect(daily.ports.p1.every(Number.isFinite)).toBe(true)
  })

  it('展示端点不携带日序列（日值只供热力图消费）', async () => {
    const readFile = vi.fn().mockResolvedValue(JSON.stringify(FIXTURE))
    const service = makeService(readFile as unknown as (p: string) => Promise<string>)
    const timeseries = (await service.getTimeSeriesData(
      'cargo',
      'p1',
      '2024-01',
      '2024-03',
      'month'
    )) as Record<string, unknown>
    expect(timeseries).not.toHaveProperty('daily')
  })
})

describe('散射点形状与时间无关（连续播放不闪的前提）', () => {
  const spatial = [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [108.590379, 21.726917] },
      properties: { portId: 'p1', portName: '港口A' },
    },
  ]

  it('不同 timePoint 的散射点坐标逐位相同，只有 value 随月变', () => {
    const jan = generateSpatialValues(MONTHLY, [], '2024-01', spatial)
    const feb = generateSpatialValues(MONTHLY, [], '2024-02', spatial)
    expect(jan.map((f) => f.geometry.coordinates)).toEqual(feb.map((f) => f.geometry.coordinates))
    expect(jan.map((f) => f.properties.value)).not.toEqual(feb.map((f) => f.properties.value))
  })
})
