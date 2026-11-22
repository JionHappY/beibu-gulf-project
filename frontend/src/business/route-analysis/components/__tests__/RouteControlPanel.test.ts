import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

// 依赖 mock 提升：组件在 import 期即读取 '@/shared' 等模块，工厂必须在常量初始化前可运行
const mocks = vi.hoisted(() => ({
  showWarning: vi.fn(),
  showError: vi.fn(),
  searchPois: vi.fn(),
  flyTo: vi.fn(),
  updateRouteLayers: vi.fn(),
  clearRouteLayers: vi.fn(),
  isWithinThreeCities: vi.fn(),
  /** v4-S3：面板改为经 taskStore 提交，测试替身返回可控的终态槽位 */
  submitAndWait: vi.fn(),
  setDocked: vi.fn(),
}))

vi.mock('@/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared')>()
  return {
    ...actual,
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), sampled: vi.fn() },
    showWarning: mocks.showWarning,
    showError: mocks.showError,
    // useGCS 提供像素/槽位尺寸（真实实现依赖视口监听，测试里给固定值）
    useGCS: () => ({
      cellPixel: ref(100),
      css: { cell8px: '8px', cell16px: '16px', cell4px: '4px' },
    }),
  }
})

// GCSPanel 只是布局壳（定位/尺寸由真实实现负责），用插槽透传壳替身。
// 🔴 2026-09-19：TaskPlaceholder 替身已移除 —— 占位条组件随语义修正删除
//（面板不再因 docked 而隐藏，见 TaskPanelSlot / RouteControlPanel 注释）。
vi.mock('@/core', () => ({
  GCSPanel: { name: 'GCSPanel', template: '<div class="gcs-panel"><slot /></div>' },
  // GCSButton 是纯展示壳：保留 attrs（class/disabled/data-testid）与 click 语义，
  // 让「清除全部」仍按真实 DOM 断言，不必在测试里复刻尺寸计算。
  GCSButton: {
    name: 'GCSButton',
    props: { label: { type: String, default: '' }, disabled: Boolean },
    emits: ['click'],
    template:
      '<button v-bind="$attrs" :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
  },
  SecondaryConsoleEntry: {
    name: 'SecondaryConsoleEntry',
    template: '<button class="secondary-entry-stub">图层控制</button>',
  },
  // 飞行单入口：面板必须经它定位（不得裸用渲染器 flyTo）
  useMapControls: () => ({ flyTo: mocks.flyTo }),
}))

vi.mock('@/stores', () => ({
  useMapStore: () => ({ currentRenderer: null }),
  // v4-S3：面板的请求归属统一走 taskStore（按 route 分槽 + 后台保活）
  useTaskStore: () => ({
    submitAndWait: mocks.submitAndWait,
    setDocked: mocks.setDocked,
    getSlot: () => null,
  }),
}))

vi.mock('../../composables/useRouteApi', () => ({
  useRouteApi: () => ({
    // 面板只消费 searchPois（寻路请求经 taskStore 转交后端异步任务域）
    searchPois: mocks.searchPois,
  }),
}))

vi.mock('../../composables/useRouteLayer', () => ({
  useRouteLayer: () => ({
    updateRouteLayers: mocks.updateRouteLayers,
    clearRouteLayers: mocks.clearRouteLayers,
  }),
  ROUTE_SLOT_KEYS: ['from', 'to'],
}))

vi.mock('../../composables/useCityBoundary', () => ({
  isWithinThreeCities: mocks.isWithinThreeCities,
}))

import RouteControlPanel from '../RouteControlPanel.vue'

/** 最近一次挂载的实例（afterEach 统一卸载） */
let lastWrapper: ReturnType<typeof mount> | undefined

const PORT_POI = {
  id: 'port-1',
  name: '北海港',
  type: 'port',
  source: 'port',
  city: '',
  district: null,
  lng: 109.1,
  lat: 21.5,
}

/** 挂载面板（图层操作经 props 由**页面**注入 —— 面板不自建 owner 册，见 N-08）；
 *  登记实例供 afterEach 卸载——面板在 onMounted 注册了 document 级监听，不卸载会跨用例累积 */
function mountPanel() {
  lastWrapper = mount(RouteControlPanel, {
    props: {
      updateRouteLayers: mocks.updateRouteLayers,
      clearRouteLayers: mocks.clearRouteLayers,
    },
  })
  return lastWrapper
}

/** 组件暴露的地图点击入口（页面经渲染器 click 转交） */
function mapPick(wrapper: ReturnType<typeof mountPanel>, lng: number, lat: number) {
  const vm = wrapper.vm as unknown as {
    handleMapPick: (lng: number, lat: number) => Promise<void>
  }
  return vm.handleMapPick(lng, lat)
}

function slotLabels(wrapper: ReturnType<typeof mountPanel>): string[] {
  return wrapper.findAll('.slot-btn').map((b) => b.text().replace(/\s+/g, ' ').trim())
}

describe('RouteControlPanel — 抓取/注入交互（2026-09-12 线上反馈回归）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.searchPois.mockResolvedValue([PORT_POI])
    mocks.isWithinThreeCities.mockResolvedValue(true)
  })

  afterEach(() => {
    lastWrapper?.unmount()
    lastWrapper = undefined
  })

  it('无激活槽时选搜索结果 → 进入抓取态（搜索框变暂存点），点槽位才注入', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.find('input.poi-search').trigger('focus')
    await flushPromises()
    expect(wrapper.find('.poi-drop').exists()).toBe(true)

    await wrapper.find('.poi-item').trigger('mousedown')
    await flushPromises()

    // 抓取同时经统一飞行入口定位（useMapControls().flyTo）
    expect(mocks.flyTo).toHaveBeenCalledTimes(1)
    expect(mocks.flyTo.mock.calls[0][0]).toMatchObject({
      lng: expect.any(Number),
      lat: expect.any(Number),
    })

    // 抓取态：搜索框被暂存条取代，来源标签来自服务端 source 字段，槽位**未**被自动填充
    expect(wrapper.find('.pending-chip').exists()).toBe(true)
    expect(wrapper.find('.pending-text').text()).toContain('北海港')
    expect(wrapper.find('.pending-src').text()).toBe('港口')
    expect(wrapper.find('input.poi-search').exists()).toBe(false)
    expect(slotLabels(wrapper)).toEqual(['+ 起点', '+ 终点'])

    // 点「起点」→ 注入并清空暂存
    await wrapper.findAll('.slot-btn')[0].trigger('click')
    await flushPromises()
    expect(slotLabels(wrapper)[0]).toContain('北海港')
    expect(wrapper.find('.pending-chip').exists()).toBe(false)
    expect(mocks.updateRouteLayers).not.toHaveBeenCalled() // 注入不等于查询
  })

  it('底部动作行：无内容时清除禁用；抓起暂存点后可清除并回传 cleared', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    const clear = wrapper.find('.action-row .clear-btn')
    expect(wrapper.find('.action-row .secondary-entry-stub').exists()).toBe(true)
    expect(clear.attributes('disabled')).toBeDefined()

    await mapPick(wrapper, 108.62, 21.72)
    await flushPromises()
    expect(clear.attributes('disabled')).toBeUndefined()

    await clear.trigger('click')
    expect(mocks.clearRouteLayers).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('cleared')).toHaveLength(1)
    expect(wrapper.find('.pending-chip').exists()).toBe(false)
    expect(clear.attributes('disabled')).toBeDefined()
  })

  it('已激活槽时选搜索结果 → 直接落入该槽（保留快路径，且不再自动流转）', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.findAll('.slot-btn')[1].trigger('click') // 激活「终点」
    await flushPromises()
    await wrapper.find('.poi-item').trigger('mousedown')
    await flushPromises()

    expect(slotLabels(wrapper)[1]).toContain('北海港')
    expect(wrapper.find('.pending-chip').exists()).toBe(false)
    // 注入即结束，起点保持空（不再自动流转选中另一槽）
    expect(slotLabels(wrapper)[0]).toBe('+ 起点')
  })

  it('下拉打开时点地图 → 不再被静默丢弃：收起下拉并抓取暂存', async () => {
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.find('input.poi-search').trigger('focus')
    await flushPromises()
    expect(wrapper.find('.poi-drop').exists()).toBe(true)

    await mapPick(wrapper, 108.62, 21.72)
    await flushPromises()

    // 原实现此处 return：下拉不关、点丢失、查询按钮永远不可用
    expect(wrapper.find('.poi-drop').exists()).toBe(false)
    expect(wrapper.find('.pending-chip').exists()).toBe(true)
    expect(wrapper.find('.pending-text').text()).toContain('108.6200')

    await wrapper.findAll('.slot-btn')[1].trigger('click')
    await flushPromises()
    expect(slotLabels(wrapper)[1]).toContain('108.6200')
  })

  it('范围内校验失败（三市之外）→ 提示且不抓取', async () => {
    mocks.isWithinThreeCities.mockResolvedValue(false)
    const wrapper = mountPanel()
    await flushPromises()

    await mapPick(wrapper, 120, 30)
    await flushPromises()

    expect(mocks.showWarning).toHaveBeenCalled()
    expect(wrapper.find('.pending-chip').exists()).toBe(false)
  })

  it('外部点击（面板之外）→ 收起下拉，不再只能靠"选中某项"关闭', async () => {
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.find('input.poi-search').trigger('focus')
    await flushPromises()
    expect(wrapper.find('.poi-drop').exists()).toBe(true)

    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await flushPromises()

    expect(wrapper.find('.poi-drop').exists()).toBe(false)
  })

  it('起终点齐备前「开始查询」禁用；齐备后点击经 taskStore.submitAndWait 提交并回传摘要', async () => {
    // v4-S3：面板不再直接调 queryPath —— 请求交给后端异步任务域，返回终态槽位
    mocks.submitAndWait.mockResolvedValue({
      taskId: 't-1',
      slot: {
        status: 'done',
        result: {
          found: true,
          mode: 'distance',
          distanceM: 3100,
          durationMin: 5.1,
          snapDistanceM: { from: 3, to: 20 },
          edgeCount: 4,
          coordinates: [
            [109.1, 21.5],
            [109.12, 21.52],
          ],
        },
      },
    })
    const wrapper = mountPanel()
    await flushPromises()

    const queryBtn = wrapper.findAll('.analyze-btn')[0]
    expect(queryBtn.attributes('disabled')).toBeDefined()

    // 终点：激活槽 → 选搜索结果（快路径直接落入该槽）
    await wrapper.findAll('.slot-btn')[1].trigger('click')
    await flushPromises()
    await wrapper.find('.poi-item').trigger('mousedown')
    await flushPromises()

    // 起点：激活槽 → 再选一次（下拉此时已关，本次点击必须重新展开而非"取消激活"）
    await wrapper.findAll('.slot-btn')[0].trigger('click')
    await flushPromises()
    await wrapper.find('.poi-item').trigger('mousedown')
    await flushPromises()

    expect(slotLabels(wrapper)[0]).toContain('北海港')
    const shortestBtn = wrapper.findAll('.analyze-btn')[0]
    expect(shortestBtn.attributes('disabled')).toBeUndefined()
    await shortestBtn.trigger('click')
    await flushPromises()

    expect(mocks.submitAndWait).toHaveBeenCalledTimes(1)
    // 提交契约：域必须为 route-path，且带上该段起终点
    expect(mocks.submitAndWait.mock.calls[0]?.[0]).toMatchObject({
      domain: 'route-path',
      route: '/route-analysis',
    })
    expect(mocks.updateRouteLayers).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('query-result')?.[0]?.[0]).toMatchObject({
      pointCount: 2,
      // 时间可达设施的圆心只能由面板给出：页面只有名字、没有坐标
      origin: { lng: 109.1, lat: 21.5, name: '北海港' },
    })
  })

  it('口径切换：默认最短；点「最快」后以 mode=time 立即重跑（v2 补的前端口径开关）', async () => {
    mocks.submitAndWait.mockResolvedValue({
      taskId: 't-1',
      slot: {
        status: 'done',
        result: {
          found: true,
          mode: 'distance',
          distanceM: 3100,
          durationMin: 5.1,
          snapDistanceM: { from: 3, to: 20 },
          edgeCount: 4,
          coordinates: [
            [109.1, 21.5],
            [109.12, 21.52],
          ],
        },
      },
    })
    const wrapper = mountPanel()
    await flushPromises()

    // 起终点各一次「地图抓取 → 点槽注入」
    await mapPick(wrapper, 109.1, 21.5)
    await wrapper.findAll('.slot-btn')[0].trigger('click')
    await flushPromises()
    await mapPick(wrapper, 109.2, 21.6)
    await wrapper.findAll('.slot-btn')[1].trigger('click')
    await flushPromises()

    await wrapper.findAll('.analyze-btn')[0].trigger('click')
    await flushPromises()
    expect(mocks.submitAndWait).toHaveBeenCalledTimes(1)
    expect(
      (mocks.submitAndWait.mock.calls[0]?.[0] as { params: { mode?: string } })?.params.mode
    ).toBe('distance')

    // 点「+ 最快分析」→ 立即按最快口径重跑（口径钮即分析开关，一步到位）
    await wrapper.findAll('.analyze-btn')[1].trigger('click')
    await flushPromises()
    expect(mocks.submitAndWait).toHaveBeenCalledTimes(2)
    expect(
      (mocks.submitAndWait.mock.calls[1]?.[0] as { params: { mode?: string } })?.params.mode
    ).toBe('time')
    expect(wrapper.find('.analyze-btn.on').text()).toContain('最快')
  })

  it('计算中口径钮禁用 ⇒ 不存在切换竞态，旧口径结果正常上图', async () => {
    let resolveSubmit!: (value: unknown) => void
    mocks.submitAndWait.mockImplementationOnce(
      () => new Promise((resolve) => (resolveSubmit = resolve))
    )
    const wrapper = mountPanel()
    await flushPromises()

    await mapPick(wrapper, 109.1, 21.5)
    await wrapper.findAll('.slot-btn')[0].trigger('click')
    await flushPromises()
    await mapPick(wrapper, 109.2, 21.6)
    await wrapper.findAll('.slot-btn')[1].trigger('click')
    await flushPromises()

    await wrapper.findAll('.analyze-btn')[0].trigger('click')
    await flushPromises()
    // 计算中两枚口径钮均禁用（新交互：切换口径在计算中不可达 ⇒ 旧口径结果不可能被新口径覆盖）
    for (const btn of wrapper.findAll('.analyze-btn')) {
      expect(btn.attributes('disabled')).toBeDefined()
    }
    await wrapper.findAll('.analyze-btn')[1].trigger('click')
    await flushPromises()
    expect(mocks.submitAndWait).toHaveBeenCalledTimes(1)

    resolveSubmit({
      taskId: 't-stale',
      slot: {
        status: 'done',
        result: {
          found: true,
          mode: 'distance',
          distanceM: 3100,
          durationMin: 5.1,
          snapDistanceM: { from: 3, to: 20 },
          edgeCount: 4,
          coordinates: [
            [109.1, 21.5],
            [109.12, 21.52],
          ],
        },
      },
    })
    await flushPromises()

    // 新交互：计算中口径钮禁用 ⇒ 不存在「切换口径竞态」——旧口径（最短）结果正常上图
    expect(mocks.updateRouteLayers).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('query-result')?.[0]?.[0]).toMatchObject({ pointCount: 2 })
  })

  it('🔴 v4：任务失败（slot.status=failed）⇒ 走 showError 且不上图', async () => {
    mocks.submitAndWait.mockResolvedValue({
      taskId: 't-1',
      slot: { status: 'failed', error: { message: '路径查询超时' } },
    })
    const wrapper = mountPanel()
    await flushPromises()

    await mapPick(wrapper, 109.1, 21.5)
    await wrapper.findAll('.slot-btn')[0].trigger('click')
    await flushPromises()
    await mapPick(wrapper, 109.2, 21.6)
    await wrapper.findAll('.slot-btn')[1].trigger('click')
    await flushPromises()

    await wrapper.findAll('.analyze-btn')[0].trigger('click')
    await flushPromises()

    expect(mocks.showError).toHaveBeenCalled()
    expect(mocks.updateRouteLayers).toHaveBeenCalledTimes(1) // 空段也刷新槽点
    expect(wrapper.emitted('query-result')).toBeUndefined()
    // 图层已清空 ⇒ 页面摘要必须同步清掉，并带上可重试原因
    expect(wrapper.emitted('query-cleared')).toHaveLength(1)
    expect(wrapper.emitted('query-cleared')?.[0]?.[0]).toEqual({
      message: '路径查询超时',
      retryable: true,
    })
  })

  it('🔴 成功查询后变为不可达 ⇒ 清掉旧摘要（emit query-cleared）', async () => {
    mocks.submitAndWait.mockResolvedValue({
      taskId: 't-1',
      slot: { status: 'done', result: { found: false, reason: 'unreachable' } },
    })
    const wrapper = mountPanel()
    await flushPromises()

    await mapPick(wrapper, 109.1, 21.5)
    await wrapper.findAll('.slot-btn')[0].trigger('click')
    await flushPromises()
    await mapPick(wrapper, 109.2, 21.6)
    await wrapper.findAll('.slot-btn')[1].trigger('click')
    await flushPromises()

    await wrapper.findAll('.analyze-btn')[0].trigger('click')
    await flushPromises()

    expect(mocks.showWarning).toHaveBeenCalled()
    expect(wrapper.emitted('query-result')).toBeUndefined()
    expect(wrapper.emitted('query-cleared')).toHaveLength(1)
    // 不可达只能换点/换口径解决，不能把「重试同一请求」当成恢复出口
    expect(wrapper.emitted('query-cleared')?.[0]?.[0]).toEqual({
      message: '起点 → 终点：两点间路网不连通',
      retryable: false,
    })
  })

  it('🔴 v4：任务被取消（slot.status=cancelled）⇒ 整链中止，不继续下一段', async () => {
    mocks.submitAndWait.mockResolvedValue({ taskId: 't-1', slot: { status: 'cancelled' } })
    const wrapper = mountPanel()
    await flushPromises()

    await mapPick(wrapper, 109.1, 21.5)
    await wrapper.findAll('.slot-btn')[0].trigger('click')
    await flushPromises()
    await mapPick(wrapper, 109.2, 21.6)
    await wrapper.findAll('.slot-btn')[1].trigger('click')
    await flushPromises()

    await wrapper.findAll('.analyze-btn')[0].trigger('click')
    await flushPromises()

    expect(mocks.submitAndWait).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('query-result')).toBeUndefined()
  })
})
