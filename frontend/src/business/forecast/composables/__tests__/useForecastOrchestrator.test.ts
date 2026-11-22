import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'

import { useForecastStore, useMapStore } from '@/stores'

import { provideForecastOrchestrator } from '../useForecastOrchestrator'

/**
 * 编排器的 loading 归属（W1-04）：四路并发共用一个 isRequesting，
 * 必须由 Promise.all 外层托管；任何一路先完成都不能清掉仍在飞的其它路。
 */
const mocks = vi.hoisted(() => ({
  loadTimeseries: vi.fn(),
  loadComparison: vi.fn(),
}))

vi.mock('../useForecastTimeseries', () => ({
  useForecastTimeseries: () => ({ load: mocks.loadTimeseries }),
}))
vi.mock('../useForecastComparison', () => ({
  useForecastComparison: () => ({ load: mocks.loadComparison }),
}))

function deferred() {
  let resolve!: () => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = () => res()
    reject = rej
  })
  return { promise, resolve, reject }
}

let wrapper: ReturnType<typeof mount> | undefined

function mountOrchestrator(
  updateForecastLayer: (transactionId: number, signal: AbortSignal) => Promise<void>
) {
  let orchestrator: ReturnType<typeof provideForecastOrchestrator> | undefined
  const Host = defineComponent({
    setup() {
      orchestrator = provideForecastOrchestrator({ updateForecastLayer })
      return () => h('div')
    },
  })
  wrapper = mount(Host)
  if (!orchestrator) throw new Error('orchestrator not provided')
  return orchestrator
}

describe('useForecastOrchestrator loading', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    mocks.loadTimeseries.mockReset()
    mocks.loadComparison.mockReset()
    const mapStore = useMapStore()
    mapStore.setCurrentRenderer({} as never)
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    vi.restoreAllMocks()
  })

  it('三路并行时，任一路未完就不提前清 loading', async () => {
    const ts = deferred()
    const cmp = deferred()
    const layer = deferred()
    mocks.loadTimeseries.mockReturnValue(ts.promise)
    mocks.loadComparison.mockReturnValue(cmp.promise)
    const update = vi.fn(() => layer.promise)
    const orchestrator = mountOrchestrator(update)
    const store = useForecastStore()

    const running = orchestrator.doForecastUpdate()
    expect(store.isRequesting).toBe(true)

    ts.resolve()
    await flushPromises()
    expect(store.isRequesting).toBe(true)

    cmp.resolve()
    await flushPromises()
    expect(store.isRequesting).toBe(true)

    layer.resolve()
    await running
    expect(store.isRequesting).toBe(false)
  })

  it('异常路径同样在整批结束后清 loading', async () => {
    const layer = deferred()
    mocks.loadTimeseries.mockResolvedValue(undefined)
    mocks.loadComparison.mockResolvedValue(undefined)
    const update = vi.fn(() => layer.promise)
    const orchestrator = mountOrchestrator(update)
    const store = useForecastStore()

    const running = orchestrator.doForecastUpdate()
    expect(store.isRequesting).toBe(true)

    layer.reject(new Error('boom'))
    await expect(running).rejects.toThrow('boom')
    expect(store.isRequesting).toBe(false)
  })

  it('旧事务结束不回写新事务的 loading', async () => {
    const firstTs = deferred()
    const firstCmp = deferred()
    const firstLayer = deferred()
    mocks.loadTimeseries.mockImplementationOnce(() => firstTs.promise).mockResolvedValue(undefined)
    mocks.loadComparison.mockImplementationOnce(() => firstCmp.promise).mockResolvedValue(undefined)
    const update = vi
      .fn()
      .mockImplementationOnce(() => firstLayer.promise)
      .mockResolvedValue(undefined)
    const orchestrator = mountOrchestrator(update)
    const store = useForecastStore()

    const first = orchestrator.doForecastUpdate()
    expect(store.isRequesting).toBe(true)

    await orchestrator.doForecastUpdate()
    expect(store.isRequesting).toBe(false)

    firstTs.resolve()
    firstCmp.resolve()
    firstLayer.resolve()
    await first
    expect(store.isRequesting).toBe(false)
  })
})
