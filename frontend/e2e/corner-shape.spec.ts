import { expect, test } from '@playwright/test'

test('连续曲率圆角：矩形保留 18px，圆形保持标准圆角', async ({ page }) => {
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
  expect(measured.panelRadius).toBe('18px')
  expect(measured.panelShape).toBe('superellipse(2)')
  expect(measured.spinnerRadius).toBe('50%')
  expect(measured.spinnerShape).toBe('superellipse(1)')
})
