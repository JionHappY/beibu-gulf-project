<script setup lang="ts">
/**
 * SecondaryConsoleEntry - 二级控制台入口按钮（全站唯一一份）
 *
 * 默认展开时显示「收起图层」，收起后显示「图层控制」；点击只改
 * useSecondaryConsole 的单例状态，面板本体仍由 AppLayout 的槽位持有。
 * 页面只负责把它放进自己的底部入口位，不各自复制按钮与文案。
 *
 * 视觉走 GCSButton；尺寸按 GCS 2×1 规格（1.8×0.8 = 144×64），
 * 与图层控制面板按钮同宽同高，两钮加 0.2cell 间距正好铺满 4 格内容宽。
 */
import { computed } from 'vue'

import { useSecondaryConsole } from '../useSecondaryConsole'

import GCSButton from './GCSButton.vue'

/**
 * 宽度默认 1.8 cell（两钮铺满 4 格内容宽）；预测页要放三个入口时按 1.1 传入，
 * 由调用方决定排版密度——入口本身只管「开/关」这一件事。
 */
const props = withDefaults(defineProps<{ w?: number }>(), { w: 1.8 })

const { open, toggleConsole } = useSecondaryConsole()
const label = computed(() => (open.value ? '收起图层' : '图层控制'))
</script>

<template>
  <GCSButton
    class="secondary-entry"
    :aria-pressed="open"
    :w="props.w"
    :h="0.8"
    :label="label"
    icon="🗺"
    :active="open"
    @click="toggleConsole"
  />
</template>
