import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const BUSINESS_DIR = resolve(ROOT, 'frontend/src/business')
export const TARGET = resolve(BUSINESS_DIR, 'manifest.generated.ts')

/** 目录即发现：只有同时存在 <id>/module.ts 的目录才算业务模块。 */
export function listModules() {
  if (!existsSync(BUSINESS_DIR)) {
    throw new Error(`[business] 目录不存在：${BUSINESS_DIR}`)
  }
  return readdirSync(BUSINESS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => existsSync(join(BUSINESS_DIR, entry.name, 'module.ts')))
    .map((entry) => entry.name)
    .sort()
}

function identifier(name, used) {
  const base = name.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase())
  const safe = /^[A-Za-z_$]/.test(base) ? base : `m${base}`
  let candidate = safe
  let suffix = 2
  while (used.has(candidate)) {
    candidate = `${safe}${suffix}`
    suffix += 1
  }
  used.add(candidate)
  return candidate
}

/** 只生成 import 清单；字段合法性交给 BusinessModule 类型与契约测试。 */
export function renderManifest(names) {
  if (names.length === 0) {
    throw new Error('[business] 未发现任何 module.ts')
  }
  const used = new Set()
  const modules = names.map((name) => ({ name, ident: identifier(name, used) }))
  const imports = modules.map(({ name, ident }) => ({
    source: `./${name}/module`,
    line: `import ${ident} from './${name}/module'`,
  }))
  imports.push({
    source: './module',
    line: "import type { BusinessModule } from './module'",
  })
  imports.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0))

  const entries = modules.map(({ ident }) => `  ${ident},`).join('\n')

  return `// 本文件由 tools/gen-business-manifest.mjs 生成，勿手改。
// 新增/删除模块请改 frontend/src/business/<id>/module.ts，然后运行 npm run gen:business。
${imports.map((item) => item.line).join('\n')}

export const businessModules: BusinessModule[] = [
${entries}
].sort((a, b) => a.order - b.order)
`
}

export function writeManifest() {
  const names = listModules()
  const next = renderManifest(names)
  let current = null
  try {
    current = readFileSync(TARGET, 'utf8')
  } catch {
    current = null
  }
  const changed = current !== next
  if (changed) writeFileSync(TARGET, next, 'utf8')
  return { names, changed }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const { names, changed } = writeManifest()
  console.log(
    `[business] ${names.length} 个模块；manifest.generated.ts ${changed ? '已更新' : '无变化'}`
  )
}
