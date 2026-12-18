// 条件触顶实验：复用主仓模型月度插值与运河情景实现，不手抄预测或情景公式。
// 前置：把 model-loader.ts、scenario.service.ts、scenario.constants.ts 编译到主仓
// .local/thesis-forecast-build（CommonJS）。输入与产能情景来源见 capacity.config.json。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { ARTIFACTS_DIR, MAIN_REPO } from './lib.mjs'

const require = createRequire(join(MAIN_REPO, 'package.json'))
const build = join(MAIN_REPO, '.local/thesis-forecast-build')
const { interpolateMonthly } = require(join(build, 'modules/forecast/services/model-loader.js'))
const { applyCanalScenario } = require(join(build, 'modules/forecast/services/scenario.service.js'))
const config = JSON.parse(readFileSync(new URL('./capacity.config.json', import.meta.url), 'utf8'))
const scenarios = ['baseline', 'design', 'median', 'induced']

function interpolateCapacity(anchors, year) {
  if (year <= anchors[0][0]) return anchors[0][1]
  const last = anchors[anchors.length - 1]
  if (year >= last[0]) return last[1]
  for (let i = 1; i < anchors.length; i++) {
    const [y1, v1] = anchors[i]
    const [y0, v0] = anchors[i - 1]
    if (year <= y1) return v0 + ((year - y0) / (y1 - y0)) * (v1 - v0)
  }
  return last[1]
}

function annualSum(months) {
  return {
    portMonths: months.length,
    value: months.reduce((a, p) => a + p.value, 0),
    lower: months.reduce((a, p) => a + (p.lower ?? p.value), 0),
    upper: months.reduce((a, p) => a + (p.upper ?? p.value), 0),
  }
}

const annual = []
const annualByKey = new Map()
for (const [indicator, def] of Object.entries(config.indicators)) {
  const input = JSON.parse(readFileSync(join(MAIN_REPO, 'backend/data/forecast', def.inputFile), 'utf8'))
  const model = JSON.parse(readFileSync(join(MAIN_REPO, 'backend/data/forecast', def.modelFile), 'utf8'))
  const usedScenarios = indicator === 'cargo' ? scenarios : ['baseline']
  for (const scenario of usedScenarios) {
    const whole = new Map()
    for (const [portId, portModel] of Object.entries(model.ports)) {
      const forecast = interpolateMonthly(portModel.predictions, '2026-06')
      const shifted = applyCanalScenario(portId, forecast, scenario)
      const historical2026 = input.data[portId].historical
        .filter((p) => p.time >= '2026-01' && p.time <= '2026-06')
        .map((p) => ({ ...p, lower: p.value, upper: p.value }))
      const byMonth = new Map([...historical2026, ...shifted].map((p) => [p.time, p]))
      for (const p of byMonth.values()) {
        const year = Number(p.time.slice(0, 4))
        if (!whole.has(year)) whole.set(year, [])
        whole.get(year).push(p)
      }
    }
    for (const [year, months] of [...whole.entries()].sort((a, b) => a[0] - b[0])) {
      if (year >= 2026 && months.length !== 36) throw new Error(`${indicator}/${scenario}/${year} 三港合计应有36个港月，实际 ${months.length}`)
      const total = annualSum(months)
      const row = { indicator, scenario, year, scope: config.scope, ...total }
      annual.push(row)
      annualByKey.set(`${indicator}/${scenario}/${year}`, row)
    }
  }
}

const observed = {}
for (const [indicator, def] of Object.entries(config.indicators)) {
  const input = JSON.parse(readFileSync(join(MAIN_REPO, 'backend/data/forecast', def.inputFile), 'utf8'))
  const months = Object.values(input.data).flatMap((p) => p.historical.filter((x) => x.time.startsWith('2025-')))
  if (months.length !== 36) throw new Error(`${indicator}/2025 应有36个港月，实际 ${months.length}`)
  observed[indicator] = annualSum(months)
}

const comparison = []
for (const a of annual.filter((r) => r.year >= 2026 && r.year <= 2035)) {
  for (const path of config.capacityPaths) {
    const capacity = interpolateCapacity(path.anchors[a.indicator], a.year)
    comparison.push({
      ...a,
      capacityPath: path.id,
      capacityLabel: path.label,
      capacityType: path.capacityType,
      capacity,
      utilization: a.value / capacity,
      lowerUtilization: a.lower / capacity,
      upperUtilization: a.upper / capacity,
      crossed: a.value >= capacity,
    })
  }
}

function firstYear(rows, valueKey = 'value', sustained = false) {
  const sorted = [...rows].sort((a, b) => a.year - b.year)
  const hit = sorted.find((r, i) => r[valueKey] >= r.capacity && (!sustained || sorted.slice(i).every((x) => x[valueKey] >= x.capacity)))
  return hit?.year ?? null
}

const crossings = []
for (const indicator of Object.keys(config.indicators)) {
  const def = config.indicators[indicator]
  const usedScenarios = indicator === 'cargo' ? scenarios : ['baseline']
  for (const scenario of usedScenarios) {
    for (const path of config.capacityPaths) {
      const rows = comparison.filter((r) => r.indicator === indicator && r.scenario === scenario && r.capacityPath === path.id)
      const capacity2025 = interpolateCapacity(path.anchors[indicator], 2025)
      const observedRow = observed[indicator]
      const first = firstYear(rows)
      crossings.push({
        indicator,
        unit: def.unit,
        displayUnit: def.displayUnit,
        scenario,
        capacityPath: path.id,
        capacityLabel: path.label,
        capacityType: path.capacityType,
        observed2025: observedRow.value,
        observed2025Display: observedRow.value / def.displayScale,
        capacity2025,
        observedUtilization2025: observedRow.value / capacity2025,
        observedCrossed2025: observedRow.value >= capacity2025,
        firstForecastCrossYear: first,
        firstSustainedForecastCrossYear: firstYear(rows, 'value', true),
        firstLowerBoundCrossYear: firstYear(rows, 'lower'),
        firstUpperBoundCrossYear: firstYear(rows, 'upper'),
        demandAtFirstCross: first === null ? null : annualByKey.get(`${indicator}/${scenario}/${first}`).value,
        capacityAtFirstCross: first === null ? null : rows.find((r) => r.year === first).capacity,
      })
    }
  }
}

const backtests = []
for (const [indicator, def] of Object.entries(config.indicators)) {
  const model = JSON.parse(readFileSync(join(MAIN_REPO, 'backend/data/forecast', def.modelFile), 'utf8'))
  for (const [portId, p] of Object.entries(model.ports)) {
    backtests.push({
      indicator,
      portId,
      portName: p.name,
      selectedModel: p.backtest.selected_model,
      overallPicp: p.backtest.overall_picp,
      rollingMapeByStep: p.backtest.rolling_mape_by_step,
      modelComparison: p.model_comparison,
    })
  }
}

mkdirSync(ARTIFACTS_DIR, { recursive: true })
const payload = {
  generatedBy: 'tools/thesis/run-capacity.mjs',
  scope: config.scope,
  observedYear: config.observedYear,
  annualDefinition: '2026年=1—6月已实现值+7—12月预测；2027—2035年=12个月预测。月度插值和运河增量均调用主仓实现。',
  crossingRule: '需求/当年情景能力 ≥ 1 记为越线；2025现实校核与2026—2035预测首次越线分开列示。空值=该情景在预测窗口内不越线。',
  sources: config.sources,
  capacityPaths: config.capacityPaths,
  observed,
  annual,
  comparison,
  crossings,
  backtests,
}
writeFileSync(join(ARTIFACTS_DIR, 'capacity-analysis.json'), JSON.stringify(payload, null, 2))

const csv = (rows, columns) => columns.join(',') + '\n' + rows.map((r) => columns.map((c) => {
  const v = typeof r[c] === 'object' && r[c] !== null ? JSON.stringify(r[c]) : r[c]
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}).join(',')).join('\n')
writeFileSync(join(ARTIFACTS_DIR, 'forecast-annual.csv'), csv(annual, ['indicator', 'scenario', 'year', 'portMonths', 'value', 'lower', 'upper']))
writeFileSync(join(ARTIFACTS_DIR, 'capacity-yearly.csv'), csv(comparison, ['indicator', 'scenario', 'year', 'value', 'lower', 'upper', 'capacityPath', 'capacityType', 'capacity', 'utilization', 'crossed']))
writeFileSync(join(ARTIFACTS_DIR, 'capacity-crossing.csv'), csv(crossings, ['indicator', 'displayUnit', 'scenario', 'capacityPath', 'capacityLabel', 'capacityType', 'observed2025Display', 'observedUtilization2025', 'observedCrossed2025', 'firstForecastCrossYear', 'firstSustainedForecastCrossYear', 'firstLowerBoundCrossYear', 'firstUpperBoundCrossYear', 'demandAtFirstCross', 'capacityAtFirstCross']))
writeFileSync(join(ARTIFACTS_DIR, 'forecast-backtest.json'), JSON.stringify(backtests, null, 2))

for (const r of crossings) {
  console.log(`${r.indicator}/${r.scenario}/${r.capacityPath}: 2025=${r.observed2025Display.toFixed(4)}${r.displayUnit} (${(r.observedUtilization2025 * 100).toFixed(2)}%), 首次预测越线=${r.firstForecastCrossYear ?? '窗口内不越线'}, 持续越线=${r.firstSustainedForecastCrossYear ?? '窗口内不持续越线'}`)
}
