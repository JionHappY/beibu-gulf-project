import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'

import type { RouteQueryPayload, RouteReachableItem } from '@/types'

const mocks = vi.hoisted(() => ({
  updateRouteLayers: vi.fn(),
  clearRouteLayers: vi.fn(),
  updateReachableLayer: vi.fn(),
  clearReachableLayer: vi.fn(),
}))

vi.mock('@/business/route-analysis/composables/useRouteLayer', () => ({
  ROUTE_PATH_LAYER_ID: 'route-path',
  ROUTE_ENDPOINT_LAYER_ID: 'route-endpoint',
  useRouteLayer: () => ({
    updateRouteLayers: mocks.updateRouteLayers,
    clearRouteLayers: mocks.clearRouteLayers,
    updateReachableLayer: mocks.updateReachableLayer,
    clearReachableLayer: mocks.clearReachableLayer,
  }),
}))

vi.mock('@/stores', () => ({
  useMapStore: () => ({ currentRenderer: null }),
  useTaskStore: () => ({ getSlot: () => null, setDocked: vi.fn() }),
}))

import RouteAnalysisPage from '../RouteAnalysisPage.vue'
import { useSecondaryConsole } from '@/core'

const AppLayoutStub = defineComponent({
  name: 'AppLayout',
  setup(_props, { slots }) {
    const { activePanel } = useSecondaryConsole()
    return () =>
      h('div', [
        slots.left?.(),
        slots.right?.(),
        slots['secondary-console']?.({ panel: activePanel.value }),
      ])
  },
})

const GCSPanelStub = defineComponent({
  name: 'GCSPanel',
  setup(_props, { slots }) {
    return () => h('div', slots.default?.())
  },
})

const RouteControlPanelStub = defineComponent({
  name: 'RouteControlPanel',
  emits: ['query-result', 'query-cleared', 'cleared', 'dock'],
  setup() {
    return () => h('div', { class: 'route-control-stub' })
  },
})

const RouteReachabilityPanelStub = defineComponent({
  name: 'RouteReachabilityPanel',
  props: { origin: { type: Object, default: null } },
  emits: ['back', 'results', 'select'],
  setup() {
    return () => h('div', { class: 'route-reachability-stub' })
  },
})

const PAYLOAD: RouteQueryPayload = {
  segments: [
    {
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
  ],
  pointCount: 2,
  fromName: '钦州港',
  toName: '北海港',
  origin: { lng: 108.5, lat: 21.5, name: '钦州港' },
}

const REACHABLE: RouteReachableItem = {
  id: 'poi-1',
  name: '钦州港码头',
  source: 'poi',
  lng: 108.6,
  lat: 21.5,
  minutes: 12,
  distanceM: 9000,
}

describe('RouteAnalysisPage 时间可达设施接线', () => {
  beforeEach(() => {
    useSecondaryConsole().reset()
    vi.clearAllMocks()
  })

  it('结果带起点才出现入口；打开面板带同一圆心，结果上图、返回收起', async () => {
    const wrapper = mount(RouteAnalysisPage, {
      global: {
        stubs: {
          AppLayout: AppLayoutStub,
          GCSPanel: GCSPanelStub,
          StackSlot: true,
          RouteControlPanel: RouteControlPanelStub,
          RouteReachabilityPanel: RouteReachabilityPanelStub,
        },
      },
    })

    expect(wrapper.find('.reach-entry').exists()).toBe(false)

    wrapper.findComponent(RouteControlPanelStub).vm.$emit('query-result', PAYLOAD)
    await nextTick()

    const entry = wrapper.find('.reach-entry')
    expect(entry.exists()).toBe(true)

    await entry.trigger('click')
    await nextTick()

    expect(useSecondaryConsole().activePanel.value).toBe('reachable')
    const panel = wrapper.findComponent(RouteReachabilityPanelStub)
    expect(panel.exists()).toBe(true)
    expect(panel.props('origin')).toEqual(PAYLOAD.origin)

    panel.vm.$emit('results', [REACHABLE])
    expect(mocks.updateReachableLayer).toHaveBeenCalledWith([REACHABLE])

    panel.vm.$emit('back')
    expect(mocks.clearReachableLayer).toHaveBeenCalled()
    expect(useSecondaryConsole().activePanel.value).toBe('layers')
  })

  it('无起点坐标的旧结果不出现入口，控制台保持图层控制', async () => {
    const wrapper = mount(RouteAnalysisPage, {
      global: {
        stubs: {
          AppLayout: AppLayoutStub,
          GCSPanel: GCSPanelStub,
          StackSlot: true,
          RouteControlPanel: RouteControlPanelStub,
          RouteReachabilityPanel: RouteReachabilityPanelStub,
        },
      },
    })

    const { origin: _origin, ...withoutOrigin } = PAYLOAD
    wrapper.findComponent(RouteControlPanelStub).vm.$emit('query-result', withoutOrigin)
    await nextTick()

    expect(wrapper.find('.reach-entry').exists()).toBe(false)
    expect(useSecondaryConsole().activePanel.value).toBe('layers')
  })
})
