import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'

import { getSafeStorage, readStoredJSON } from '../safeStorage'

/**
 * W7-11：helper 只保证“JSON 可解析”，不保证形状。
 * 返回类型必须是 unknown | null；若有人把泛型 T 加回来，typecheck 立即红。
 */
const store = new Map<string, string>()

beforeEach(() => {
  store.clear()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('readStoredJSON 契约', () => {
  it('返回 unknown | null，不再承诺调用方指定的 T', () => {
    expectTypeOf(readStoredJSON('any-key')).toEqualTypeOf<unknown | null>()
  })

  it('语法合法但形状任意的 JSON 原样返回，由调用方校验', () => {
    const ls = getSafeStorage()
    expect(ls).not.toBeNull()
    ls?.setItem('shape-key', JSON.stringify({ id: 1, unexpected: true }))
    expect(readStoredJSON('shape-key')).toEqual({ id: 1, unexpected: true })
  })

  it('解析失败返回 null 而不抛', () => {
    const ls = getSafeStorage()
    ls?.setItem('broken-key', '{')
    expect(readStoredJSON('broken-key')).toBeNull()
  })
})
