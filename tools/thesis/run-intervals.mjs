// T5 · 区间校准评估（正本 §2.1 D4 半天版）。
//
// 事实基础（已实证）：产物 lower/upper 已应用按步长经验分位偏移 interval_offsets
// （backtest.cjs:296-312，r = actual/predicted − 1，因果：只用 time < origin 的已实现
// 误差）；rolling_picp_by_step 是「因果校准的准留出覆盖」——每个 origin 的区间只用
// 之前误差定分位、被当期真值检验。
//
// 本脚本从插桩副本（.local/fc/，见仓内 README 或 run-intervals 运行说明）dump 的
// backtest_series 重建该过程，做两件事：
//   ① 复现校验：重构 picpByStep 必须与产物存储值一致（≤1e-4，harness 四舍五入位）——
//      本脚本自身的对账守卫；不过则 FAIL 退出。
//   ② 近窗对照（本研究增量）：把「全部 prior 误差」换成「最近 K 条 prior 误差」
//      （K=18/12），看分布漂移（2026 增速换挡）下覆盖率是否回升——给论文的
//      校准建议与 B-1（宽度-覆盖取舍）提供实测依据。
//
// 运行（worktree 根；插桩副本生成命令见 .local/fc 说明——复制 tools/forecast 到
// .local/fc/tools/forecast + 数据到 .local/fc/backend/data/forecast + 两处
// backtest_series 透传补丁 + node throughput_model.cjs）：
//   node tools/thesis/run-intervals.mjs

import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { MAIN_REPO, ARTIFACTS_DIR } from './lib.mjs'

const FC_JSON = process.env.THESIS_FC_JSON ?? join(MAIN_REPO, '.local/fc/backend/data/forecast/throughput_model.json')
if (!existsSync(FC_JSON)) {
  console.error(`缺插桩产物 ${FC_JSON}——先按文件头说明生成 backtest_series dump`)
  process.exit(2)
}

const ALPHA = 0.1 // 名义 80%：INTERVAL_CALIBRATION.level=0.8 → (1-0.8)/2
const MIN_SAMPLES = 10 // INTERVAL_CALIBRATION.minSamples
const WINDOWS = [Infinity, 18, 12]

function quantileSorted(sorted, p) {
  if (sorted.length === 0) return NaN
  const pos = (sorted.length - 1) * p
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sorted[lo]
  return sorted[lo] + (pos - lo) * (sorted[hi] - sorted[lo])
}

function shiftMonth(time, delta) {
  const [y, m] = time.split('-').map(Number)
  const total = y * 12 + (m - 1) + delta
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`
}

const artifact = JSON.parse(await import('node:fs').then ? (await import('node:fs')).readFileSync(FC_JSON, 'utf8') : '{}')
const summary = {}
let parityOk = true

for (const [port, p] of Object.entries(artifact.ports)) {
  const bt = p.backtest
  const series = bt.backtest_series ?? []
  if (!series.length) throw new Error(`${port} 无 backtest_series`)

  // 按步长整编：time 升序（同 time 多 origin 不会出现在同 step——target=origin+step-1 唯一）
  const byStep = new Map()
  for (const row of series) {
    const list = byStep.get(row.step) ?? []
    list.push({ time: row.time, r: row.actual / row.predicted - 1, predicted: row.predicted, actual: row.actual })
    byStep.set(row.step, list)
  }
  for (const list of byStep.values()) list.sort((a, b) => (a.time < b.time ? -1 : 1))

  const perStep = {}
  const totals = Object.fromEntries(WINDOWS.map((w) => [`w${w === Infinity ? 'all' : w}`, { hit: 0, n: 0, width: 0 }]))
  for (const [sStr, list] of byStep) {
    const s = Number(sStr)
    const rec = { n: list.length }
    for (const W of WINDOWS) {
      const key = `picp_w${W === Infinity ? 'all' : W}`
      let hit = 0, cnt = 0, width = 0
      for (const row of list) {
        const origin = shiftMonth(row.time, -(s - 1))
        const prior = list.filter((e) => e.time < origin)
        const window = W === Infinity ? prior : prior.slice(-W)
        if (window.length < MIN_SAMPLES) continue
        const errs = window.map((e) => e.r).sort((a, b) => a - b)
        const lo = quantileSorted(errs, ALPHA)
        const hi = quantileSorted(errs, 1 - ALPHA)
        cnt++
        if (row.actual >= row.predicted * (1 + lo) && row.actual <= row.predicted * (1 + hi)) hit++
        width += hi - lo
      }
      rec[key] = cnt ? +(hit / cnt).toFixed(4) : null
      rec[`width_w${W === Infinity ? 'all' : W}`] = cnt ? +(width / cnt).toFixed(4) : null
      const tk = `w${W === Infinity ? 'all' : W}`
      totals[tk].hit += hit
      totals[tk].n += cnt
      totals[tk].width += width
    }
    // 与产物存储的 picp 对账（全窗口径）
    const stored = bt.rolling_picp_by_step?.[sStr] ?? null
    rec.picp_stored = stored
    if (stored !== null && rec.picp_wall !== null && Math.abs(stored - rec.picp_wall) > 1e-4) {
      parityOk = false
      console.error(`PARITY-FAIL ${port} step ${s}: stored=${stored} rebuilt=${rec.picp_wall}`)
    }
    perStep[s] = rec
  }
  const overall = Object.fromEntries(
    Object.entries(totals).map(([k, v]) => [k, v.n ? +(v.hit / v.n).toFixed(4) : null])
  )
  summary[port] = { perStep, overall }
}

mkdirSync(ARTIFACTS_DIR, { recursive: true })
writeFileSync(join(ARTIFACTS_DIR, 'calibration.json'), JSON.stringify({ generatedAt: new Date().toISOString(), parityOk, summary }, null, 1))
const csv = ['port,step,n,picp_all,width_all,picp_w18,width_w18,picp_w12,width_w12,picp_stored']
for (const [port, s] of Object.entries(summary)) {
  for (const [step, r] of Object.entries(s.perStep)) {
    csv.push(
      [port, step, r.n, r.picp_wall, r['width_wall'], r.picp_w18, r.width_w18, r.picp_w12, r.width_w12, r.picp_stored].join(',')
    )
  }
}
writeFileSync(join(ARTIFACTS_DIR, 'calibration.csv'), csv.join('\n'))

console.log(`对账守卫: ${parityOk ? 'PASS（重构 PICP 与产物存储一致 ≤1e-4）' : 'FAIL'}`)
for (const [port, s] of Object.entries(summary)) {
  console.log(
    `${port}: overall PICP 全窗=${s.overall.wall} 近18=${s.overall.w18} 近12=${s.overall.w12}` +
      ` | 平均宽度 全窗=${s.perStep['1'] ? '' : ''}${(Object.values(s.perStep).reduce((a, r) => a + (r.width_wall ?? 0), 0) / Object.keys(s.perStep).length).toFixed(4)}` +
      ` 近18=${(Object.values(s.perStep).reduce((a, r) => a + (r.width_w18 ?? 0), 0) / Object.keys(s.perStep).length).toFixed(4)}`
  )
}
if (!parityOk) process.exit(1)
