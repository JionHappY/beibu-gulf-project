/**
 * 分流份额并入预测页：按年取、按年缓存。
 *
 * 承重约束只有两条，都由自动播放的实际节奏逼出来：
 * - 同一年内换月不许重发（一年 12 帧，重发就是 12 倍流量）；
 * - 回拖到取过的年份不许重发（缓存按年）。
 */
import { createPinia, setActivePinia } from 'pinia'
import { effectScope } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/shared'
import { useForecastStore } from '@/stores/forecastStore'

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }))

vi.mock('@/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared')>()
  return { ...actual, useApiRequest: () => ({ apiRequest }) }
})

import { useDiversionShare } from '../useDiversionShare'

/** 后端 /diversion/breakdown 形状的最小响应（只保留本组合式消费的字段） */
function breakdown(year: number) {
  return {
    year,
    transfer: { year, coal: 400, grain: 800, ironOre: 300, sandCement: 0 },
    // 故意按「小 → 大」插入：排序若不是真在算，用例必须红
    byPort: {
      beihai: { coal: 40, grain: 70, ironOre: 40, total: 150 },
      qinzhou: { coal: 200, grain: 400, ironOre: 150, total: 750 },
      fangchenggang: { coal: 160, grain: 330, ironOre: 110, total: 600 },
    },
    sankeyFlows: [],
  }
}

describe('useDiversionShare', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    apiRequest.mockReset()
    apiRequest.mockImplementation((_url: string, opts: { params: { year: number } }) =>
      Promise.resolve(breakdown(opts.params.year))
    )
  })

  it('首帧按当前年份取一次，端口按总量降序且占比合计为 1', async () => {
    const store = useForecastStore()
    store.currentTime = '2035-06'
    const { ports, total, year } = useDiversionShare()
    await vi.waitFor(() => expect(ports.value).toHaveLength(3))

    expect(year.value).toBe(2035)
    expect(apiRequest).toHaveBeenCalledTimes(1)
    expect(ports.value.map((p) => p.id)).toEqual(['qinzhou', 'fangchenggang', 'beihai'])
    expect(ports.value.map((p) => p.name)).toEqual(['钦州', '防城港', '北海'])
    expect(total.value).toBeCloseTo(1500)
    expect(ports.value.reduce((acc, p) => acc + p.share, 0)).toBeCloseTo(1)
    expect(ports.value[0]!.share).toBeCloseTo(0.5)
  })

  it('同一年内换月不重发', async () => {
    const store = useForecastStore()
    store.currentTime = '2035-06'
    const { ports } = useDiversionShare()
    await vi.waitFor(() => expect(ports.value).toHaveLength(3))

    store.currentTime = '2035-11'
    await Promise.resolve()
    expect(apiRequest).toHaveBeenCalledTimes(1)
  })

  it('响应年份与当前年份不一致时不展示（防止旧年数据挂到新年）', async () => {
    apiRequest.mockResolvedValueOnce(breakdown(2034))
    const store = useForecastStore()
    store.currentTime = '2035-06'
    const { ports, data } = useDiversionShare()

    await vi.waitFor(() => expect(data.value?.year).toBe(2034))
    expect(ports.value).toHaveLength(0)
  })

  it('取数失败时清空旧年份数据，不保留上一年结论', async () => {
    const store = useForecastStore()
    store.currentTime = '2035-06'
    const { ports, data } = useDiversionShare()
    await vi.waitFor(() => expect(ports.value).toHaveLength(3))

    apiRequest.mockRejectedValueOnce(new Error('400'))
    store.currentTime = '2036-01'
    await vi.waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(data.value).toBeNull())
  })

  it('离页取消：作用域停止后请求 signal 被 abort', () => {
    const captured: { signal?: AbortSignal } = {}
    apiRequest.mockImplementation((_url: string, opts: { signal?: AbortSignal }) => {
      captured.signal = opts.signal
      return new Promise(() => {})
    })
    const store = useForecastStore()
    store.currentTime = '2035-06'
    const scope = effectScope()
    scope.run(() => useDiversionShare())
    expect(captured.signal).toBeInstanceOf(AbortSignal)
    expect(captured.signal?.aborted).toBe(false)
    scope.stop()
    expect(captured.signal?.aborted).toBe(true)
  })

  it('请求失败：记录 warn 并置 failed，面板可区分“不可用”与“未就绪”', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
    apiRequest.mockRejectedValueOnce(new Error('400'))
    const store = useForecastStore()
    store.currentTime = '2035-06'
    const { failed } = useDiversionShare()
    await vi.waitFor(() => expect(failed.value).toBe(true))
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('分流份额请求失败'),
      expect.objectContaining({ year: 2035 })
    )
  })

  it('跨年重发，回拖到取过的年份走缓存', async () => {
    const store = useForecastStore()
    store.currentTime = '2035-06'
    const { ports } = useDiversionShare()
    await vi.waitFor(() => expect(ports.value).toHaveLength(3))

    store.currentTime = '2036-01'
    await vi.waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(2))

    store.currentTime = '2035-01'
    await vi.waitFor(() => expect(ports.value).toHaveLength(3))
    expect(apiRequest).toHaveBeenCalledTimes(2)
  })
})
