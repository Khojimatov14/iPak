import { expect, test } from '@playwright/test'
test('simple package actions replace command reviews completely', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message))
  await page.goto('/')
  await expect(page.locator('.package-tile')).toHaveCount(12)
  await expect(page.getByText('Design preview', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: /Review install|Confirm install|Copy command/ })).toHaveCount(0)
  await expect(page.locator('pre,code')).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Search packages' }).fill('docker')
  await expect(page.locator('.package-tile')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Install Docker', exact: true })).toBeDisabled()
  await page.getByRole('textbox', { name: 'Search packages' }).fill('no-package-exists')
  await expect(page.getByRole('heading', { name: 'Nothing here just yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.locator('.package-tile')).toHaveCount(12)
  expect(errors).toEqual([])
})
test('list rows are compact at both desktop breakpoints', async ({ page }) => {
  await page.goto('/'); await expect(page.locator('.package-tile')).toHaveCount(12)
  await page.getByRole('button', { name: 'List view', exact: true }).click()
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    const result = await page.locator('.package-tile').evaluateAll(nodes => ({ heights: nodes.map(n => n.getBoundingClientRect().height), overflow: document.documentElement.scrollWidth > window.innerWidth }))
    expect(Math.max(...result.heights)).toBeLessThanOrEqual(96); expect(result.overflow).toBe(false)
  }
})
test('installed and updates screens show actual state rather than guessed update actions', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('navigation').getByRole('button', { name: 'Installed', exact: true }).click()
  await expect(page.locator('.package-tile')).toHaveCount(6)
  await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(6)
  await expect(page.getByRole('button', { name: /^Update / })).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: 'Updates', exact: true }).click()
  await expect(page.getByText('No updates were reported by the checked managers.')).toBeVisible()
})
test('appearance settings persist and pinned tools stay compact', async ({ page }) => {
  await page.goto('/'); await expect(page.locator('.package-tile')).toHaveCount(12)
  await page.getByRole('button', { name: 'Pin Node.js', exact: true }).click()
  await page.getByRole('button', { name: 'Pinned packages', exact: true }).click()
  await expect(page.locator('.package-tile')).toHaveCount(1)
  await page.getByRole('button', { name: 'Open settings' }).click()
  await page.getByRole('button', { name: 'Daylight', exact: true }).click()
  await page.getByRole('switch', { name: 'Compact layout' }).click()
  await page.getByRole('button', { name: 'Close panel' }).click(); await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('.app-shell')).toHaveClass(/is-compact/)
})

test('pinned filter persists favorites without a separate navigation page', async ({ page }) => {
  await page.goto('/'); await expect(page.locator('.package-tile')).toHaveCount(12)
  await page.getByRole('button', { name: 'List view', exact: true }).click()
  await page.getByRole('button', { name: 'Pin Node.js', exact: true }).click()
  await page.getByRole('textbox', { name: 'Search packages' }).fill('docker')
  await expect(page.locator('.package-tile')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear search', exact: true }).click()
  await page.getByRole('button', { name: 'Pinned packages', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Node.js', exact: true })).toBeVisible()
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Pinned', exact: true })).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: 'Pinned packages', exact: true }).click()
  await expect(page.locator('.package-tile')).toHaveCount(1)
  await page.getByRole('button', { name: 'Unpin Node.js', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Nothing here just yet', exact: true })).toBeVisible()
})

test('Discover artwork stays on the right at desktop sizes', async ({ page }) => {
  await page.goto('/')
  for (const width of [1440, 1200]) {
    await page.setViewportSize({ width, height: 960 })
    const boxes = await page.locator('.compact-hero').evaluate(el => { const copy = el.querySelector('.hero-copy')!.getBoundingClientRect(); const art = el.querySelector('.hero-tool-art')!.getBoundingClientRect(); return { copyRight: copy.right, artLeft: art.left, artRight: art.right, viewport: innerWidth } })
    expect(boxes.artLeft).toBeGreaterThanOrEqual(boxes.copyRight)
    expect(boxes.artRight).toBeLessThanOrEqual(boxes.viewport)
  }
})

test('Discover pages contain twelve tools and reset after searching', async ({ page }) => {
  await page.goto('/'); await expect(page.locator('.package-tile')).toHaveCount(12)
  await expect(page.getByRole('navigation', { name: 'Package pagination' })).toBeVisible()
  const first = await page.locator('.package-tile h3').allTextContents()
  await page.getByRole('button', { name: 'Next package page', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Package page 2', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('.package-tile')).toHaveCount(12)
  const second = await page.locator('.package-tile h3').allTextContents()
  expect(second.some(name => first.includes(name))).toBe(false)
  await page.getByRole('textbox', { name: 'Search packages' }).fill('docker')
  await expect(page.locator('.package-tile')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear search', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Package page 1', exact: true })).toHaveAttribute('aria-current', 'page')
})

test('brand icon stays square and the removed workspace switch stays absent', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.workspace-switch')).toHaveCount(0)
  await expect(page.locator('.brand .logo-symbol')).toBeVisible()
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 960 })
    const icons = await page.locator('.brand .logo-symbol').evaluateAll(nodes => nodes.map(n => { const r = n.getBoundingClientRect(); return { width: r.width, height: r.height } }))
    expect(icons).toHaveLength(1)
    for (const icon of icons) { expect(Math.abs(icon.width - icon.height)).toBeLessThanOrEqual(1); expect(icon.width).toBeGreaterThanOrEqual(30) }
  }
})

test('Uzbek switches the workspace immediately and persists across reloads', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open settings', exact: true }).click()
  await page.getByLabel('Language', { exact: true }).selectOption('uz')
  await expect(page.locator('html')).toHaveAttribute('lang', 'uz')
  await expect(page.getByRole('button', { name: 'Muammo haqida xabar beriş', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Oynani yopiş', exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Asosiy menyu' }).getByRole('button', { name: 'Örnatilgan', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Barça paketlar' })).toBeVisible()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'uz')
  await page.getByRole('button', { name: 'Sozlamalarni oçiş', exact: true }).click()
  await page.getByLabel('Til', { exact: true }).selectOption('en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('button', { name: 'Report a problem', exact: true })).toBeVisible()
})

test('Uzbek long labels fit compact list and settings in light and dark themes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ipak-preferences', JSON.stringify({ theme: 'dark', compact: true, reduceMotion: true, language: 'uz' })))
  await page.goto('/')
  await page.getByRole('button', { name: 'Röyxat körinişi', exact: true }).click()
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  }
  await page.getByRole('button', { name: 'Sozlamalarni oçiş', exact: true }).click()
  for (const theme of ['Kunduzgi', 'Tungi']) {
    await page.getByRole('button', { name: theme, exact: true }).click()
    await expect(page.getByLabel('Til', { exact: true })).toBeVisible()
    const bounds = await page.getByRole('dialog').boundingBox()
    expect(bounds!.height).toBeLessThanOrEqual(900)
  }
})
