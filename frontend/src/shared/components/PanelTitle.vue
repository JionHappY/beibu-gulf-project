<script setup lang="ts">
/** PanelTitle — 通用面板标题：字号随 cell 单位缩放（0.4 cell），全站面板统一使用，只传 title 即可 */
import { useGCS } from '../layout/useGCS'

const { css } = useGCS()
const { cell8px } = css

/**
 * 标题字号固定 16px：与图内标题（chartTheme.chartTitleOption 的 16/600）同一档。
 * 原先按 0.4 cell 缩放（cell=80 时 32px），比所有区块标题大一大截，全站两套字号。
 */
const titleFontSize = '16px'

interface Props {
  title?: string
}

withDefaults(defineProps<Props>(), {
  title: '',
})
</script>

<template>
  <div class="panel-title">
    <span class="panel-title-text">{{ title }}</span>
  </div>
</template>

<style scoped>
.panel-title {
  display: flex;
  align-items: center;

  /* 与面板内容同一左基线 */
  justify-content: flex-start;
  width: 100%;
  height: 100%;
  padding: v-bind(cell8px);
}

.panel-title-text {
  font-size: v-bind(titleFontSize);
  font-weight: 600;
  color: var(--GCS-text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
