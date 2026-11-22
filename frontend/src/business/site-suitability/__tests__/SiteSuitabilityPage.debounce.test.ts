// @vitest-environment jsdom
/**
 * SiteSuitabilityPage 防抖冒烟测试（单元五判据）：
 * 挂载页面（真实 Pinia + mock 事务/图层），改变权重后断言——
 * ①300ms 内不触发更新（防抖）；②300ms 后恰好触发一次。
 * 事务/图层 mock 化，只验证页面自身装配与防抖逻辑。
 */
import { shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  updateLayer: vi.fn(),
  startTransaction: vi.fn(() => ({ transactionId: 1, signal: new AbortController().signal })),
  isTransactionValid: vi.fn(() => true),
  cancelAll: vi.fn(),
  runInTransaction: vi.fn((fn: () => unknown) => fn()),
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  onBeforeRouteLeave: vi.fn(),
}))

vi.mock('@/business/site-suitability/composables/useSiteSuitabilityRequest', () => ({
  useSiteSuitabilityRequest: () => ({
    runInTransaction: h.runInTransaction,
    startTransaction: h.startTransaction,
    isTransactionValid: h.isTransactionValid,
    cancelAll: h.cancelAll,
  }),
}))

vi.mock('@/business/site-suitability/composables/useSiteSuitabilityLayer', () => ({
  useSiteSuitabilityLayer: () => ({
    updateLayer: h.updateLayer,
    renderer: { value: { getType: () => '2d' } },
  }),
}))

vi.mock('@/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared')>()
  return { ...actual, useApiRequest: () => ({ apiRequest: h.apiRequest }) }
})

import { useSecondaryConsole } from '@/core'
import { useSiteSuitabilityStore } from '@/stores/siteSuitabilityStore'
import type { SiteSuitabilityResponseParsed } from '@/types/schemas'
import type { ScoredXiaoqu } from '@/types/xiaoqu'

import SiteAttributionPanel from '../components/SiteAttributionPanel.vue'
import SuitabilityConsolePanel from '../components/SuitabilityConsolePanel.vue'
import SiteSuitabilityPage from '../SiteSuitabilityPage.vue'

describe('SiteSuitabilityPage 防抖', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSecondaryConsole().reset()
    vi.clearAllMocks()
    h.apiRequest.mockResolvedValue([])
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('权重变化后 300ms 内不更新、300ms 后恰一次（防抖判据）', async () => {
    const wrapper = shallowMount(SiteSuitabilityPage, { global: { plugins: [] } })
    await wrapper.vm.$nextTick()
    h.updateLayer.mockClear()
    const state = useSiteSuitabilityStore()
    state.setWeight('inundation', 0.6)
    state.setWeight('land', 0.3)
    await wrapper.vm.$nextTick()
    expect(h.updateLayer).not.toHaveBeenCalled() // 防抖窗口内零触发
    vi.advanceTimersByTime(299)
    expect(h.updateLayer).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(h.updateLayer).toHaveBeenCalledTimes(1) // 300ms 整恰一次
    wrapper.unmount()
  })

  it('离页中止页面级辅助请求（地名与 defaults 共用 pageAbort）', async () => {
    const wrapper = shallowMount(SiteSuitabilityPage, { global: { plugins: [] } })
    await wrapper.vm.$nextTick()
    const poiCall = h.apiRequest.mock.calls.find((c) => String(c[0]).includes('/route/pois'))
    expect(poiCall, '地名请求未发出').toBeDefined()
    const signal = (poiCall?.[1] as { signal?: AbortSignal }).signal
    expect(signal).toBeInstanceOf(AbortSignal)
    expect(signal?.aborted).toBe(false)
    wrapper.unmount()
    expect(signal?.aborted).toBe(true)
  })

  it('离页后 defaults 迟到 → 不启动事务、不写图层', async () => {
    let releaseDefaults!: (value: unknown) => void
    h.apiRequest.mockImplementation((requestPath: string) => {
      if (String(requestPath).includes('/site-suitability/defaults')) {
        return new Promise((resolve) => {
          releaseDefaults = resolve
        })
      }
      return Promise.resolve([])
    })
    const wrapper = shallowMount(SiteSuitabilityPage, { global: { plugins: [] } })
    await wrapper.vm.$nextTick()
    const state = useSiteSuitabilityStore()
    state.setWeight('inundation', 0.6)
    await wrapper.vm.$nextTick()
    await vi.advanceTimersByTimeAsync(300)
    expect(typeof releaseDefaults, 'defaults 请求未挂起').toBe('function')
    wrapper.unmount()
    releaseDefaults(undefined)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.startTransaction).not.toHaveBeenCalled()
    expect(h.updateLayer).not.toHaveBeenCalled()
  })

  it('图层失败原因透传到左栏面板（P5-02 错误出口）', async () => {
    const wrapper = shallowMount(SiteSuitabilityPage, {
      global: {
        plugins: [],
        stubs: {
          AppLayout: { template: '<div><slot name="left" /><slot name="right" /></div>' },
          GCSPanel: { template: '<div><slot /></div>' },
        },
      },
    })
    await wrapper.vm.$nextTick()
    const state = useSiteSuitabilityStore()
    state.setError('更新选址分析图层失败，请重试')
    await wrapper.vm.$nextTick()

    const panel = wrapper.findComponent(SuitabilityConsolePanel)
    expect(panel.exists()).toBe(true)
    expect(panel.props('error')).toBe('更新选址分析图层失败，请重试')
    wrapper.unmount()
  })

  it('点候选行打开单格归因，并把选中格、名次与定稿权重传给面板', async () => {
    const wrapper = shallowMount(SiteSuitabilityPage, {
      global: {
        plugins: [],
        stubs: {
          AppLayout: {
            props: ['consoleOrder'],
            template:
              '<div><slot name="left" /><slot name="right" /><slot name="secondary-console" :panel="\'site-attribution\'" /></div>',
          },
          GCSPanel: { template: '<div><slot /></div>' },
        },
      },
    })
    await wrapper.vm.$nextTick()

    const state = useSiteSuitabilityStore()
    const fixture: SiteSuitabilityResponseParsed = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [108.5, 21.5] },
          properties: {
            id: 1,
            score: 0.9,
            inundation: 0.9,
            terrain: 0.5,
            land: 0.7,
            access: 0.6,
            demand: 0.8,
          },
        },
      ],
      metadata: {
        count: 1,
        weights: { inundation: 0.43, terrain: 0.08, land: 0.21, access: 0.11, demand: 0.17 },
        weightsSource: 'test',
        kdeP99: 0,
        minLandFrac: 0,
        maxLandFrac: 1,
        maxPortDistanceKm: 5,
      },
    }
    state.setData(fixture)
    await wrapper.vm.$nextTick()

    const consolePanel = wrapper.findComponent(SuitabilityConsolePanel)
    const item = consolePanel.props('candidates')[0] as ScoredXiaoqu
    expect(item).toBeDefined()
    consolePanel.vm.$emit('select', item)
    await wrapper.vm.$nextTick()

    expect(useSecondaryConsole().activePanel.value).toBe('site-attribution')
    const attribution = wrapper.findComponent(SiteAttributionPanel)
    expect(attribution.exists()).toBe(true)
    expect(attribution.props('candidate')).toEqual(item)
    expect(attribution.props('name')).toBe('格 #1')
    expect(attribution.props('rank')).toBe(1)
    expect(attribution.props('totalCandidates')).toBe(1)
    expect(attribution.props('topScore')).toBe(0.9)
    expect(attribution.props('weights')).toEqual(state.normalizedWeights())
    wrapper.unmount()
  })

  it('连续变化只触发末次（300ms 内三次写状态 → 一次更新）', async () => {
    const wrapper = shallowMount(SiteSuitabilityPage, { global: { plugins: [] } })
    await wrapper.vm.$nextTick()
    h.updateLayer.mockClear()
    const state = useSiteSuitabilityStore()
    state.setWeight('inundation', 0.5)
    await wrapper.vm.$nextTick() // watch 回调是微任务：先 flush 再推时钟，定时器才会被调度
    vi.advanceTimersByTime(200)
    state.setWeight('inundation', 0.7)
    await wrapper.vm.$nextTick()
    vi.advanceTimersByTime(200)
    state.setWeight('inundation', 0.9)
    await wrapper.vm.$nextTick()
    await vi.advanceTimersByTimeAsync(300)
    expect(h.updateLayer).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})
