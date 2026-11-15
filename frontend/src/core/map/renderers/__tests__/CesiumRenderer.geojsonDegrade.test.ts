// GeoJSON DataSource（行政区划类）交互期降载 + 静止看护恢复回归：
// 1) DataSource 类重图层的 moveStart 隐藏 / end 恢复（既有测试只覆盖 Entity[] 与 Primitive）；
// 2) 修复回归（2026-11-15 实测根因）：requestRender 模式下拖动/滚轮停止后 Cesium 停止渲染，
//    Camera.update() 停跑 ⇒ moveEnd 永不触发 ⇒ 降载恢复链挂起（重图层 show=false 停留，
//    面板权威值 visible=true——行政区划图丢失）。修复：恢复不依赖 moveEnd，moveStart 后
//    启动 window-RAF 静止看护，相机静止超 500ms（与 Cesium cameraEventWaitTime 同语义）
//    即恢复 + 补一帧渲染。移动中不恢复；原生 moveEnd 与 unbind 均幂等停看护。
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('cesium', async () => {
  const { makeCesiumMock } = await import('./cesiumMock')
  return makeCesiumMock()
})

import { setupCameraDebounce } from '../../perf/cameraPerf'
import { CesiumRenderer } from '../CesiumRenderer'

function makeEvent() {
  const handlers = new Set<() => void>()
  return {
    addEventListener: vi.fn((fn: () => void) => handlers.add(fn)),
    removeEventListener: vi.fn((fn: () => void) => handlers.delete(fn)),
    fire: () => handlers.forEach((fn) => fn()),
    handlers,
  }
}

function makeRenderer() {
  const container = { appendChild: vi.fn(), removeChild: vi.fn() } as unknown as HTMLElement
  const renderer = new CesiumRenderer(container)
  const camera = {
    changed: makeEvent(),
    moveStart: makeEvent(),
    moveEnd: makeEvent(),
    // 静止看护采样字段：可变数值 mock（测试里改 position.x 模拟相机移动）
    position: { x: -1892896.274, y: 5627158.285, z: 2347866.455 },
    direction: { x: 0.296217, y: -0.880588, z: -0.369891 },
  }
  const requestRender = vi.fn()
  renderer.viewer = {
    isDestroyed: () => false,
    scene: { requestRender },
    camera,
    entities: { add: vi.fn(), values: [], remove: vi.fn() },
    dataSources: { add: vi.fn(), remove: vi.fn(), contains: vi.fn(() => false) },
  } as never
  return { renderer, camera, requestRender }
}

/** fake timers（含 performance.now + RAF）：advance 推进虚拟时钟与看护帧 */
function useFakeClock(): void {
  vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame'] })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('GeoJSON DataSource（行政区划）交互期降载与静止看护恢复', () => {
  it('moveStart 隐藏 dataSource.show、end（原生 moveEnd）按 visible 权威值恢复', () => {
    const { renderer, camera } = makeRenderer()
    setupCameraDebounce(renderer)

    const dataSource = { show: true, name: 'boundary' }
    renderer.registerLayer('boundary', dataSource, {}, { interactionHeavy: true })

    expect(renderer.isLayerVisible('boundary')).toBe(true)

    camera.moveStart.fire()
    expect(dataSource.show).toBe(false)
    // 隐藏不改面板权威值（恢复判据）
    expect(renderer.isLayerVisible('boundary')).toBe(true)

    camera.moveEnd.fire()
    expect(dataSource.show).toBe(true)
  })

  it('修复回归：相机静止 500ms 后静止看护自动恢复并补帧渲染', () => {
    useFakeClock()
    const { renderer, camera, requestRender } = makeRenderer()
    setupCameraDebounce(renderer)

    const dataSource = { show: true, name: 'boundary' }
    renderer.registerLayer('boundary', dataSource, {}, { interactionHeavy: true })

    // 用户拖动：moveStart 隐藏重图层 + 启动静止看护
    camera.moveStart.fire()
    expect(dataSource.show).toBe(false)

    const rendersBefore = requestRender.mock.calls.length
    // 相机静止 600ms ≥ 500ms ⇒ 看护恢复 + requestRender 让画面上屏
    vi.advanceTimersByTime(600)
    expect(dataSource.show).toBe(true)
    expect(renderer.isLayerVisible('boundary')).toBe(true)
    expect(requestRender.mock.calls.length).toBeGreaterThan(rendersBefore)
  })

  it('移动中不恢复：相机持续变化时看护持续等待，静止后恢复', () => {
    useFakeClock()
    const { renderer, camera } = makeRenderer()
    setupCameraDebounce(renderer)

    const dataSource = { show: true }
    renderer.registerLayer('boundary', dataSource, {}, { interactionHeavy: true })
    camera.moveStart.fire()
    expect(dataSource.show).toBe(false)

    // 相机持续移动（每 200ms 变一次 position）：静止判定不成立，保持隐藏
    const cam = (renderer.viewer as { camera: { position: { x: number; y: number; z: number } } })
      .camera
    for (let i = 0; i < 3; i++) {
      cam.position.x += 1
      vi.advanceTimersByTime(200)
      expect(dataSource.show).toBe(false)
    }

    // 停止移动：静止 500ms 后恢复
    vi.advanceTimersByTime(600)
    expect(dataSource.show).toBe(true)
  })

  it('end（原生 moveEnd）幂等停看护：恢复后后续帧不再改变状态', () => {
    useFakeClock()
    const { renderer, camera } = makeRenderer()
    setupCameraDebounce(renderer)

    const dataSource = { show: true }
    renderer.registerLayer('boundary', dataSource, {}, { interactionHeavy: true })

    camera.moveStart.fire()
    expect(dataSource.show).toBe(false)
    camera.moveEnd.fire() // 原生 moveEnd 先到：恢复 + 停看护
    expect(dataSource.show).toBe(true)
    expect(renderer.isLayerVisible('boundary')).toBe(true)

    // 看护已被 end 停止：推进时间不再触发隐藏/恢复（show 恒 true）
    vi.advanceTimersByTime(1000)
    expect(dataSource.show).toBe(true)
    expect(renderer.isLayerVisible('boundary')).toBe(true)
  })
})
