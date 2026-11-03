// J23 (D10 audit) - long names and huge amounts must never push the Debt Module sideways or be cut off, on narrow screens.
// Found during the D10 closing audit: a long unbroken lender name and the Planner's refusal message (which names a debt)
// did not wrap, and cards in the two-column desktop grid clipped long debt names with "...". Both are fixed in D10.1.
// Runs on all four projects (light and dark); each test sets its own viewport width.
import { test, expect } from '../support/fixtures.js'

const LONG = 'Averyveryveryverylongloannamewithoutanyspacesatall0123456789'
const LONG_WORDS = 'A very long loan name with spaces that keeps going and going for quite a while to test wrapping'
const SEED = 'debtlinked+debtplan+debtind'

async function sidewaysScroll(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
}
async function clippedHeadings(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid=debt-card] h3')].filter((h) => h.scrollWidth > h.clientWidth + 1).map((h) => h.textContent))
}
async function reload(app, page) {
  await app.go('/transactions')
  await expect(page.getByPlaceholder('Search description...').first()).toBeVisible()
  await app.go('/debts')
}

for (const w of [320, 390, 1024]) {
  test(`J23: ${w}px: a long unbroken name and lender and a huge amount: nothing scrolls sideways or is cut off, on Active, Closed and Planner`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: 800 })
    await app.open('/debts', SEED)
    await page.evaluate((a) => window.__e2e.mutate('debts', 'd1', { name: a, lender: a, as_of_outstanding: 99999999999.99 }), LONG)
    await reload(app, page)
    await expect(page.getByTestId('debt-card').first()).toBeVisible()
    expect(await sidewaysScroll(page), 'Active').toBeLessThanOrEqual(0)
    expect(await clippedHeadings(page), 'Active names cut off').toEqual([])
    await page.getByRole('button', { name: 'Closed', exact: true }).click()
    expect(await sidewaysScroll(page), 'Closed').toBeLessThanOrEqual(0)
    await page.getByRole('button', { name: 'Planner', exact: true }).click()
    await page.getByTestId('planner-budget').fill('13500')
    await expect(page.getByTestId('planner')).toBeVisible()
    expect(await sidewaysScroll(page), 'Planner (the refusal message names the debt)').toBeLessThanOrEqual(0)
    expect(await app.writes()).toEqual([])
  })

  test(`J23: ${w}px: a long name with spaces wraps instead of being cut, and the Planner switcher stays inside the screen`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: 800 })
    await app.open('/debts', SEED)
    await page.evaluate((b) => window.__e2e.mutate('debts', 'd3', { name: b, lender: b }), LONG_WORDS)
    await reload(app, page)
    expect(await clippedHeadings(page), 'Active names cut off').toEqual([])
    await expect(page.getByRole('heading', { name: LONG_WORDS, exact: true })).toBeVisible() // the whole name is on the page
    expect(await sidewaysScroll(page), 'Active').toBeLessThanOrEqual(0)
    await page.getByRole('button', { name: 'Planner', exact: true }).click()
    await page.getByTestId('planner-budget').fill('13500')
    for (const k of ['baseline', 'avalanche', 'snowball']) {
      await page.getByTestId(`planner-pick-${k}`).click()
      expect(await sidewaysScroll(page), `Planner ${k}`).toBeLessThanOrEqual(0)
    }
    expect(await app.writes()).toEqual([])
  })
}
