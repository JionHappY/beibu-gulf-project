import { expect, test } from '@playwright/test'

test('城市发展指数先显示骨架脉冲，数据到达后条形展开', async ({ page }) => {
  let release!: () => void
  const holdResponse = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/data/development-index.json', async (route) => {
    await holdResponse
    await route.continue()
  })

  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const skeleton = page.locator('.dev-loading')
  await expect(skeleton).toBeVisible()
  await expect(page.locator('.dev-skeleton-track')).toHaveCount(6)
  const skeletonAnimation = await page
    .locator('.dev-skeleton-track')
    .first()
    .evaluate((el) => getComputedStyle(el).animationName)
  expect(skeletonAnimation).toContain('dev-skeleton-pulse')

  release()
  await expect(skeleton).toHaveCount(0)
  const fills = page.locator('.dev-fill')
  await expect(fills).toHaveCount(6)
  const fillAnimation = await fills.first().evaluate((el) => getComputedStyle(el).animationName)
  expect(fillAnimation).toContain('dev-fill-in')
})
