// @vitest-environment jsdom
/**
 * 时间可达设施面板：直线预筛 → 路网时间过滤 → 回传页面。
 * 这里只钉「哪些候选留下、页面拿到什么」，不测地图图层（useRouteLayer 单测覆盖）。
 */
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  searchPois: vi.fn(),
  findPath: vi.fn(),
}))

vi.mock('@/services/poiService', () => ({
  poiService: { searchPois: mocks.searchPois },
}))

vi.mock('@/business/route-analysis/composables/useRouteApi', () => ({
  useRouteApi: () => ({ findPath: mocks.findPath }),
}))

import type { RoutePathResponseParsed } from '@/types/schemas'

import RouteReachabilityPanel from '../RouteReachabilityPanel.vue'

const ORIGIN = { lng: 108.5, lat: 21.5, name: '钦州港' }

const POI = (id: string, name: string, lng: number, lat: number, source = 'poi') => ({
  id,
  name,
  lng,
  lat,
  source,
  type: 'facility',
  city: '',
  district: null,
})

const POIS = [
  POI('a', '近港码头', 108.6, 21.5),
  POI('b', '中距堆场', 108.7, 21.5),
  POI('x', '不应出现的小区', 108.51, 21.5, 'xiaoqu'),
  POI('far', '远超预筛', 109.3, 21.5),
]

/** 按到点经度返回路网时间（a=12 / b=25），其余视为不可达 */
const PATH: Record<string, RoutePathResponseParsed> = {
  '108.6': {
    found: true,
    mode: 'time',
    distanceM: 9000,
    durationMin: 12,
    snapDistanceM: { from: 0, to: 0 },
    edgeCount: 4,
    coordinates: [
      [108.5, 21.5],
      [108.6, 21.5],
    ],
  },
  '108.7': {
    found: true,
    mode: 'time',
    distanceM: 21000,
    durationMin: 25,
    snapDistanceM: { from: 0, to: 0 },
    edgeCount: 8,
    coordinates: [
      [108.5, 21.5],
      [108.7, 21.5],
    ],
  },
}

function mountPanel(origin: typeof ORIGIN | null = ORIGIN) {
  return mount(RouteReachabilityPanel, { props: { origin } })
}

describe('RouteReachabilityPanel 时间可达设施', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.searchPois.mockResolvedValue(POIS)
    mocks.findPath.mockImplementation(async (params: { toLng: number }) => {
      const hit = PATH[String(params.toLng)]
      return hit ?? { found: false, reason: 'unreachable' }
    })
  })

  it('排除小区与超出直线预筛的点，只留路网时间达标的设施并按分钟升序回传', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    expect(mocks.searchPois).toHaveBeenCalledWith('', 200, expect.any(AbortSignal))
    // 30 分钟直线预筛 30km：a/b 入围，x 是小区、far 超距，均不该发起寻路
    expect(mocks.findPath).toHaveBeenCalledTimes(2)

    const rows = wrapper.findAll('.reach__row')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.text()).toContain('近港码头')
    expect(rows[0]?.text()).toContain('12 分钟')
    expect(rows[1]?.text()).toContain('中距堆场')
    expect(rows[1]?.text()).toContain('25 分钟')

    const emitted = wrapper.emitted('results')
    const lastResults = emitted?.[emitted.length - 1]
    expect(lastResults?.[0]).toMatchObject([
      { id: 'a', minutes: 12, distanceM: 9000, source: 'poi' },
      { id: 'b', minutes: 25, distanceM: 21000, source: 'poi' },
    ])
    expect(wrapper.text()).toContain('30 分钟内可达')
    expect(wrapper.text()).not.toContain('不应出现的小区')
  })

  it('切到 15 分钟档后按新阈值重算，只留下 12 分钟的点', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.findAll('.reach__mode')[0]!.trigger('click')
    await flushPromises()

    const rows = wrapper.findAll('.reach__row')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.text()).toContain('近港码头')
    expect(wrapper.findAll('.reach__mode')[0]?.attributes('aria-pressed')).toBe('true')
    expect(wrapper.text()).toContain('15 分钟内可达')
  })

  it('候选全部寻路失败时给可重试错误，而不是空态', async () => {
    mocks.searchPois.mockResolvedValue([POIS[0]])
    mocks.findPath.mockRejectedValue(new Error('network'))
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.find('[role="alert"]').text()).toContain('路网时间均计算失败')
    expect(wrapper.find('.reach__retry').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('没有可达设施')
  })

  it('无起点时不发请求，显示空态；返回按钮把动作交回页面', async () => {
    const wrapper = mountPanel(null)
    await flushPromises()

    expect(mocks.searchPois).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('没有可达设施')
    await wrapper.find('.reach__back').trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
  })

  it('点击结果行把选中设施交给页面定位', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.findAll('.reach__row')[1]!.trigger('click')
    expect(wrapper.emitted('select')?.[0]?.[0]).toMatchObject({
      id: 'b',
      lng: 108.7,
      lat: 21.5,
      minutes: 25,
    })
  })
})
