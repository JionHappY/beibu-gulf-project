import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { BUSINESS_DIR, listModules, renderManifest, TARGET } from './gen-business-manifest.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ROUTER = resolve(ROOT, 'frontend/src/router/index.ts')

const errors = []

let names
try {
  names = listModules()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
  names = []
}

for (const name of names) {
  const dir = join(BUSINESS_DIR, name)
  const entries = readdirSync(dir)
  const hasPage = entries.some((entry) => entry.endsWith('Page.vue'))
  const hasIndex = entries.includes('index.ts')
  if (!hasPage && !hasIndex) {
    errors.push(`${name}/module.ts 存在，但目录内没有 index.ts 或 *Page.vue`)
  }
}

for (const entry of readdirSync(BUSINESS_DIR, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const dir = join(BUSINESS_DIR, entry.name)
  if (existsSync(join(dir, 'module.ts'))) continue
  const files = readdirSync(dir)
  if (files.some((file) => file.endsWith('Page.vue'))) {
    errors.push(`孤儿页面：${entry.name}/*Page.vue 存在但没有 module.ts`)
  }
}

if (names.length > 0) {
  let expected
  try {
    expected = renderManifest(names)
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error))
  }
  if (expected !== undefined) {
    let current = ''
    try {
      current = readFileSync(TARGET, 'utf8')
    } catch {
      errors.push('manifest.generated.ts 不存在，运行 npm run gen:business')
    }
    if (current && current !== expected) {
      errors.push('manifest.generated.ts 已过期，运行 npm run gen:business')
    }
  }
}

if (!existsSync(ROUTER)) {
  errors.push('frontend/src/router/index.ts 不存在')
} else {
  const router = readFileSync(ROUTER, 'utf8')
  if (!router.includes('...buildBusinessRoutes()')) {
    errors.push('router/index.ts 未使用 ...buildBusinessRoutes()')
  }
  if (/@\/business\//.test(router)) {
    errors.push('router/index.ts 不得直接深引 @/business/<id>，业务路由只能由清单生成')
  }
  const staticPaths = router.match(/\bpath:\s*['"]/g) ?? []
  if (staticPaths.length !== 2) {
    errors.push(
      `router/index.ts 静态路由只允许 Home/Profile 两条，当前 ${staticPaths.length} 条；业务路由必须走 module.ts`
    )
  }
}

if (errors.length > 0) {
  console.error('[business] 模块契约检查失败：')
  for (const error of errors) console.error(`  - ${error}`)
  process.exitCode = 1
} else {
  console.log(`[business] ${names.length} 个模块契约与生成物一致`)
}
