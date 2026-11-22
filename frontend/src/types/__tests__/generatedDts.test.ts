import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * 生成物形状校验：auto-imports.d.ts / components.d.ts 由 unplugin 生成并被
 * tsconfig.app.json 纳入 program。若生成器重新写入 // @ts-nocheck，typecheck
 * 会对整份声明失明，因此这里用显式断言把它挡在门内。
 */
const FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const GENERATED = ['auto-imports.d.ts', 'components.d.ts'] as const

describe('生成的全局声明物', () => {
  for (const file of GENERATED) {
    it(`${file} 不携带 @ts-nocheck`, () => {
      const text = readFileSync(resolve(FRONTEND, file), 'utf8')
      expect(text).not.toContain('@ts-nocheck')
      expect(text).toContain('export {}')
    })
  }

  it('auto-imports.d.ts 保留全局声明主体', () => {
    expect(readFileSync(resolve(FRONTEND, 'auto-imports.d.ts'), 'utf8')).toContain('declare global')
  })

  it('components.d.ts 保留组件声明主体', () => {
    expect(readFileSync(resolve(FRONTEND, 'components.d.ts'), 'utf8')).toContain(
      "declare module 'vue'"
    )
  })
})
