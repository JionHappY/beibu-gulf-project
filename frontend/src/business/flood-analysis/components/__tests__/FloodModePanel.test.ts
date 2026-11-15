// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'

import GCSButton from '@/core/layout/components/GCSButton.vue'
import { useFloodStore } from '@/stores'

import FloodModePanel from '../FloodModePanel.vue'

function mountPanel(props: Record<string, unknown> = {}) {
  return mount(FloodModePanel, {
    props,
    global: { plugins: [createPinia()] },
  })
}

describe('FloodModePanel', () => {
  it('两个入口独立切换：蓝→白收起，白→蓝显示', async () => {
    const wrapper = mountPanel({ mode: 'layers' })

    const buttons = wrapper.findAllComponents(GCSButton)
    const layersButton = buttons.find((button) => button.props('label') === '图层控制')
    const profileButton = buttons.find((button) => button.props('label') === '剖面分析')
    expect(layersButton).toBeDefined()
    expect(profileButton).toBeDefined()
    expect(layersButton!.props('active')).toBe(true)
    expect(profileButton!.props('active')).toBe(false)

    await layersButton!.trigger('click')
    expect(wrapper.emitted('update:mode')?.[0]).toEqual([null])

    await profileButton!.trigger('click')
    expect(wrapper.emitted('update:mode')?.[1]).toEqual(['profile'])

    await wrapper.setProps({ mode: 'profile' })
    expect(layersButton!.props('active')).toBe(false)
    expect(profileButton!.props('active')).toBe(true)
  })

  it('DEM 基准互斥：写 floodStore.demMode；点击已选中的一格不重复写', async () => {
    setActivePinia(createPinia())
    const wrapper = mountPanel()
    const store = useFloodStore()
    expect(store.demMode).toBe('ocean')

    const buttons = wrapper.findAllComponents(GCSButton)
    const ocean = buttons.find((button) => button.props('label') === '海洋 DEM')
    const land = buttons.find((button) => button.props('label') === '陆地 DEM')
    expect(ocean).toBeDefined()
    expect(land).toBeDefined()
    expect(ocean!.props('active')).toBe(true)

    await land!.trigger('click')
    expect(store.demMode).toBe('land')
    expect(land!.props('active')).toBe(true)
    expect(ocean!.props('active')).toBe(false)

    // 已选中的陆地再点：不重复写（互斥保持）
    const before = store.demMode
    await land!.trigger('click')
    expect(store.demMode).toBe(before)
  })

  it('港口表单：三格港口 + 第 4 格预留空位；点格发射 select-port，active 由 prop 判定', async () => {
    const wrapper = mountPanel({ activePort: 'qz' })

    const cells = wrapper.findAll('.port-cell')
    expect(cells).toHaveLength(4)
    // 第 4 格为预留空位：虚框、无事件
    expect(cells[3].classes()).toContain('port-cell--empty')

    // 三格文案与默认 active（prop 传入 qz）
    expect(cells[0].text()).toBe('钦州港')
    expect(cells[1].text()).toBe('防城港')
    expect(cells[2].text()).toBe('北海')
    expect(cells[0].classes()).toContain('port-cell--active')
    expect(cells[1].classes()).not.toContain('port-cell--active')

    await cells[1].trigger('click')
    expect(wrapper.emitted('select-port')?.[0]).toEqual(['fcg'])

    // active 跟随 prop 变化（父级回写）
    await wrapper.setProps({ activePort: 'fcg' })
    expect(cells[1].classes()).toContain('port-cell--active')
    expect(cells[0].classes()).not.toContain('port-cell--active')
  })
})
