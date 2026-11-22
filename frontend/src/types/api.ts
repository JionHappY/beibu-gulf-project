// 认证相关
// 单一真相源：HTTP/localStorage 边界都由 schemas.ts 的 zod 校验，类型必须从 schema 派生。
// 手写副本会在 schema 字段变化时独立漂移，再被 `as User` 断言掩盖。
import type { AuthResponseParsed, UserParsed } from './schemas'

export type User = UserParsed

// 2026-10-21 删 `token?`：生产零读，认证已改由 HttpOnly Cookie 承载。
export type AuthResponse = AuthResponseParsed

// 注（2026-10-12 删）：此处原有 `export interface ApiError { error: string }`，
// 全仓零 importer，且与 `@/shared` 的 `ApiError` **class** 撞名（B2：同一实体只能有一处
// 类型定义）。经 `types/index.ts` 星导出后，`import { ApiError } from '@/types'` 会拿到这个
// 空壳接口而非真 class —— 是误用温床。HTTP 错误一律用 shared 的 class。
