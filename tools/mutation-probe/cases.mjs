/**
 * 变异用例清单（mutation-probe/run.mjs 消费）。
 * 每条 = 一处【唯一锚点】的小破坏 + 应当抓住它的测试。新增关键纯模块时照此扩展。
 *
 * 字段：
 *   id      稳定编号；desc 人类可读；target 仓库相对目标文件；
 *   find    必须在目标中【唯一】出现的原文锚点；replace 变异后的破坏；
 *   test.cwd 运行目录（相对仓库根）；test.command 运行命令（首位 'npx' 会按平台替换 npx.cmd）。
 *
 * KNOWN_SURVIVORS：已知、暂不处理的存活变异编号（带理由写在注释）。默认应为空——
 * 这是「给后续发展留的容错位」，但每一项都必须显式登记，不允许悄悄存活。
 */
export const KNOWN_SURVIVORS = []

export const CASES = [
  // ───────── 防护外壳自身：被注入破坏时必须立刻变红（壳不能是纸糊的）─────────
  {
    id: 'M3',
    desc: '承诺真库却沉睡跳过必须判 GATED_SKIP_IN_REQUIRED_ENV',
    target: 'scripts/test-watchdog.cjs',
    find: "code: 'GATED_SKIP_IN_REQUIRED_ENV',",
    replace: "code: 'MUTANT_SLEEP_PASS',",
    test: { command: ['npx', 'vitest', 'run', '--root', '.', 'tools/test-watchdog.test.mjs'] },
  },
  {
    id: 'M4',
    desc: '覆盖率回退必须被棘轮拦截（抬高触发门槛=放水）',
    target: 'scripts/coverage-ratchet.cjs',
    find: 'if (current[m] < floor) {',
    replace: 'if (current[m] < floor - 100) {',
    test: { command: ['npx', 'vitest', 'run', '--root', '.', 'tools/coverage-ratchet.test.mjs'] },
  },

  // ───────── 业务关键纯函数：契约级测试必须抓住数值被改坏（测试松不松，一突变便知）─────────
  {
    id: 'M7',
    desc: '月度线性插值被改成恒取起点值（中间月应 105/110/115…）',
    target: 'backend/src/modules/forecast/services/model-loader.ts',
    find: 'value: Math.round(cur.value + (next.value - cur.value) * t),',
    replace: 'value: Math.round(cur.value),',
    test: { cwd: 'backend', command: ['npx', 'vitest', 'run', 'test/invariants-contract.spec.ts'] },
  },
  {
    id: 'M8',
    desc: '生产环境 PG_PASSWORD 强校验被拆除（回退静默默认口令）',
    target: 'backend/src/infra/db/db.config.ts',
    find: "const password = env.PG_PASSWORD ?? (isProduction ? undefined : 'postgres')",
    replace: "const password = env.PG_PASSWORD ?? 'postgres'",
    test: {
      cwd: 'backend',
      command: ['npx', 'vitest', 'run', 'test/config.service.spec.ts', 'test/db.config.spec.ts'],
    },
  },
  // ───────── 业务口径（tools/test/business-cases.json）：口径↔用例↔变异三件套 ─────────
  {
    id: 'M9',
    desc: '置信度阈值用 || 兜底，把合法的 0 当未设置（BC-FC-05）',
    target: 'frontend/src/stores/forecastStore.ts',
    find: 'confidenceThresholds.value[indicator] ?? DEFAULT_CONFIDENCE',
    replace: 'confidenceThresholds.value[indicator] || DEFAULT_CONFIDENCE',
    test: {
      cwd: 'frontend',
      command: ['npx', 'vitest', 'run', 'src/stores/__tests__/forecastStore.test.ts'],
    },
  },
  {
    id: 'M10',
    desc: '年度合计只归并前 12 个点，年份与分钟口径脱钩（BC-FC-06）',
    target: 'backend/src/modules/forecast/services/forecast.service.ts',
    find: 'const point = aggregateYearPoint(points, year)',
    replace: 'const point = aggregateYearPoint(points.slice(0, 12), year)',
    test: {
      cwd: 'backend',
      command: [
        'npx',
        'vitest',
        'run',
        'test/forecast.service.spec.ts',
        'test/invariants-contract.spec.ts',
      ],
    },
  },
  {
    id: 'M11',
    desc: '高程缺失不再按「未淹」短路，NaN 混进损失累加（BC-FL-08）',
    target: 'backend/src/modules/flood/services/flood.service.ts',
    find: 'const depth = hasElevation ? Math.max(0, depthLevel - elevation) : 0',
    replace: 'const depth = Math.max(0, depthLevel - elevation)',
    test: {
      cwd: 'backend',
      command: [
        'npx',
        'vitest',
        'run',
        'test/flood.controller.spec.ts',
        'test/flood-risk-consistency.spec.ts',
      ],
    },
  },
  {
    id: 'M12',
    desc: '水位上限校验被摘掉，超 25 的输入不再报业务错（BC-FL-03）',
    target: 'backend/src/modules/flood/services/flood.service.ts',
    find: '!Number.isFinite(level) || level < 0 || level > MAX_WATER_LEVEL',
    replace: '!Number.isFinite(level) || level < 0',
    test: {
      cwd: 'backend',
      command: ['npx', 'vitest', 'run', 'test/flood.controller.spec.ts'],
    },
  },
  // ───────── 失败路径：静默降级比崩溃更难发现，判据必须钉住「坏了要出声」─────────
  {
    id: 'M13',
    desc: '重复度基线损坏被折成 null（整条对比静默失效，输出还显示「尚无基线」）',
    target: 'tools/dup/scan.mjs',
    find: 'throw new Error(`基线不是合法 JSON：${err.message}`, { cause: err })',
    replace: 'return null',
    test: {
      command: ['npx', 'vitest', 'run', '--root', '.', 'tools/dup/__tests__/scan.test.mjs'],
    },
  },
]
