/**
 * 通用 UI 交互共享常量。
 * 2026-10-13 修失实注释：原文称「确认延迟为**预测与选址**控制面板共用」，
 * 实测仅 `business/forecast/components/ForecastControlPanel.vue` **一个**消费者
 * （选址控制面板已不再消费）⇒ 原「共用」陈述不成立。
 * 不内联回组件：把 `3000` 直接写回去是魔法数回潮，具名常量本身仍有价值。
 */

/** 操作确认按钮自动确认延迟（毫秒） */
export const CONFIRM_DELAY = 3000

/**
 * 拖拽/点击判定位移阈值（px）：位移 ≥ 该值按拖拽处理，< 该值松手按点击。
 * 消费点 = ConsoleRail（中转带抢指针捕获）与 TaskResultChip（芯片拖出判定），语义相同故单源。
 * 与 usePanelDrag.ts 的面板拖拽阈值（4px，模块内部）是两个语义，不同值是设计，勿并合。
 */
export const PANEL_DRAG_THRESHOLD_PX = 8
