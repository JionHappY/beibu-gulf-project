// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'

import { useSecondaryConsole } from '@/core'
import { useForecastStore } from '@/stores'

import CanalScenarioPanel from '../CanalScenarioPanel.vue'

beforeEach(() => {
  setActivePinia(createPinia())
  useSecondaryConsole().reset()
})

function items(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('.scenario-item')
}

describe('CanalScenarioPanel 运河情景面板', () => {
  it('cargo 下四档可选：点「中位」写 store.canalScenario（阳性对照）', async () => {
    const store = useForecastStore()
    const wrapper = mount(CanalScenarioPanel)

    const buttons = items(wrapper)
    expect(buttons.map((b) => b.find('.scenario-name').text())).toEqual([
      '基线',
      '设计',
      '中位',
      '诱导',
    ])
    expect(store.canalScenario).toBe('baseline')
    expect(buttons[0].classes()).toContain('sel')

    await buttons[2].trigger('click')
    expect(store.canalScenario).toBe('median')
    await nextTick()
    expect(items(wrapper)[2].classes()).toContain('sel')
    expect(items(wrapper)[0].classes()).not.toContain('sel')
  })

  it('非 cargo 指标：非基线三档 disabled 且点击不改 store', async () => {
    const store = useForecastStore()
    store.setActiveIndicator('container')
    await nextTick()
    const wrapper = mount(CanalScenarioPanel)

    const flags = items(wrapper).map((b) => (b.element as HTMLButtonElement).disabled)
    expect(flags).toEqual([false, true, true, true])

    await items(wrapper)[1].trigger('click')
    await items(wrapper)[2].trigger('click')
    expect(store.canalScenario).toBe('baseline')
  })

  it('返回图层把二级控制台切回 layers', async () => {
    useSecondaryConsole().openConsole('scenario')
    const wrapper = mount(CanalScenarioPanel)

    await wrapper.find('button.back-btn').trigger('click')
    expect(useSecondaryConsole().activePanel.value).toBe('layers')
  })
})
