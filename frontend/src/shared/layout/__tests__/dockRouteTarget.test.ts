import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { dockRouteAt } from '../dockRouteTarget'

function dockItem(path: string): HTMLElement {
  const el = document.createElement('div')
  el.dataset.dockRoute = path
  return el
}

// jsdom 未实现 elementFromPoint，用可配置属性补一个命中桩
const elementFromPoint = vi.fn()

beforeEach(() => {
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    writable: true,
    value: elementFromPoint,
  })
  elementFromPoint.mockReset()
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('dockRouteAt', () => {
  it('从命中元素向上找到最近的导航目标', () => {
    const item = dockItem('/forecast')
    const child = document.createElement('span')
    item.append(child)
    document.body.append(item)
    elementFromPoint.mockReturnValue(child)

    expect(dockRouteAt(10, 20)).toBe('/forecast')
  })

  it('落点不在导航目标上时返回 null', () => {
    document.body.append(dockItem('/forecast'))
    elementFromPoint.mockReturnValue(document.body)

    expect(dockRouteAt(10, 20)).toBeNull()
  })
})
