// @vitest-environment node
/**
 * business-cases-check 的自测（含红样）。
 *
 * 钉七组事：
 *   1) @guard-red-sample —— 六条判据各喂一条必违例输入，逐条必报；
 *   2) 阳性对照 —— 真实登记形态（口径 + 锚点 + 出处 + 变异）⇒ 不报；
 *   3) 反向全覆盖 —— 测试里贴了 [BC-*] 却没登记 ⇒ 必报（治「贴了标签就忘」）；
 *   4) 锚点复用 —— 两条口径挂同一用例 ⇒ 必报（否则改坏一处无法归因）；
 *   5) 变异编号回查 —— 口径自称有变异兜底但装置里没有 ⇒ 必报；
 *   6) 出处片段 —— 文件在但片段不在 ⇒ 必报（防「指向文档却没指到那一节」）；
 *   7) 真实目录零问题 —— 直接对本仓 `tools/test/business-cases.json` 跑一遍。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { auditBusinessCases, caseTitleOf, REGISTRY_REL } from '../business-cases-check.mjs'
import { walkFiles } from '../lib/walk.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

/** 一条最小合法口径 */
const baseCase = (over = {}) => ({
  id: 'BC-FL-01',
  module: 'flood',
  规则: '取档向上取整',
  出处: 'docs/契约/K3-接口与数据契约.md',
  用例: ['backend/test/flood.controller.spec.ts::取档：请求 2.5 → PG 已向上取到 3.0'],
  变异: [],
  失效条件: '改为一律向下取档时失效',
  ...over,
})

const ctx = (over = {}) => ({
  testSources: new Map([
    [
      'backend/test/flood.controller.spec.ts',
      "describe('flood', () => {\n  it('取档：请求 2.5 → PG 已向上取到 3.0', () => {\n    expect(1).toBe(1)\n  })\n})",
    ],
  ]),
  readDoc: (rel) =>
    rel === 'docs/契约/K3-接口与数据契约.md' ? '# K3\n\n| floodArea | km²（陆域裁剪口径）|' : null,
  variantIds: new Set(['M7']),
  ...over,
})

const problemsOf = (cases, c = ctx()) => auditBusinessCases(cases, c).problems

describe('business-cases-check — 业务口径对账', () => {
  it('阳性对照：合法口径不报', () => {
    expect(problemsOf([baseCase()])).toEqual([])
  })

  it('@guard-red-sample 用例标题对不上 ⇒ 必报', () => {
    const p = problemsOf([
      baseCase({ 用例: ['backend/test/flood.controller.spec.ts::不存在的用例'] }),
    ])
    expect(p).toHaveLength(1)
    expect(p[0]).toContain('找不到逐字匹配')
  })

  it('@guard-red-sample 用例文件不在扫描面 ⇒ 必报', () => {
    const p = problemsOf([
      baseCase({ 用例: ['backend/test/nope.spec.ts::取档：请求 2.5 → PG 已向上取到 3.0'] }),
    ])
    expect(p.join()).toContain('文件不存在或不在扫描面')
  })

  it('@guard-red-sample 出处文件不存在 ⇒ 必报', () => {
    const p = problemsOf([baseCase({ 出处: 'docs/不存在.md' })])
    expect(p.join()).toContain('出处文件不存在')
  })

  it('@guard-red-sample 出处片段指不到那一节 ⇒ 必报', () => {
    const p = problemsOf([baseCase({ 出处: 'docs/契约/K3-接口与数据契约.md#没有这一节' })])
    expect(p.join()).toContain('出处片段在文件里找不到')
  })

  it('@guard-red-sample 缺失效条件 ⇒ 必报（AGENTS 禁忌 9）', () => {
    const p = problemsOf([baseCase({ 失效条件: '  ' })])
    expect(p.join()).toContain('缺字段 失效条件')
  })

  it('@guard-red-sample id 形状不合 ⇒ 必报', () => {
    const p = problemsOf([baseCase({ id: 'FL-1' })])
    expect(p.join()).toContain('不合形状')
  })

  it('@guard-red-sample 两条口径复用同一用例 ⇒ 必报', () => {
    const p = problemsOf([baseCase(), baseCase({ id: 'BC-FL-02' })])
    expect(p.join()).toContain('锚点复用')
  })

  it('@guard-red-sample 引用了不存在的变异编号 ⇒ 必报', () => {
    const p = problemsOf([baseCase({ 变异: ['M99'] })])
    expect(p.join()).toContain('变异编号不存在')
  })

  it('@guard-red-sample 测试贴了 [BC-*] 但目录未登记 ⇒ 必报', () => {
    const c = ctx({
      testSources: new Map([
        ['backend/test/other.spec.ts', "it('[BC-FL-09] 未登记的用例', () => {})"],
      ]),
    })
    const p = auditBusinessCases([baseCase()], c).problems
    expect(p.join()).toContain('未登记')
  })

  it('反向对照：登记了的 [BC-*] 标记不报', () => {
    const cases = [
      baseCase({
        id: 'BC-FL-01',
        用例: ['backend/test/other.spec.ts::[BC-FL-01] 已登记'],
      }),
    ]
    const c = ctx({
      testSources: new Map([['backend/test/other.spec.ts', "it('[BC-FL-01] 已登记', () => {})"]]),
    })
    expect(auditBusinessCases(cases, c).problems).toEqual([])
  })

  it('caseTitleOf 只认 it/test 行，不吃普通代码行', () => {
    expect(caseTitleOf("  it('中文标题', () => {")).toBe('中文标题')
    expect(caseTitleOf('  test.skip("标题", () => {')).toBe('标题')
    expect(caseTitleOf("  const x = '标题'")).toBeNull()
  })

  it('真实目录零问题（对本仓跑一遍）', () => {
    const registry = JSON.parse(fs.readFileSync(path.join(ROOT, REGISTRY_REL), 'utf8'))
    const testSources = new Map()
    for (const root of ['backend/test', 'frontend/src', 'frontend/e2e', 'tools']) {
      const dir = path.join(ROOT, root)
      if (!fs.existsSync(dir)) continue
      for (const f of walkFiles(dir, {
        match: (n) => /\.(test|spec)\.(ts|mjs|js)$/.test(n),
        relBase: ROOT,
        output: 'sources',
      })) {
        testSources.set(f.path, f.text)
      }
    }
    const { problems } = auditBusinessCases(registry.cases, {
      testSources,
      readDoc: (rel) => {
        const abs = path.join(ROOT, rel)
        return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null
      },
      variantIds: new Set(
        [
          ...fs
            .readFileSync(path.join(ROOT, 'tools/mutation-probe/cases.mjs'), 'utf8')
            .matchAll(/id:\s*'(M\d+)'/g),
        ].map((m) => m[1])
      ),
    })
    expect(problems).toEqual([])
  })
})
