// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'

import { useSecondaryConsole } from '@/core'
import { useForecastStore } from '@/stores'

import DiversionPanel from '../DiversionPanel.vue'

const PORTS = [
  { id: 'qinzhou', name: '钦州', total: 750, share: 0.5 },
  { id: 'fangchenggang', name: '防城港', total: 600, share: 0.4 },
  { id: 'beihai', name: '北海', total: 150, share: 0.1 },
]
const TRANSFER = { coal: 400, grain: 800, ironOre: 300, sandCement: 0 }

beforeEach(() => {
  setActivePinia(createPinia())
  useSecondaryConsole().reset()
})

describe('DiversionPanel 分流分析面板', () => {
  it('渲染三港分摊与四货种构成，条宽按各自口径归一', () => {
    const wrapper = mount(DiversionPanel, {
      props: { year: 2031, ports: PORTS, total: 1500, transfer: TRANSFER },
    })

    expect(wrapper.text()).toContain('2031 年口径')
    expect(wrapper.text()).toContain('1,500.00')
    expect(wrapper.findAll('.share-row')).toHaveLength(3)
    const pcts = wrapper.findAll('.share-pct').map((n) => n.text())
    expect(pcts).toEqual(['50%', '40%', '10%'])

    // 货种条按本组最大值（粮 800）归一：煤 400 → 50%，砂石 0 → 0%
    const widths = wrapper.findAll('.cargo-bar i').map((n) => n.attributes('style'))
    expect(widths[0]).toContain('width: 50%')
    expect(widths[1]).toContain('width: 100%')
    expect(widths[3]).toContain('width: 0%')
    expect(wrapper.text()).toContain('铁矿石')
  })

  it('该年无数据时给出口径说明，不渲染空条', () => {
    const wrapper = mount(DiversionPanel, {
      props: { year: 2026, ports: [], total: 0, transfer: null },
    })

    expect(wrapper.findAll('.share-row')).toHaveLength(0)
    expect(wrapper.findAll('.cargo-row')).toHaveLength(0)
    expect(wrapper.text()).toContain('2027')
  })

  it('返回图层把二级控制台切回 layers', async () => {
    useSecondaryConsole().openConsole('diversion')
    const wrapper = mount(DiversionPanel, {
      props: { year: 2031, ports: PORTS, total: 1500, transfer: TRANSFER },
    })

    await wrapper.find('button.back-btn').trigger('click')
    await nextTick()
    expect(useSecondaryConsole().activePanel.value).toBe('layers')
  })
})

// 运河情景并入本面板后判据随迁（原 CanalScenarioPanel.test 的两例）：
// 组件换了宿主，判断没变——cargo 四档可选、非 cargo 只留基线。
describe('DiversionPanel 运河情景（并入后）', () => {
  function chips(wrapper: ReturnType<typeof mount>) {
    return wrapper.findAll('button.scenario-chip')
  }

  it('cargo 下四档可选：点「中位」写 store.canalScenario 并改选中态', async () => {
    const store = useForecastStore()
    const wrapper = mount(DiversionPanel, {
      props: { year: 2031, ports: PORTS, total: 1500, transfer: TRANSFER },
    })

    expect(chips(wrapper).map((c) => c.text())).toEqual(['基线', '设计', '中位', '诱导'])
    expect(store.canalScenario).toBe('baseline')
    expect(chips(wrapper)[0].classes()).toContain('sel')

    await chips(wrapper)[2].trigger('click')
    expect(store.canalScenario).toBe('median')
    await nextTick()
    expect(chips(wrapper)[2].classes()).toContain('sel')
    expect(chips(wrapper)[0].classes()).not.toContain('sel')
  })

  it('非 cargo 指标：非基线三档 disabled 且点击不改 store', async () => {
    const store = useForecastStore()
    store.setActiveIndicator('container')
    await nextTick()
    const wrapper = mount(DiversionPanel, {
      props: { year: 2031, ports: PORTS, total: 1500, transfer: TRANSFER },
    })

    const flags = chips(wrapper).map((c) => (c.element as HTMLButtonElement).disabled)
    expect(flags).toEqual([false, true, true, true])

    await chips(wrapper)[1].trigger('click')
    await chips(wrapper)[3].trigger('click')
    expect(store.canalScenario).toBe('baseline')
  })
})
