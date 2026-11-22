import { describe, expectTypeOf, it } from 'vitest'

import type { AuthResponse, User } from '@/types/api'
import type { AuthResponseParsed, UserParsed } from '@/types/schemas'

/**
 * W7-10：认证类型必须是 schema 的单向派生，不是并排手抄。
 * 若把 userSchema.createdAt 改成必填而不改 User，expectTypeOf 在 typecheck 即红。
 */
describe('认证类型由 schema 派生', () => {
  it('User 与 UserParsed 双向等价', () => {
    expectTypeOf<User>().toEqualTypeOf<UserParsed>()
  })

  it('AuthResponse 与 AuthResponseParsed 双向等价', () => {
    expectTypeOf<AuthResponse>().toEqualTypeOf<AuthResponseParsed>()
  })
})
