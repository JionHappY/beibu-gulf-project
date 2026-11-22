// @vitest-environment jsdom
/**
 * P5-02：业务页必须给显式、可恢复的错误出口。
 * 这里只钉面板自己的契约——错误条可见 + 重试按钮把动作交回页面；
 * 「失败原因由谁写入 store」由 useSiteSuitabilityLayer 的用例覆盖。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import type { ScoredXiaoqu } from '@/types/xiaoqu'

import SuitabilityConsolePanel from '../SuitabilityConsolePanel.vue'

function mountPanel(error: string | null, candidates: ScoredXiaoqu[] = []) {
  return mount(SuitabilityConsolePanel, {
    props: {
      data: null,
      loading: false,
      candidates,
      totalCells: 0,
      maxPortDistanceKm: 5,
      names: [],
      error,
    },
    global: {
      stubs: {
        GCSPanel: { template: '<div><slot /></div>' },
        SuitabilityRadarPanel: true,
        ElTooltip: { template: '<span><slot /></span>' },
      },
    },
  })
}

describe('SuitabilityConsolePanel 错误出口', () => {
  it('刷新失败 ⇒ 渲染错误条，点击重试把动作交回页面', async () => {
    const wrapper = mountPanel('更新选址分析图层失败，请重试')

    expect(wrapper.find('[role="alert"]').text()).toContain('更新选址分析图层失败，请重试')
    await wrapper.find('.ss-console__retry').trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
  })

  it('无失败 ⇒ 不渲染错误条', () => {
    const wrapper = mountPanel(null)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })
})

describe('SuitabilityConsolePanel 候选行入口', () => {
  it('点候选行同时回传地图定位与单格归因两个动作', async () => {
    const item: ScoredXiaoqu = {
      id: '42',
      name: '格 #42',
      lng: 108.5,
      lat: 21.5,
      score: 0.812,
      breakdown: { inundation: 0.9, terrain: 0.5, land: 0.7, access: 0.6, demand: 0.8 },
    }
    const wrapper = mountPanel(null, [item])

    await wrapper.find('.ss-row').trigger('click')

    expect(wrapper.emitted('locate')?.[0]).toEqual([item])
    expect(wrapper.emitted('select')?.[0]).toEqual([item])
  })
})
