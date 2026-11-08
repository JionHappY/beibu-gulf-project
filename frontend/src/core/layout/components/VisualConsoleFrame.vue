<script setup lang="ts">
/**
 * 左侧 4×8 可视化台外框（2026-11-08）。
 *
 * 只负责"框"和中间那格说明文字，不接管内部面板：上下两块仍是各页自己的
 * GCSPanel，继续走原有的拖拽/定位/数据链路。外框只在桌面档渲染（手机档
 * 面板会变 static，套框会把堆叠布局撑坏）；内部说明带用绝对定位，正好
 * 落在上块底边与下块顶边之间的 1 格空隙。
 */
import { computed } from 'vue'

import { useGCS, useStretchedFourByEightHeight, useTopPanelOffset } from '@/shared'

import GCSPanel from './GCSPanel.vue'

withDefaults(defineProps<{ note?: string }>(), { note: '' })

const { showPanels, cellCss } = useGCS()
// 顶边与页面内 4×4 控制面板同源（标题行 1 格 + SAFE_MARGIN），90 档不再差 2.5px
const topOffsetY = useTopPanelOffset()
// 两块 4×4 保留 0.1 Cell 间距后，4×8 外框同步拉伸到同一底边；不再把间距压成 0
const frameHeight = useStretchedFourByEightHeight()

/** 上块 3.5 格 + 1 格说明带；两者都用 cell 派生，90 档同样对齐 */
const noteTop = computed(() => cellCss(3.5).value)
const noteHeight = computed(() => cellCss(1).value)
</script>

<template>
  <GCSPanel
    v-if="showPanels"
    :w="4"
    :h="frameHeight"
    :offset-y="topOffsetY"
    class="visual-console-frame"
  >
    <div class="visual-console-note" :style="{ top: noteTop, height: noteHeight }">
      <span class="visual-console-note__text">{{ note }}</span>
    </div>
  </GCSPanel>
</template>

<style scoped>
.visual-console-frame {
  background: var(--GCS-bg-panel);
  box-shadow: var(--GCS-shadow-sm);
}

.visual-console-note {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: 8px 12px;
  background: var(--GCS-bg-container);
  border-top: 1px solid var(--GCS-border-default);
  border-bottom: 1px solid var(--GCS-border-default);
}

.visual-console-note__text {
  margin: 0;
  color: var(--GCS-text-secondary);
  font-size: var(--GCS-font-size-xs);
  line-height: 1.5;
  text-align: center;
}
</style>
