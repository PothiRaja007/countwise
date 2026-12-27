// J24 (D12) - the interest coverage note on the debt form. It is informational only: it appears while the typed monthly payment is not
// above one month of interest on the typed principal (payment <= interest), it never blocks or changes a save, and it writes nothing.
// Seed 'debt': Education loan d1 (250,000 at 9.5%, pays 5,000: covered) + one closed debt.
import { test, expect } from '../support/fixtures.js'

async function fill(page, f) {
  const set = async (id, v) => { if (v !== undefined) await page.locator(`#${id}`).fill(v) }
  if (f.name !== undefined) await set('debt-name', f.name)
  if (f.kind) await page.locator('#debt-kind').selectOption(f.kind)
  await set('debt-asof', f.asOf); await set('debt-principal', f.principal); await set('debt-rate', f.rate); await set('debt-payment', f.payment)
}
const addBtn = (page) => page.getByRole('button', { name: 'Add debt', exact: true })
const note = (page) => page.getByTestId('debt-interest-warning')
// 120,000 at 12% a year: one month of interest is exactly 1,200.00
const BASE = { name: 'Gold loan', kind: 'term_loan', asOf: '2026-10-01', principal: '120000', rate: '12' }

test('J24: the note appears when the payment is below or equal to one month of interest, and not above it; it follows the typing', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await addBtn(page).click()
  await fill(page, BASE)
  await expect(note(page)).toHaveCount(0) // no payment typed yet
  await page.locator('#debt-payment').fill('1000')
  await expect(note(page)).toBeVisible()
  await expect(note(page)).toContainText('Your monthly payment (₹1,000.00) is not above the estimated monthly interest (₹1,200.00), so the principal may not go down.')
  await expect(note(page)).toContainText('This is a CountWise estimate on the principal only; your lender may calculate differently. You can still save.')
  await expect(note(page)).toHaveAttribute('role', 'status')
  await page.locator('#debt-payment').fill('1200') // equality still warns
  await expect(note(page)).toContainText('(₹1,200.00) is not above the estimated monthly interest (₹1,200.00)')
  await page.locator('#debt-payment').fill('1200.01')
  await expect(note(page)).toHaveCount(0)
  await page.locator('#debt-payment').fill('1199.99')
  await expect(note(page)).toBeVisible()
  // the other inputs move the line too
  await page.locator('#debt-payment').fill('1500')
  await expect(note(page)).toHaveCount(0)
  await page.locator('#debt-rate').fill('18') // interest is now 1,800.00
  await expect(note(page)).toContainText('(₹1,500.00) is not above the estimated monthly interest (₹1,800.00)')
  await page.locator('#debt-principal').fill('60000') // interest is now 900.00
  await expect(note(page)).toHaveCount(0)
  await app.noHorizontalScroll()
  expect(await app.writes()).toEqual([])
})

test('J24: no note for an interest-free debt, a blank or invalid payment; invalid input shows no number and no NaN', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await addBtn(page).click()
  await fill(page, { ...BASE, payment: '1' })
  await expect(note(page)).toBeVisible()
  for (const bad of ['', 'abc', '-5', '10.555', '0']) {
    await page.locator('#debt-payment').fill(bad)
    await expect(note(page)).toHaveCount(0)
  }
  await page.locator('#debt-payment').fill('1')
  await page.locator('#debt-rate').fill('abc')
  await expect(note(page)).toHaveCount(0)
  await page.locator('#debt-rate').fill('12'); await page.locator('#debt-principal').fill('')
  await expect(note(page)).toHaveCount(0)
  await page.locator('#debt-principal').fill('120000')
  await expect(note(page)).toBeVisible()
  await page.locator('#debt-kind').selectOption('interest_free') // the rate becomes 0
  await expect(page.locator('#debt-rate')).toHaveValue('0')
  await expect(note(page)).toHaveCount(0)
  await expect(page.getByRole('dialog')).not.toContainText(/NaN|Infinity|undefined/)
})

test('J24: a credit card gets the note too', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await addBtn(page).click()
  await fill(page, { name: 'Travel card', kind: 'credit_card', asOf: '2026-10-01', principal: '50000', rate: '36', payment: '1000' }) // interest 1,500.00
  await expect(note(page)).toContainText('(₹1,000.00) is not above the estimated monthly interest (₹1,500.00)')
  await page.locator('#debt-payment').fill('2000')
  await expect(note(page)).toHaveCount(0)
})

test('J24: saving with the note showing works, writes exactly what a normal save writes, and the saved card keeps its own existing note', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  const start = await app.counts(); const bal = await app.balance()
  await addBtn(page).click()
  await fill(page, { ...BASE, payment: '1000' })
  await expect(note(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save debt', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Save debt', exact: true }).click()
  const gold = page.getByTestId('debt-card').filter({ has: page.getByRole('heading', { name: 'Gold loan', exact: true }) })
  await expect(gold).toBeVisible()
  await expect(note(page)).toHaveCount(0) // the form is closed
  await expect.poll(async () => app.delta(start, await app.counts())).toEqual({ debts: 1 })
  expect(await app.writeTables()).toEqual(['debts:insert'])
  const row = (await app.rows('debts')).find((r) => r.name === 'Gold loan')
  expect(row).toMatchObject({ kind: 'term_loan', as_of_date: '2026-10-01', as_of_outstanding: 120000, annual_rate_pct: 12, monthly_payment: 1000, status: 'active', user_id: 'u1' })
  expect(await app.balance()).toBe(bal)
  await gold.getByTestId('debt-details').getByText('Details', { exact: true }).click()
  await expect(gold.getByTestId('debt-projection')).toContainText('This monthly payment does not cover a month of interest, so the principal would not go down.')
})

test('J24: editing: the note shows for the saved values, follows the change, and saving the edit still works with it showing', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await page.getByRole('button', { name: 'Edit debt' }).click()
  await expect(note(page)).toHaveCount(0) // 5,000 covers 1,979.17
  await page.locator('#debt-payment').fill('1979.17')
  await expect(note(page)).toContainText('(₹1,979.17) is not above the estimated monthly interest (₹1,979.17)')
  await page.locator('#debt-payment').fill('1979.18')
  await expect(note(page)).toHaveCount(0)
  await page.locator('#debt-payment').fill('1000')
  await expect(note(page)).toBeVisible()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByTestId('debt-card')).toContainText('Monthly payment: ₹1,000.00')
  expect(await app.writeTables()).toEqual(['debts:update']) // a payment change needs no confirmation, as before
  expect((await app.rows('debts')).find((r) => r.id === 'd1').monthly_payment).toBe(1000)
})

test('J24: editing an opening figure with the note showing still asks for the usual confirmation first', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await page.getByRole('button', { name: 'Edit debt' }).click()
  await page.locator('#debt-payment').fill('1000')
  await page.locator('#debt-principal').fill('240000')
  await expect(note(page)).toBeVisible()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByTestId('debt-confirm')).toContainText('This changes the starting point for every figure on this debt.')
  await expect(note(page)).toHaveCount(0) // the confirmation step replaces the form
  expect(await app.writes()).toEqual([])
  await page.getByRole('button', { name: 'Go back' }).click()
  await expect(page.locator('#debt-payment')).toHaveValue('1000') // the user's input is untouched
  await expect(note(page)).toBeVisible()
})

test('J24: a form with real errors still shows exactly those errors and saves nothing, whatever the note says', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await addBtn(page).click()
  await fill(page, { ...BASE, name: '', payment: '1000' })
  await expect(note(page)).toBeVisible()
  await page.getByRole('button', { name: 'Save debt', exact: true }).click()
  await expect(page.getByText('Give this debt a name.')).toBeVisible()
  await expect(note(page)).toBeVisible()
  expect(await app.writes()).toEqual([])
})

test('J24: the note fits the screen (no sideways scroll, dialog inside the viewport) with a long amount', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await addBtn(page).click()
  await fill(page, { ...BASE, principal: '99999999999', rate: '100', payment: '1' })
  await expect(note(page)).toContainText('is not above the estimated monthly interest')
  await app.noHorizontalScroll()
  const box = await page.getByRole('dialog').boundingBox()
  const vp = page.viewportSize()
  expect(box.x).toBeGreaterThanOrEqual(-1); expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1)
  const nb = await note(page).boundingBox()
  expect(nb.x + nb.width).toBeLessThanOrEqual(vp.width + 1)
})
