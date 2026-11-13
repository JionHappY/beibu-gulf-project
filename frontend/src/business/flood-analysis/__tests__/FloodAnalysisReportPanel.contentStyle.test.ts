// @vitest-environment jsdom
/**
 * 报告内容区的布局契约（2026-11-13 重做后）：
 * 原先是「3.8×2.8 cell + top/left」的绝对定位灰条，靠内联 CSS 变量驱动；
 * 现在改成 2 列方块网格（正常流），**不再输出任何内联尺寸变量**——
 * 内联尺寸会逼着外层用 !important 覆盖（2026-11-09 清掉的那 5 处就是这么来的）。
 */
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import FloodAnalysisReportPanel from '../components/FloodAnalysisReportPanel.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('FloodAnalysisReportPanel 内容区', () => {
  it('不再输出内联尺寸变量（网格由 CSS 决定）', () => {
    const wrapper = mount(FloodAnalysisReportPanel)
    const el = wrapper.find('.report-content')
    expect(el.exists()).toBe(true)
    const style = el.attributes('style') ?? ''
    expect(style).not.toContain('--GCS-report-content')
    wrapper.unmount()
  })
})
