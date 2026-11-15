import { expect, test } from '@playwright/test'

test('DEM 参考入口在控制面板并驱动右下二级控制台', async ({ page }) => {
  await page.goto('/flood-analysis', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('[data-testid="dem-ref-entry"]')).toHaveCount(0)

  await page.getByRole('button', { name: '海洋 DEM 参考' }).click()
  await expect(page.locator('[data-testid="ocean-dem-panel"]')).toBeVisible()

  await page.getByRole('button', { name: '陆地 DEM 参考' }).click()
  await expect(page.locator('[data-testid="land-dem-panel"]')).toBeVisible()
  await expect(page.locator('[data-testid="land-dem-panel"]')).toContainText('EGM96 正高')
})
