import { expect, test } from '@playwright/test'

test('连续曲率圆角：矩形保留 26px，圆形保持标准圆角', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.GCS-panel').first()).toBeVisible()

  const measured = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('.GCS-panel')
    if (!panel) throw new Error('缺少 .GCS-panel')

    const spinner = document.createElement('span')
    spinner.className = 'loading-spinner'
    document.body.append(spinner)

    const panelStyle = getComputedStyle(panel)
    const spinnerStyle = getComputedStyle(spinner)
    const result = {
      supported: CSS.supports('corner-shape', 'squircle'),
      panelRadius: panelStyle.borderRadius,
      panelShape: panelStyle.getPropertyValue('corner-shape'),
      spinnerRadius: spinnerStyle.borderRadius,
      spinnerShape: spinnerStyle.getPropertyValue('corner-shape'),
    }

    spinner.remove()
    return result
  })

  // 删掉全局 corner-shape，panelShape 会回退 superellipse(1)；漏掉圆形例外，spinnerShape 会变 2
  expect(measured.supported).toBe(true)
  expect(measured.panelRadius).toBe('26px')
  expect(measured.panelShape).toBe('superellipse(2)')
  expect(measured.spinnerRadius).toBe('50%')
  expect(measured.spinnerShape).toBe('superellipse(1)')
})

test('嵌套控件曲率随面板内缩派生', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/site-suitability', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.criteria-grid')).toHaveCount(1)

  await page.evaluate(() => {
    document.querySelectorAll('details').forEach((details) => {
      details.open = true
    })
  })
  const card = page.locator('.criteria-grid .ssc').first()
  await expect(card).toBeVisible()

  const measured = await card.evaluate((el) => {
    const panel = el.closest<HTMLElement>('.GCS-panel')
    if (!panel) throw new Error('缺少外层 .GCS-panel')
    const panelRect = panel.getBoundingClientRect()
    const cardRect = el.getBoundingClientRect()
    const outerRadius = Number.parseFloat(getComputedStyle(panel).borderTopLeftRadius)
    const inset = Math.min(
      cardRect.left - panelRect.left,
      cardRect.top - panelRect.top,
      panelRect.right - cardRect.right,
      panelRect.bottom - cardRect.bottom
    )
    return {
      outerRadius,
      innerRadius: Number.parseFloat(getComputedStyle(el).borderTopLeftRadius),
      inset,
      shape: getComputedStyle(el).getPropertyValue('corner-shape'),
    }
  })

  // 控制台里卡片相对面板内缩约 13px；删掉同心派生后内外会重新都变 26px
  expect(measured.outerRadius).toBe(26)
  expect(measured.innerRadius).toBe(14)
  expect(
    Math.abs(measured.innerRadius - (measured.outerRadius - measured.inset))
  ).toBeLessThanOrEqual(1)
  expect(measured.shape).toBe('superellipse(2)')

  const chip = await page
    .locator('.criteria-grid .frac-btn')
    .first()
    .evaluate((el) => {
      const style = getComputedStyle(el)
      return {
        radius: style.borderRadius,
        shape: style.getPropertyValue('corner-shape'),
      }
    })
  expect(chip.radius).toBe('14px')
  expect(chip.shape).toBe('superellipse(2)')
})

test('桌面面板内的嵌套控件保持 18px 派生档', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/site-suitability', { waitUntil: 'domcontentloaded' })
  const card = page.locator('.criteria-grid .ssc').first()
  await expect(card).toBeVisible()
  const measured = await card.evaluate((el) => {
    const panel = el.closest<HTMLElement>('.GCS-panel')
    if (!panel) throw new Error('缺少外层 .GCS-panel')
    const panelRect = panel.getBoundingClientRect()
    const cardRect = el.getBoundingClientRect()
    return {
      innerRadius: Number.parseFloat(getComputedStyle(el).borderTopLeftRadius),
      inset: Math.min(
        cardRect.left - panelRect.left,
        cardRect.top - panelRect.top,
        panelRect.right - cardRect.right,
        panelRect.bottom - cardRect.bottom
      ),
      outerRadius: Number.parseFloat(getComputedStyle(panel).borderTopLeftRadius),
    }
  })

  expect(measured.outerRadius).toBe(26)
  expect(measured.innerRadius).toBe(18)
  expect(
    Math.abs(measured.innerRadius - (measured.outerRadius - measured.inset))
  ).toBeLessThanOrEqual(1)
})

test('ECharts tooltip 使用外层面板圆角', async ({ page }) => {
  await page.route('**/nest-api/forecast/overview', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 200,
        data: {
          metadata: { version: 'e2e', lastUpdated: '2026-11-15', ports: [], indicators: ['cargo'] },
          historical: { start: '2025-01', end: '2025-12' },
          forecast: { start: '2026-01', end: '2026-12' },
          charts: {
            indicator: 'cargo',
            unit: '万吨',
            labels: ['2025-01', '2025-02', '2025-03', '2025-04'],
            series: [
              { name: '钦州港', data: [100, 120, 140, 160] },
              { name: '北海港', data: [80, 90, 100, 110] },
              { name: '防城港', data: [60, 70, 80, 90] },
            ],
          },
        },
      }),
    })
  )
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const canvas = page.locator('.line-chart canvas').first()
  await expect(canvas).toBeVisible()
  await page.waitForTimeout(400)
  const box = await canvas.boundingBox()
  if (!box) throw new Error('折线图画布无尺寸')

  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.45)
  const tooltip = page.locator('.line-chart .gcs-chart-tooltip')
  await expect(tooltip).toBeVisible()

  const style = await tooltip.evaluate((el) => {
    const computed = getComputedStyle(el)
    return {
      radius: computed.borderRadius,
      shape: computed.getPropertyValue('corner-shape'),
    }
  })
  expect(style.radius).toBe('26px')
  expect(style.shape).toBe('superellipse(2)')
})

test('候选格原生 title 改为 GCS 圆角 tooltip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const weights = { inundation: 0.43, terrain: 0.085, land: 0.205, access: 0.11, demand: 0.17 }
  await page.route('**/nest-api/site-suitability/defaults', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 200,
        data: {
          weights,
          consistency: { lambdaMax: 5, ci: 0, cr: 0 },
          thresholds: {
            inundLowM: 0.5,
            inundHighM: 2,
            slopeBestDeg: 2,
            slopeWorstDeg: 15,
            portScaleM: 5000,
            roadScaleM: 3000,
          },
          minLandFrac: 0.5,
          maxLandFrac: 0.99,
          maxPortDistanceKm: 50,
          resolution: 0.02,
          source: 'e2e',
        },
      }),
    })
  )
  await page.route('**/nest-api/site-suitability/map**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 200,
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [108.6, 21.7] },
              properties: { id: 442372, score: 0.638 },
            },
          ],
          metadata: {
            count: 1,
            weights,
            weightsSource: 'e2e',
            kdeP99: 1,
            minLandFrac: 0.5,
            maxLandFrac: 0.99,
            maxPortDistanceKm: 50,
          },
        },
      }),
    })
  )
  await page.goto('/site-suitability', { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('candidate-total')).toContainText('共 1 格')
  const cell = page.locator('.cell-name').first()
  await expect(cell).toBeVisible()
  await expect(cell).not.toHaveAttribute('title')

  await cell.hover()
  const tooltip = page.locator('.gcs-cell-tooltip')
  await expect(tooltip).toBeVisible()
  const style = await tooltip.evaluate((el) => {
    const computed = getComputedStyle(el)
    return {
      radius: computed.borderRadius,
      shape: computed.getPropertyValue('corner-shape'),
      text: el.textContent?.trim(),
    }
  })
  expect(style.radius).toBe('26px')
  expect(style.shape).toBe('superellipse(2)')
  expect(style.text).toBe('格 #442372')
})

test('GCS toast 使用外层面板圆角', async ({ page }) => {
  await page.goto('/flood-analysis', { waitUntil: 'domcontentloaded' })
  const toast = page.locator('.GCS-toast').first()
  await expect(toast).toBeVisible({ timeout: 15_000 })

  const style = await toast.evaluate((el) => {
    const computed = getComputedStyle(el)
    return {
      radius: computed.borderRadius,
      shape: computed.getPropertyValue('corner-shape'),
    }
  })
  expect(style.radius).toBe('26px')
  expect(style.shape).toBe('superellipse(2)')
})
