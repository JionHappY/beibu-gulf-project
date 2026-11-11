// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'

import { useSecondaryConsole } from '@/core'

import DiversionPanel from '../DiversionPanel.vue'

const PORTS = [
  { id: 'qinzhou', name: '钦州', total: 750, share: 0.5 },
  { id: 'fangchenggang', name: '防城港', total: 600, share: 0.4 },
  { id: 'beihai', name: '北海', total: 150, share: 0.1 },
]
const TRANSFER = { coal: 400, grain: 800, ironOre: 300, sandCement: 0 }

beforeEach(() => {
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
