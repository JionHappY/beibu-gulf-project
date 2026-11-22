import { describe, expect, it } from 'vitest'

import { OLRenderer } from '../OLRenderer'

/**
 * hover 只能命中 ports 业务层：旧实现用 !isBaseMap 放行所有业务层，
 * 选址/洪涝大面层在场时每次 pointermove 都会遍历它们。
 * 这里直接观测 forEachFeatureAtPixel 收到的 layerFilter，不构造 DOM/Map。
 */
describe('OLRenderer hover 命中面', () => {
  it('layerFilter 只接受 ports 图层实例', () => {
    const portLayer = {}
    const otherLayer = {}
    const accepted: unknown[] = []
    const fakeMap = {
      forEachFeatureAtPixel: (
        _pixel: unknown,
        _cb: unknown,
        options: { layerFilter: (layer: unknown) => boolean }
      ) => {
        for (const layer of [portLayer, otherLayer]) {
          if (options.layerFilter(layer)) accepted.push(layer)
        }
      },
    }
    const renderer = Object.create(OLRenderer.prototype) as unknown as {
      map: unknown
      _layers: Map<string, unknown>
      _hitTestPort: (evt: unknown) => unknown
    }
    Object.assign(renderer, {
      map: fakeMap,
      _layers: new Map([['ports', { instance: portLayer, visible: true, options: {} }]]),
    })

    renderer._hitTestPort({ pixel: [0, 0], dragging: false })

    expect(accepted).toEqual([portLayer])
  })
})
