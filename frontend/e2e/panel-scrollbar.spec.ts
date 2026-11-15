import { expect, test } from '@playwright/test'

test('面板内滚动容器不显示滚动条', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const panel = page.locator('.GCS-panel').first()
  await expect(panel).toBeVisible()

  const measured = await panel.evaluate((root) => {
    const probe = document.createElement('div')
    probe.style.height = '40px'
    probe.style.overflowY = 'scroll'
    probe.innerHTML = '<div style="height:200px"></div>'
    root.append(probe)

    const style = getComputedStyle(probe)
    const result = {
      scrollbarWidth: style.scrollbarWidth,
      overflowY: style.overflowY,
    }
    probe.remove()
    return result
  })

  // 删掉 .GCS-panel * 的 scrollbar-width:none 后，firefox 口径会退回 auto
  expect(measured.scrollbarWidth).toBe('none')
  expect(measured.overflowY).toBe('scroll')
})

test('移动控制台外层滚动区不显示滚动条', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/site-suitability', { waitUntil: 'domcontentloaded' })
  const consoleBody = page.locator('.console-body')
  await expect(consoleBody).toBeVisible()

  const measured = await consoleBody.evaluate((el) => {
    const style = getComputedStyle(el)
    return { scrollbarWidth: style.scrollbarWidth, overflowY: style.overflowY }
  })

  expect(measured.scrollbarWidth).toBe('none')
  expect(measured.overflowY).toBe('auto')
})
