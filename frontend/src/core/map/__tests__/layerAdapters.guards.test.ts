import { describe, expect, it, vi } from 'vitest'

import { isWater3DCapable, LAYER_ADAPTERS } from '../layerAdapters'

/**
 * 数据形状守卫必须与谓词声明的类型一致（W7-7）：
 * 旧实现只查数组外壳，features: "bad" 会被放行并在 OpenLayers readFeatures 里
 * 才炸成 Unsupported GeoJSON type。这里钉住入口边界，阳性对照是合法样本仍通过。
 */
const renderer = {
  addGeoJsonLayer: vi.fn(),
  addPointLayer: vi.fn(),
  addPolygonLayer: vi.fn(),
  removeLayer: vi.fn(),
}

describe('图层数据形状守卫', () => {
  it('合法样本通过（阳性对照）', () => {
    expect(() =>
      LAYER_ADAPTERS.geojson.create(
        renderer as never,
        'g-ok',
        {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [108.5, 21.5] },
              properties: {},
            },
          ],
        },
        {}
      )
    ).not.toThrow()
    expect(() =>
      LAYER_ADAPTERS.points.create(renderer as never, 'p-ok', [{ lng: 108.5, lat: 21.5 }], {})
    ).not.toThrow()
    expect(() =>
      LAYER_ADAPTERS.polygon.create(
        renderer as never,
        'poly-ok',
        [
          {
            coordinates: [
              [108.5, 21.5],
              [108.6, 21.6],
            ],
          },
        ],
        {}
      )
    ).not.toThrow()
  })

  it('坐标越界或非有限数在入口被拒（阳性对照：区域内样本已通过）', () => {
    expect(() =>
      LAYER_ADAPTERS.points.create(renderer as never, 'p-out', [{ lng: 1, lat: 2 }], {})
    ).toThrow('越出北部湾范围')
    expect(() =>
      LAYER_ADAPTERS.points.create(renderer as never, 'p-nan', [{ lng: Number.NaN, lat: 21.5 }], {})
    ).toThrow('越出北部湾范围')
  })

  it('CRS 声明必须可验证：非 4326 声明在入口被拒，4326 或无声明放行', () => {
    expect(() =>
      LAYER_ADAPTERS.geojson.create(
        renderer as never,
        'g-crs',
        {
          type: 'FeatureCollection',
          crs: { type: 'name', properties: { name: 'EPSG:3857' } },
          features: [],
        },
        {}
      )
    ).toThrow('非 4326')
    expect(() =>
      LAYER_ADAPTERS.points.create(
        renderer as never,
        'p-crs',
        [{ lng: 108.5, lat: 21.5, crs: 'EPSG:3857' }],
        {}
      )
    ).toThrow('非 4326')
    expect(() =>
      LAYER_ADAPTERS.polygon.create(
        renderer as never,
        'poly-crs',
        [
          {
            coordinates: [
              [108.5, 21.5],
              [108.6, 21.6],
            ],
            crs: 'EPSG:3857',
          },
        ],
        {}
      )
    ).toThrow('非 4326')
    expect(() =>
      LAYER_ADAPTERS.geojson.create(
        renderer as never,
        'g-crs-ok',
        {
          type: 'FeatureCollection',
          crs: { type: 'name', properties: { name: 'EPSG:4326' } },
          features: [],
        },
        {}
      )
    ).not.toThrow()
  })

  it('geojson：features 不是数组或含非对象元素时在入口抛错', () => {
    expect(() =>
      LAYER_ADAPTERS.geojson.create(
        renderer as never,
        'g-bad',
        { type: 'FeatureCollection', features: 'bad' },
        {}
      )
    ).toThrow('features 必须是对象数组')
    expect(() =>
      LAYER_ADAPTERS.geojson.create(
        renderer as never,
        'g-bad-2',
        { type: 'FeatureCollection', features: [null] },
        {}
      )
    ).toThrow('features 必须是对象数组')
  })

  it('points：非对象元素在入口抛错', () => {
    expect(() => LAYER_ADAPTERS.points.create(renderer as never, 'p-bad', [null], {})).toThrow(
      'PointFeature[]'
    )
    expect(() => LAYER_ADAPTERS.points.create(renderer as never, 'p-bad-2', ['x'], {})).toThrow(
      'PointFeature[]'
    )
  })

  it('waterSurface：create resolve(false)/reject 与 update false 都上报 onError', async () => {
    const onError = vi.fn()
    const water = {
      addWaterSurface: vi.fn().mockResolvedValue(false),
      updateWaterLevel: vi.fn().mockReturnValue(false),
      removeWaterSurface: vi.fn(),
      removeAllWaterSurfaces: vi.fn(),
      setWaterSurfaceVisibility: vi.fn(),
    }
    const options = { onError }

    LAYER_ADAPTERS.waterSurface.create(
      water as never,
      'water-false',
      {
        coordinates: [
          [108.5, 21.5],
          [108.6, 21.6],
        ],
        height: 3,
      },
      options
    )
    await vi.waitFor(() =>
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('创建失败') })
      )
    )

    onError.mockClear()
    water.addWaterSurface.mockRejectedValueOnce(new Error('terrain sample failed'))
    LAYER_ADAPTERS.waterSurface.create(
      water as never,
      'water-reject',
      {
        coordinates: [
          [108.5, 21.5],
          [108.6, 21.6],
        ],
        height: 3,
      },
      options
    )
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(expect.any(Error)))

    onError.mockClear()
    LAYER_ADAPTERS.waterSurface.update(
      water as never,
      'water-update',
      {
        coordinates: [
          [108.5, 21.5],
          [108.6, 21.6],
        ],
        height: 4,
      },
      options
    )
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('更新失败') })
    )
  })

  it('水面能力谓词逐成员探测：只实现 add 不通过', () => {
    expect(isWater3DCapable({ addWaterSurface: vi.fn() } as never)).toBe(false)
    expect(
      isWater3DCapable({
        addWaterSurface: vi.fn(),
        updateWaterLevel: vi.fn(),
        removeWaterSurface: vi.fn(),
        removeAllWaterSurfaces: vi.fn(),
        setWaterSurfaceVisibility: vi.fn(),
      } as never)
    ).toBe(true)
  })

  it('polygon：非对象元素在入口抛错', () => {
    expect(() => LAYER_ADAPTERS.polygon.create(renderer as never, 'poly-bad', [null], {})).toThrow(
      'PolygonFeature[]'
    )
    expect(() => LAYER_ADAPTERS.polygon.create(renderer as never, 'poly-bad-2', [[]], {})).toThrow(
      'PolygonFeature[]'
    )
  })
})
