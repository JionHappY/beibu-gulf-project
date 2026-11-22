// @vitest-environment jsdom
/**
 * 单格归因面板的展示契约：子分 × 权重 = 贡献、主导/拖累、与第一名的分差。
 * 数据来自页面点选，面板不发请求；这里只钉「同一份数据怎么读」。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import type { ScoredXiaoqu } from '@/types/xiaoqu'

import SiteAttributionPanel from '../SiteAttributionPanel.vue'

const CANDIDATE: ScoredXiaoqu = {
  id: '1',
  name: '格 #1',
  lng: 108.5,
  lat: 21.5,
  score: 0.8,
  breakdown: {
    inundation: 0.9,
    terrain: 0.5,
    land: 0.7,
    access: 0.6,
    demand: 0.8,
  },
}

const WEIGHTS = {
  inundation: 0.43,
  terrain: 0.08,
  land: 0.21,
  access: 0.11,
  demand: 0.17,
}

function mountPanel(candidate: ScoredXiaoqu | null = CANDIDATE) {
  return mount(SiteAttributionPanel, {
    props: {
      candidate,
      name: candidate ? '钦州港东块' : '',
      rank: candidate ? 2 : 0,
      totalCandidates: candidate ? 8 : 0,
      topScore: candidate ? 0.9 : 0,
      weights: WEIGHTS,
    },
  })
}

describe('SiteAttributionPanel 单格归因', () => {
  it('五准则按 子分 × 权重 展示贡献，并标出主导项与拖累项', () => {
    const wrapper = mountPanel()
    const text = wrapper.text()

    for (const label of ['浸没安全', '地形施工', '土地适宜', '交通可达', '产业需求']) {
      expect(text).toContain(label)
    }

    expect(text).toContain('第 2 名 / 共 8 格')
    expect(text).toContain('钦州港东块')
    expect(text).toContain('0.800')
    expect(text).toContain('距第 1 名 0.100 分')

    // inundation 0.9×0.43=0.387 主导；terrain 0.5×0.08=0.040 拖累
    expect(text).toContain('0.900 × 43%')
    expect(text).toContain('0.387')
    expect(text).toContain('0.500 × 8%')
    expect(text).toContain('0.040')
    expect(wrapper.findAll('.site-attr__tag--dominant')).toHaveLength(1)
    expect(wrapper.findAll('.site-attr__tag--drag')).toHaveLength(1)
    expect(text).toContain('主导')
    expect(text).toContain('拖累')
    expect(text).toContain('合计贡献 0.776')
  })

  it('未选格时给出点选提示，不渲染贡献行', () => {
    const wrapper = mountPanel(null)
    expect(wrapper.text()).toContain('在左侧候选格名单点选一格')
    expect(wrapper.findAll('.site-attr__row')).toHaveLength(0)
  })

  it('返回按钮把动作交回页面', async () => {
    const wrapper = mountPanel()
    await wrapper.find('.site-attr__back').trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
  })
})
