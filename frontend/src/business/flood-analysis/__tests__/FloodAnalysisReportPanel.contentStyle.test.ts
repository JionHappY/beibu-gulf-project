// @vitest-environment jsdom
/**
 * 报告内容区的尺寸契约：3.8×2.8 cell、top 0.6 cell、left 0.1 cell，
 * 且必须以内联 CSS 变量输出——写成内联 width/height/top/left 时
 * 外层（控制台）只能靠 !important 覆盖，这正是 2026-11-09 清掉的 5 处。
 */
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { useGCS } from '@/shared/layout/useGCS'

import FloodAnalysisReportPanel from '../components/FloodAnalysisReportPanel.vue'

const originalWidth = window.innerWidth

async function setViewportWidth(width: number): Promise<void> {
  Object.defineProperty(window, 'innerWidth', { value: width, writable: true, configurable: true })
  window.dispatchEvent(new Event('resize'))
  await vi.waitFor(
    () => {
      expect(useGCS().cellPixel.value).toBe(80)
    },
    { timeout: 3000 }
  )
}

beforeEach(() => {
  setActivePinia(createPinia())
})

afterAll(() => {
  Object.defineProperty(window, 'innerWidth', {
    value: originalWidth,
    writable: true,
    configurable: true,
  })
  window.dispatchEvent(new Event('resize'))
})

describe('FloodAnalysisReportPanel 内容区尺寸', () => {
  it('1440：四个尺寸以 CSS 变量输出，不写内联 width/height/top/left', async () => {
    await setViewportWidth(1440)
    const wrapper = mount(FloodAnalysisReportPanel)

    const style = wrapper.find('.report-content').attributes('style') ?? ''
    expect(style).toContain('--GCS-report-content-width: 304px')
    expect(style).toContain('--GCS-report-content-height: 224px')
    expect(style).toContain('--GCS-report-content-top: 48px')
    expect(style).toContain('--GCS-report-content-left: 8px')
    // 内联属性权重等同 1000，外层无法用普通选择器覆盖；变量才能被覆盖
    expect(style).not.toMatch(/(^|;)\s*(width|height|top|left):/)
  })
})
