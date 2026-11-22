/**
 * 二级控制台面板清单 —— 唯一的 id/标题/图标/归属来源。
 *
 * 为什么要有这一份：面板 id 原先散在 `useSecondaryConsole` 的联合类型、
 * `SecondaryConsoleSlot` 的 v-if 链、各路入口的文案里；加一个面板要改三处，
 * 漏一处的表现是「入口点得开、槽位渲染空白」（这个失效在 2026-11-11 加分流面板时
 * 真的踩到过：type 扩了、slot 没扩，面板打开是一片空）。
 * 现在 id 与中文名只在这里写一次，类型由它派生，改一处三处同步。
 *
 * owner 的判据是**组件归属目录**，不是数据来源：
 *   · core —— 组件在 `core/layout/components`，槽位直接渲染；
 *   · business —— 组件归业务页，core 不能 import business（cruise 规约），
 *     槽位经 `#business` 插槽把内容交给页面注入，页面用 `panel` 参数决定渲染哪个。
 */
export const SECONDARY_CONSOLE_PANELS = {
  layers: { title: '图层控制', icon: '🗺', owner: 'core' },
  'ocean-dem': { title: '海洋 DEM 参考', icon: '🌊', owner: 'core' },
  'land-dem': { title: '陆地 DEM 参考', icon: '⛰', owner: 'core' },
  diversion: { title: '分流分析', icon: '🔀', owner: 'business' },
  'site-attribution': { title: '单格归因', icon: '🧭', owner: 'business' },
  reachable: { title: '时间可达设施', icon: '⏱', owner: 'business' },
} as const

/** 槽位当前承载的二级面板；新增面板只改上面的清单，联合类型自动跟着变 */
export type SecondaryConsolePanel = keyof typeof SECONDARY_CONSOLE_PANELS
