import type { PlanParsed } from './schemas'

// 重新导出类型，方便其他模块引用
export type { SavedXiaoqu } from './xiaoqu'

// 方案：字段以 planSchema 为唯一契约。savedXiaoqu 保持 schema 的 unknown[]——
// 后端 payload 是 JSONB 透传（plans.repository.ts:123-133），读侧没有形状保证；
// 声明成 SavedXiaoqu[] 只是把断言藏进类型，消费点必须先做结构守卫（PlansPanel.isFloodItem）。
export type Plan = PlanParsed
