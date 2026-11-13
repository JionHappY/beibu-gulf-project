<script setup lang="ts">
import { computed } from 'vue'
/** PanelTitle — 通用面板标题：字号随 cell 单位缩放（0.4 cell），全站面板统一使用，只传 title 即可 */
import { useGCS } from '../layout/useGCS'

const { css, cellPixel } = useGCS()
const { cell8px } = css

/**
 * 顶部页面大标题：字号随 cell 缩放（0.4 cell，cell=80 时 32px），并且居中。
 * 2026-11-13 回滚：这个标题是**一级页面标题**，与面板里的区块标题（16px）本就该有层级差，
 * 上一轮把它也压成 16px 左对齐，等于把层级抹平了。
 */
const titleFontSize = computed(() => `${cellPixel.value * 0.4}px`)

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

  /* 顶部页面大标题居中（2026-11-13 回滚；面板内区块标题才左对齐） */
  justify-content: center;
  width: 100%;
  height: 100%;
  padding: v-bind(cell8px) 0;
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
