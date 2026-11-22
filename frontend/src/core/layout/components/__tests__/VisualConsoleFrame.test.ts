// @vitest-environment jsdom
/**
 * 4×8 可视化台外框守卫：
 * 1440 档必须渲染 4×8 外框，说明带落在上块底边（3.5 格）到 1 格高；
 * 390 档必须整块不渲染（手机档面板改 static，套框会撑坏堆叠）。
 */
import { mount } from '@vue/test-utils'
import { afterAll, describe, expect, it, vi } from 'vitest'

import { useGCS } from '@/shared/layout/useGCS'

import VisualConsoleFrame from '../VisualConsoleFrame.vue'

const originalWidth = window.innerWidth

async function setViewportWidth(width: number): Promise<void> {
  Object.defineProperty(window, 'innerWidth', { value: width, writable: true, configurable: true })
  window.dispatchEvent(new Event('resize'))
  await vi.waitFor(
    () => {
      expect(useGCS().consoleMode.value).toBe(width < 960)
    },
    { timeout: 3000 }
  )
}

afterAll(() => {
  Object.defineProperty(window, 'innerWidth', {
    value: originalWidth,
    writable: true,
    configurable: true,
  })
  window.dispatchEvent(new Event('resize'))
})

describe('VisualConsoleFrame', () => {
  it('1440：渲染 4×8 外框，说明带高 1 格并显示文案', async () => {
    await setViewportWidth(1440)
    const wrapper = mount(VisualConsoleFrame, { props: { note: '这里是说明' } })

    const frame = wrapper.find('.visual-console-frame')
    expect(frame.exists()).toBe(true)
    // 两块 4×4 保留 0.2 Cell 间距 ⇒ 外框由 8 格拉到 8.2 格（656px）
    expect(frame.attributes('style')).toContain('--local-panel-height: 656px')

    const note = wrapper.find('.visual-console-note')
    expect(note.exists()).toBe(true)
    expect(note.text()).toBe('这里是说明')
    expect(note.attributes('style')).toContain('top: 280px')
    expect(note.attributes('style')).toContain('height: 80px')
  })

  it('390：整块不渲染，手机档保持原有堆叠', async () => {
    await setViewportWidth(390)
    const wrapper = mount(VisualConsoleFrame, { props: { note: '这里是说明' } })
    expect(wrapper.find('.visual-console-frame').exists()).toBe(false)
    expect(wrapper.text()).toBe('')
  })
})
