// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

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

  it('港口表单：聚焦展开浮层、点选回显选中名并收起、失焦保持回显', async () => {
    const wrapper = mountPanel({ activeProfileId: 'qz-wharf-profile' })

    const search = wrapper.find('.profile-search')
    // 未聚焦：placeholder 回显当前选中剖面名（value 空，聚焦才进入编辑）
    expect(search.attributes('placeholder')).toBe('钦州港码头剖面')
    expect((search.element as HTMLInputElement).value).toBe('')

    const list = wrapper.find('.profile-list')
    // 挂载初态：浮层收起（v-show style 含 display:none）
    expect(list.attributes('style')).toContain('display: none')

    // 聚焦：清空进入编辑 + 展开浮层（v-show：展开态 style 不含 display:none）
    await search.trigger('focus')
    expect((search.element as HTMLInputElement).value).toBe('')
    expect(list.attributes('style')).not.toContain('none')

    // 全量四条、两行结构、第一条 active
    const items = wrapper.findAll('.profile-item:not(.profile-item--none)')
    expect(items).toHaveLength(4)
    expect(items[0].find('.profile-item-name').text()).toBe('钦州港码头剖面')
    expect(items[0].find('.profile-item-sub').text()).toBe('港口 · 钦州港')
    expect(items[0].classes()).toContain('profile-item--active')

    // 点选「北海港银滩剖面」→ 回显其名 + 收浮层 + 发射 select-profile
    const bh = items.find((w) => w.find('.profile-item-name').text() === '北海港银滩剖面')
    await bh!.trigger('click')
    expect((search.element as HTMLInputElement).value).toBe('北海港银滩剖面')
    expect(wrapper.emitted('select-profile')?.[0]).toEqual(['bh-beach-profile'])
    expect(list.attributes('style')).toContain('display: none')

    // 失焦回显：单组件挂载无父级联动，回显走 props 权威值（qz-wharf 未变）
    await search.trigger('blur')
    expect((search.element as HTMLInputElement).value).toBe('钦州港码头剖面')

    // 父级回写 props（activeProfileId → bh）→ 回显跟随新选中
    await wrapper.setProps({ activeProfileId: 'bh-beach-profile' })
    expect((search.element as HTMLInputElement).value).toBe('北海港银滩剖面')
  })
})
