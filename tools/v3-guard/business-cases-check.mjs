#!/usr/bin/env node
/**
 * business-cases-check.mjs — 业务口径 ↔ 用例 双向对账守卫
 *
 * ## 治什么
 *
 * 2026-11-08 的实测结论：仓库「骨架齐全，业务侧稀薄」——业务规约成文在 K3 与专项8，
 * 但全仓只有 6 个测试文件引用它们；契约级不变量只有 4 例；业务变异用例 4 条且一条
 * 都不在门禁里跑。于是形成一个闭环：**测试照着实现写，实现改坏时测试跟着改绿**，
 * 「全绿」只证明「没改坏现状」，不证明「现状是对的」。
 *
 * 破局的做法不是「写更多测试」，是给测试一个**实现之外的第二作者**：业务口径目录
 * （`tools/test/business-cases.json`，2026-11-08 用户批准为权威源）。本守卫强制三者对齐：
 *
 *   口径（人写的应然） → 用例（能红） → 变异（证明用例真能红）
 *
 * ## 判据（六条，任一不满足即红）
 *
 *   1. 结构：`id` 形如 `BC-XX-01`、唯一，`module`/`规则`/`出处`/`失效条件` 均非空；
 *   2. 用例锚点在：每条 `用例` 写作 `相对路径::用例标题`，文件存在，且该标题真的出现在
 *      该文件的 `it(` / `test(` 行里（标题必须是**逐字**的，便于 grep 定位）；
 *   3. 锚点不复用：同一 `(文件,标题)` 不得挂两条口径（否则改坏一处无法归因）；
 *   4. 出处可解析：`出处` 为 `路径` 或 `路径#片段`，路径存在；带片段时正文须含该片段的逐字原文；
 *   5. 变异可回查：`变异` 里每个编号必须真的存在于 `tools/mutation-probe/cases.mjs`
 *      （否则口径自称「有变异兜底」却没有对应装置）；
 *   6. **反向全覆盖**：测试里出现 `[BC-*]` 标记的用例，必须在目录中登记。
 *      这条治「标记乱贴」——贴了标签就证明它服务某条业务口径，不能贴了就忘。
 *
 * ## 输入集合为空 = 判红（W58）
 *
 * 测试扫描面被挪位/清空时，「0 条违例」是空分母下的谎报，直接按失败处理。
 *
 * ## 失效条件
 *
 *   - 口径目录迁位（须同步改 `REGISTRY_REL`）；
 *   - 用例标题被改写却没同步目录 ⇒ 判据 2 立刻红（这正是期望行为）；
 *   - 新增业务模块 ⇒ 先扩目录再写用例；目录不登记就等于不存在。
 *
 * 用法：node tools/v3-guard/business-cases-check.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { emptyInputProblem } from './lib/input-set.mjs'
import { walkFiles } from './lib/walk.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** 权威源位置（唯一出处；测试按同一条路径读，不在别处手抄） */
export const REGISTRY_REL = 'tools/test/business-cases.json'
/** 变异装置清单：口径里引用的变异编号必须真存在 */
export const MUTATION_CASES_REL = 'tools/mutation-probe/cases.mjs'

/** id 形状：BC-<模块两字母>-<两位序号> */
const ID_RE = /^BC-[A-Z]{2}-\d{2}$/
/** 用例行：`it(` / `test(` / `it.skip(` 等前缀都算 */
const CASE_LINE = /(?:^|\s)(?:it|test)(?:\.\w+)?\s*\(\s*(['"`])([\s\S]*?)\1/
/** 标记：标题里含 [BC-XXX-00] */
const TAG_RE = /\[(BC-[A-Z]{2}-\d{2})\]/

/**
 * 抽出一行测试的标题（不是测试行返回 null）。
 * @param {string} line
 * @returns {string|null}
 */
export function caseTitleOf(line) {
  const m = line.match(CASE_LINE)
  return m ? m[2] : null
}

/**
 * 纯函数：对账入口。测试直接注入 ctx，不读磁盘。
 *
 * @param {Array<object>} cases 目录条目
 * @param {{testSources: Map<string,string>, readDoc: (rel: string) => string|null, variantIds: Set<string>}} ctx
 * @returns {{problems: string[], stats: {cases: number, anchors: number, tagged: number}}}
 */
export function auditBusinessCases(cases, ctx) {
  const problems = []
  const seenIds = new Set()
  const seenAnchors = new Map()
  const registered = new Set()
  let anchors = 0

  for (const c of cases) {
    const id = String(c.id ?? '')
    const where = `[${id || '?'}]`

    if (!ID_RE.test(id)) problems.push(`${where} id 不合形状 BC-XX-01`)
    else if (seenIds.has(id)) problems.push(`${where} id 重复`)
    seenIds.add(id)

    for (const field of ['module', '规则', '出处', '失效条件']) {
      if (!String(c[field] ?? '').trim()) problems.push(`${where} 缺字段 ${field}`)
    }

    const uses = Array.isArray(c.用例) ? c.用例 : []
    if (uses.length === 0) problems.push(`${where} 未挂任何用例（口径无判据 = 文档）`)

    for (const anchor of uses) {
      anchors++
      const idx = String(anchor).indexOf('::')
      if (idx <= 0) {
        problems.push(`${where} 用例锚点缺 \`file::标题\` 形态：${anchor}`)
        continue
      }
      const file = String(anchor).slice(0, idx)
      const title = String(anchor).slice(idx + 2)
      const text = ctx.testSources.get(file)
      if (text === undefined) {
        problems.push(`${where} 用例文件不存在或不在扫描面：${file}`)
        continue
      }
      const hit = text.split(/\r?\n/).some((line) => caseTitleOf(line) === title)
      if (!hit) problems.push(`${where} 用例标题在该文件里找不到逐字匹配：${file} :: ${title}`)
      const key = `${file}::${title}`
      if (seenAnchors.has(key))
        problems.push(`${where} 锚点复用（已挂 ${seenAnchors.get(key)}）：${key}`)
      else seenAnchors.set(key, id)
      registered.add(key)
    }

    const src = String(c.出处 ?? '')
    const hash = src.indexOf('#')
    const docPath = hash === -1 ? src : src.slice(0, hash)
    const fragment = hash === -1 ? '' : src.slice(hash + 1)
    if (docPath) {
      const docText = ctx.readDoc(docPath)
      if (docText === null) problems.push(`${where} 出处文件不存在：${docPath}`)
      else if (fragment && !docText.includes(fragment)) {
        problems.push(`${where} 出处片段在文件里找不到：${docPath}#${fragment}`)
      }
    }

    for (const variant of Array.isArray(c.变异) ? c.变异 : []) {
      if (!ctx.variantIds.has(String(variant))) {
        problems.push(`${where} 引用的变异编号不存在于 ${MUTATION_CASES_REL}：${variant}`)
      }
    }
  }

  // 反向全覆盖：测试里贴了 [BC-*] 的用例必须登记
  let tagged = 0
  for (const [file, text] of ctx.testSources) {
    for (const line of text.split(/\r?\n/)) {
      const title = caseTitleOf(line)
      if (title === null) continue
      const tag = title.match(TAG_RE)
      if (!tag) continue
      tagged++
      if (!registered.has(`${file}::${title}`)) {
        problems.push(`${file} :: ${title} 贴了 ${tag[1]} 但目录未登记`)
      }
    }
  }

  return { problems, stats: { cases: cases.length, anchors, tagged } }
}

/** 扫描面：前后端与工具的测试文件 */
export function collectTestSources() {
  const roots = ['backend/test', 'frontend/src', 'frontend/e2e', 'tools']
  /** @type {Map<string,string>} */
  const out = new Map()
  for (const root of roots) {
    const dir = path.join(ROOT, root)
    if (!fs.existsSync(dir)) continue
    const files = walkFiles(dir, {
      match: (name) => /\.(test|spec)\.(ts|mjs|js)$/.test(name),
      relBase: ROOT,
      output: 'sources',
    })
    for (const f of files) out.set(f.path, f.text)
  }
  return out
}

/** 变异装置里的编号集合（解析 `id: 'M7'`） */
export function collectVariantIds() {
  const text = fs.readFileSync(path.join(ROOT, MUTATION_CASES_REL), 'utf8')
  return new Set([...text.matchAll(/id:\s*'(M\d+)'/g)].map((m) => m[1]))
}

function main() {
  const registry = JSON.parse(fs.readFileSync(path.join(ROOT, REGISTRY_REL), 'utf8'))
  const cases = Array.isArray(registry.cases) ? registry.cases : []
  const testSources = collectTestSources()

  const empty =
    emptyInputProblem(cases.length, {
      what: '业务口径',
      hint: `${REGISTRY_REL} 被清空或结构改动（cases 不是数组）`,
    }) ??
    emptyInputProblem(testSources.size, {
      what: '测试文件',
      hint: 'collectTestSources 的扫描面（backend/test、frontend/src、frontend/e2e、tools）被挪位',
    })
  if (empty) {
    console.error(`[business-cases] FAIL：${empty}`)
    process.exit(1)
  }

  const { problems, stats } = auditBusinessCases(cases, {
    testSources,
    readDoc: (rel) => {
      const abs = path.join(ROOT, rel)
      return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null
    },
    variantIds: collectVariantIds(),
  })

  const byModule = cases.reduce((acc, c) => {
    const k = String(c.module ?? '?')
    acc[k] = (acc[k] ?? 0) + 1
    return acc
  }, {})
  console.log(
    `[business-cases] 口径 ${stats.cases} 条（${Object.entries(byModule)
      .map(([k, v]) => `${k} ${v}`)
      .join(' / ')}），校验用例锚点 ${stats.anchors} 处，带 [BC-*] 标记的用例 ${stats.tagged} 条`
  )

  if (problems.length === 0) {
    console.log('[business-cases] OK：每条口径都挂到真实用例，出处与变异编号均可回查，标记无孤儿')
    return
  }
  console.error(`[business-cases] FAIL：${problems.length} 处对账不上`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) main()
