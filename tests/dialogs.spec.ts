import { expect, test } from '@playwright/test'
for (const theme of ['dark', 'light']) for (const kind of ['store', 'update', 'settings']) {
  test(`${kind} confirmation is visible and usable in ${theme}`, async ({ page }) => {
    await page.addInitScript(() => { Object.assign(window, { __TAURI_INTERNALS__: {} }) })
    await page.goto(`/tests/fixtures/dialogs.html?kind=${kind}&theme=${theme}`)
    if (kind === 'settings') await page.getByRole('button', { name: 'Review and enable Microsoft Store' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    const dialog = page.getByRole('dialog')
    for (const size of [{width:1440,height:900},{width:1024,height:600},{width:390,height:600}]) {
      await page.setViewportSize(size)
      await expect(dialog).toBeVisible()
      const box = await dialog.boundingBox()
      expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.y).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(size.width)
      expect(box!.y + box!.height).toBeLessThanOrEqual(size.height)
      expect(Math.abs(box!.x + box!.width / 2 - size.width / 2)).toBeLessThan(2)
      expect(Math.abs(box!.y + box!.height / 2 - size.height / 2)).toBeLessThan(2)
      const action = dialog.getByRole('button', {name:kind === 'update' ? 'Install and restart iPak' : 'Continue with WinGet only',exact:true})
      await action.scrollIntoViewIfNeeded()
      await action.click({trial:true})
      expect(await dialog.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(false)
    }
    await dialog.getByRole('button',{name:kind === 'update' ? 'Later' : 'Continue with WinGet only',exact:true}).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.dialog-overlay')).toHaveCount(0)
  })
}
