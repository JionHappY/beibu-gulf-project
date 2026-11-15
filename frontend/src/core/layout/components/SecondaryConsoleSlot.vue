<script setup lang="ts">
/**
 * SecondaryConsoleSlot - 全局二级控制台槽位（全站唯一）
 *
 * 桌面档与手机档都由 AppLayout 挂载同一实例契约；默认展开 4×4 图层控制，
 * 与上方 4×4 控制面板间隔 0.2 Cell（top-right，第二块顶 = 首块顶 + 4 + 间距）：
 * 左侧 4×8 同步拉伸到同一底边。offset 由 layout 派生，不写死 5.4。
 * 槽位状态在 useSecondaryConsole（模块级单例）：close 即整体移出，
 * setActivePanel(null) 即把图层控制换下去——入口直接调它，不再复制面板。
 * 内容按 `secondaryConsolePanels.ts` 的清单分两类：core 自持（'layers' 图层控制、
 * 'ocean-dem' / 'land-dem' DEM 参考）直接渲染；owner='business' 的经 #business 插槽
 * 交给页面注入（core 不得 import business）。三类共用同一个 4×4 槽位，不新增第二个挂点。
 */
import { computed, nextTick, ref, watch } from 'vue'

import LayerControlPanel from '@/core/map/components/LayerControlPanel.vue'
import { useStackedSecondOffset } from '@/shared'
import type { LayerPanelProps } from '../../../types'

import { useSecondaryConsole } from '../useSecondaryConsole'
import { SECONDARY_CONSOLE_PANELS } from '../secondaryConsolePanels'

import GCSPanel from './GCSPanel.vue'
import LandDemPanel from './LandDemPanel.vue'
import OceanDemPanel from './OceanDemPanel.vue'

// 透传面板入参：契约只有一份（types/core/layerManager）——面板改 prop 名时这里跟着红
defineProps<LayerPanelProps>()

const { open, activePanel } = useSecondaryConsole()
const secondTop = useStackedSecondOffset()

// 只有「展开 + 有内容」才渲染 4×4 面板：
// open=false 是整体移出，activePanel=null 是被换下去的中间态，两者都不留占位壳。
const showPanel = computed(() => open.value && activePanel.value !== null)
const showLayers = computed(() => activePanel.value === 'layers')
/**
 * 业务面板：组件归业务页，core 不能 import business（cruise 规约），
 * 所以这里只报出「该由页面注入哪个面板」，内容经 #business 插槽由页面填。
 */
const businessPanel = computed(() => {
  const active = activePanel.value
  return active && SECONDARY_CONSOLE_PANELS[active].owner === 'business' ? active : null
})

const panelRef = ref<{ $el?: unknown } | null>(null)

// 槽位在 900/390 档位于 console-body 底部：点开报告页的“DEM 参考”后如果面板落在
// 视口外，用户会以为按钮没反应。切换内容/展开后只做最小滚动，已可见时不动。
watch(
  [open, activePanel],
  async () => {
    await nextTick()
    const el = panelRef.value?.$el
    if (!(el instanceof HTMLElement)) return
    const rect = el.getBoundingClientRect()
    if (rect.top < 0 || rect.bottom > window.innerHeight) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  },
  { flush: 'post' }
)
</script>

<template>
  <GCSPanel
    v-if="showPanel"
    ref="panelRef"
    :w="4"
    :h="4"
    anchor="top-right"
    :offset-x="0"
    :offset-y="secondTop"
    class="secondary-console"
  >
    <LayerControlPanel
      v-if="showLayers"
      :layer-order="layerOrder"
      :layer-groups="layerGroups"
      :exclude-keys="excludeKeys"
    />
    <OceanDemPanel v-else-if="activePanel === 'ocean-dem'" />
    <LandDemPanel v-else-if="activePanel === 'land-dem'" />
    <!-- 业务面板由页面注入；页面按 panel 参数决定渲染哪个组件 -->
    <slot v-else-if="businessPanel" name="business" :panel="businessPanel" />
  </GCSPanel>
</template>
