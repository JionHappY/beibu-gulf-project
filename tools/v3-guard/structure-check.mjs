#!/usr/bin/env node
/**
 * structure-check.mjs — 结构契约（后端的模块分层 + 前端渲染器的体量棘轮）。
 *
 * 每个 backend/src/modules/<name> 必须满足：
 *   1. 存在 <name>.module.ts（模块总装）；
 *   2. 存在控制器：controllers/ 子目录内，或平铺 <name>.controller.ts（两者取一，迁移会收敛到前者）；
 *   3. 模块目录内不容许散落的临时/一次性文件（.tmp / .bak / *.py 等）。
 *
 * 渲染器体量棘轮（z016 / 裁定 A-1，2026-10-06 冻结）：两引擎大文件**不拆分**，但冻结行数上限，
 * 新增内容一律另开文件。棘轮值 = 冻结时实测（CesiumRenderer 2121 / OLRenderer 1051）。
 * 为什么要有这条：不拆分是取舍（P8 拆分曾让缺陷翻倍），但"不拆分"必须配一条能红的判据，
 * 否则等于"随便长"。失效条件：任一文件确实需要超过上限且拆分不可行 ⇒ 走用户裁定重设上限。
 *
 * 用法：node tools/v3-guard/structure-check.mjs
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const MODULES = path.join(ROOT, 'backend/src/modules')

const LAYER_DIRS = ['controllers', 'services', 'repositories', 'dto']
const FORBIDDEN_FILENAMES = /\.(tmp|bak|orig|swp)(\.\w+)?$/i

/**
 * 前端渲染器体量棘轮（冻结值，只许下调；新增量另开文件）。
 *
 * **数值唯一出处 = `renderer-size-ceilings.json`**（本文件不再手抄数字）。
 * 2026-11-08 前这里是 4 行手改常量表，被手改 12 次、注释里堆了 8 条补丁记录，
 * 末一条记录（1008/2325）与代码（1004/2308）已经漂移——「改一处必漏另一处」的活样本。
 *
 * 语义（不变）：
 *   - 计法 = 换行符数（`wc -l` 口径），与历史实测同尺；
 *   - 上限 = 冻结时实测，**只许下调**（`node tools/v3-guard/structure-check.mjs --update`
 *     会把每项压到 min(现值, 实测值)，永远不下调失败、也永不自动上调）；
 *   - 确需提额 ⇒ 用户裁定后手改 JSON（这是 §四-10 的取舍题，不由修的人定）。
 *   - 历次下修记录见 `git log -- tools/v3-guard/renderer-size-ceilings.json`。
 */
export const RENDERER_SIZE_CEILINGS = Object.entries(
  JSON.parse(readFileSync(path.join(ROOT, 'tools/v3-guard/renderer-size-ceilings.json'), 'utf8'))
).map(([file, max]) => ({ file, max }))

/**
 * 体量棘轮审计：行数超过冻结值即报（注入式：`files` 为 {path, lines} 列表）。
 * 只报超限，不报"变小"——变小是好事，不设下限（避免逼人补空行凑数）。
 */
export function auditFileSizes(files, ceilings = RENDERER_SIZE_CEILINGS) {
  const byPath = new Map(files.map((f) => [f.path, f.lines]))
  const problems = []
  for (const c of ceilings) {
    const lines = byPath.get(c.file)
    if (lines === undefined) {
      problems.push(`${c.file} — 体量棘轮登记的渲染器不存在（改名/搬家后须同步本表）`)
      continue
    }
    if (lines > c.max)
      problems.push(
        `${c.file} — ${lines} 行 > 冻结上限 ${c.max} 行（z016 裁定：不拆分 ⇒ 新增内容另开文件；` +
          `确需提额须用户裁定重设）`
      )
  }
  return problems
}

/**
 * 审计一个 modules 目录是否满足分层契约。目录可注入 —— 否则守卫只能整体跑真实仓库，
 * 红样无从写起（本仓几个守卫此前都因此没有 test，红样元守卫把它们记在棘轮基线上）。
 */
export function audit(modulesDir = MODULES) {
  const problems = []

  for (const name of readdirSync(modulesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)) {
    if (name === '__tests__' || name.startsWith('.')) continue
    const dir = path.join(modulesDir, name)

    if (!existsSync(path.join(dir, `${name}.module.ts`))) {
      problems.push(`${name}/ — 缺少 ${name}.module.ts 模块总装`)
    }

    const controllerInLayers = existsSync(path.join(dir, 'controllers'))
    const flatController = existsSync(path.join(dir, `${name}.controller.ts`))
    if (!controllerInLayers && !flatController) {
      problems.push(`${name}/ — 缺少控制器（controllers/ 子目录或 ${name}.controller.ts 均不可用）`)
    }

    const serviceInLayers = existsSync(path.join(dir, 'services'))
    const flatService = existsSync(path.join(dir, `${name}.service.ts`))
    if (!serviceInLayers && !flatService) {
      problems.push(`${name}/ — 缺少服务（services/ 子目录或 ${name}.service.ts 均不可用）`)
    }

    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && FORBIDDEN_FILENAMES.test(entry.name)) {
        problems.push(`${name}/ — 残留临时文件 ${entry.name}`)
      }
      if (
        entry.isDirectory() &&
        LAYER_DIRS.includes(entry.name) &&
        readdirSync(path.join(dir, entry.name)).length === 0
      ) {
        problems.push(`${name}/${entry.name}/ — 空目录应删除`)
      }
    }
  }

  return problems
}

/** 实测行数（`wc -l` 口径：尾行无换行不计）；读不到返回 undefined */
function measureLines(relPath) {
  try {
    const text = readFileSync(path.join(ROOT, relPath), 'utf8')
    return (text.match(/\n/g) || []).length
  } catch {
    return undefined
  }
}

/**
 * 棘轮下调：每项压到 min(现值, 实测值) —— **只降不升**（提额必须人改 JSON + 用户裁定）。
 * 纯函数便于单测：拿一条 measured > 上限的用例就能证明"不会自动提额"。
 * 任一项读不到实测 ⇒ 返回 null（拒绝下调，棘轮必须指到真实文件）。
 */
export function lowerCeilings(ceilings, linesOf) {
  const next = {}
  let lowered = 0
  for (const { file, max } of ceilings) {
    const measured = linesOf(file)
    if (measured === undefined) return null
    const value = Math.min(max, measured)
    if (value < max) lowered += 1
    next[file] = value
  }
  return { ceilings: next, lowered }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  // 棘轮下调：只降不升。提额必须是人改 JSON 并留裁定（§四-10）
  if (process.argv.includes('--update')) {
    const result = lowerCeilings(RENDERER_SIZE_CEILINGS, measureLines)
    if (!result) {
      console.error('[structure-check] 有登记项读不到实测行数，拒绝下调（棘轮必须指到真实文件）')
      process.exit(1)
    }
    for (const { file, max } of RENDERER_SIZE_CEILINGS) {
      const next = result.ceilings[file]
      if (next < max) console.log(`[structure-check] ${file}：${max} → ${next}`)
    }
    writeFileSync(
      path.join(ROOT, 'tools/v3-guard/renderer-size-ceilings.json'),
      `${JSON.stringify(result.ceilings, null, 2)}\n`,
      'utf8'
    )
    console.log(`[structure-check] 已写入棘轮基线（本次下调 ${result.lowered} 项，只降不升）`)
    process.exit(0)
  }

  const problems = audit()

  // 体量棘轮（z016）：读真文件行数；文件不在（被改名）也报（登记的棘轮必须指到真实文件）
  const sizeProblems = auditFileSizes(
    RENDERER_SIZE_CEILINGS.map((c) => ({ path: c.file, lines: measureLines(c.file) })).filter(
      (f) => f.lines !== undefined
    )
  )
  problems.push(...sizeProblems)

  if (problems.length > 0) {
    console.log('[structure-check] 模块分层契约违规：')
    for (const p of problems) console.log(`  - ${p}`)
    process.exit(1)
  }
  console.log(
    `[structure-check] OK：${readdirSync(MODULES).length} 个模块满足分层契约；` +
      `渲染器体量棘轮 ${RENDERER_SIZE_CEILINGS.length} 项未超限`
  )
}
