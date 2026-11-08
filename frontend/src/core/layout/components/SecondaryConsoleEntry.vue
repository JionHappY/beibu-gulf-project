<script setup lang="ts">
/**
 * SecondaryConsoleEntry - 二级控制台入口按钮（全站唯一一份）
 *
 * 默认展开时显示「收起图层」，收起后显示「图层控制」；点击只改
 * useSecondaryConsole 的单例状态，面板本体仍由 AppLayout 的槽位持有。
 * 页面只负责把它放进自己的底部入口位，不各自复制按钮与文案。
 *
 * 视觉走 GCSButton；尺寸与选址页准则卡一致（1.85×0.8 = 148×64），
 * 两钮加 0.1cell 间距正好铺满 4 格内容宽，不再自绘 40px 胶囊。
 */
import { computed } from 'vue'

import { useSecondaryConsole } from '../useSecondaryConsole'

import GCSButton from './GCSButton.vue'

const { open, toggleConsole } = useSecondaryConsole()
const label = computed(() => (open.value ? '收起图层' : '图层控制'))
</script>

<template>
  <GCSButton
    class="secondary-entry"
    :aria-pressed="open"
    :w="1.85"
    :h="0.8"
    :label="label"
    icon="🗺"
    :active="open"
    @click="toggleConsole"
  />
</template>
