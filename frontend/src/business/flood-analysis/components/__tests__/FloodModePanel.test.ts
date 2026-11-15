// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'

import GCSButton from '@/core/layout/components/GCSButton.vue'
import { useFloodStore } from '@/stores'

// composable 数据替身：四条剖面线（两行列表项的主行 name / 副行 port 数据源）
vi.mock('../../composables/useTerrainProfiles', () => ({
  useTerrainProfiles: () => ({
    profiles: ref([
      { id: 'qz-wharf-profile', name: '钦州港码头剖面', port: '钦州港' },
      { id: 'fcg-coastline-profile', name: '防城港岸线剖面', port: '防城港' },
      { id: 'bh-beach-profile', name: '北海港银滩剖面', port: '北海港' },
      { id: 'qz-mangrove-profile', name: '钦州港红树林湿地剖面', port: '钦州港' },
    ]),
    selectedProfileId: ref('qz-wharf-profile'),
    loadProfiles: vi.fn(async () => {}),
    getCurrentProfile: vi.fn(),
  }),
}))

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
    const wrapper = mountPanel()
    const store = useFloodStore()
    expect(store.demMode).toBe('ocean')

    const buttons = wrapper.findAllComponents(GCSButton)
    const ocean = buttons.find((button) => button.props('label') === '海洋 DEM')
    const land = buttons.find((button) => button.props('label') === '陆地 DEM')
    expect(ocean!.props('active')).toBe(true)

    await land!.trigger('click')
    expect(store.demMode).toBe('land')
    expect(land!.props('active')).toBe(true)
    expect(ocean!.props('active')).toBe(false)

    const before = store.demMode
    await land!.trigger('click')
    expect(store.demMode).toBe(before)
  })

  it('港口表单：两行列表项（剖面名+港口副行）、输入过滤、点选发射 select-profile', async () => {
    const wrapper = mountPanel({ activeProfileId: 'qz-wharf-profile' })

    // 无关键词 = 全量四条；两行结构（主行剖面名 + 副行港口）；当前选中项描边高亮
    let items = wrapper.findAll('.profile-item:not(.profile-item--none)')
    expect(items).toHaveLength(4)
    expect(items[0].find('.profile-item-name').text()).toBe('钦州港码头剖面')
    expect(items[0].find('.profile-item-sub').text()).toBe('港口 · 钦州港')
    expect(items[0].classes()).toContain('profile-item--active')

    // 输入「红树林」→ 过滤一条；点选发射 select-profile（id 直通）
    const search = wrapper.find('.profile-search')
    await search.setValue('红树林')
    items = wrapper.findAll('.profile-item:not(.profile-item--none)')
    expect(items).toHaveLength(1)
    expect(items[0].find('.profile-item-name').text()).toBe('钦州港红树林湿地剖面')
    await items[0].trigger('click')
    expect(wrapper.emitted('select-profile')?.[0]).toEqual(['qz-mangrove-profile'])

    // active 跟随 prop（父级回写）；keyword 已清空回全量，按名找红树林项
    await wrapper.setProps({ activeProfileId: 'qz-mangrove-profile' })
    const mangrove = wrapper
      .findAll('.profile-item')
      .find((w) => w.find('.profile-item-name').text().includes('红树林'))
    expect(mangrove?.classes()).toContain('profile-item--active')

    // 无匹配关键词 → 空态占位
    await search.setValue('不存在的港口')
    expect(wrapper.find('.profile-item--none').exists()).toBe(true)
  })
})
