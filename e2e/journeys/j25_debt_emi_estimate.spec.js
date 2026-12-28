// J25 (D13) - the EMI estimate on the debt form. Display only: it shows an estimated EMI from the form's own principal, rate and months
// (loan and interest-free only), and only the "Use this EMI" button copies it into the Monthly payment field. It never saves or writes anything.
// Seed 'debt': Education loan d1 (250,000 at 9.5%, pays 5,000, 60 months) + one closed debt.
import { test, expect } from '../support/fixtures.js'

async function fill(page, f) {
  const set = async (id, v) => { if (v !== undefined) await page.locator(`#${id}`).fill(v) }
  if (f.name !== undefined) await set('debt-name', f.name)
  if (f.kind) await page.locator('#debt-kind').selectOption(f.kind)
  await set('debt-asof', f.asOf); await set('debt-principal', f.principal); await set('debt-rate', f.rate); await set('debt-payment', f.payment); await set('debt-months', f.months)
}
const addBtn = (page) => page.getByRole('button', { name: 'Add debt', exact: true })
const line = (page) => page.getByTestId('debt-emi-estimate')
const useBtn = (page) => page.getByTestId('debt-use-emi')
const BASE = { name: 'Gold loan', kind: 'term_loan', asOf: '2026-10-01', principal: '120000', rate: '12' }

test('J25: the line appears once principal, rate and months are valid, follows the typing, and does not fill the payment by itself', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await addBtn(page).click()
  await fill(page, BASE)
  await expect(line(page)).toHaveCount(0) // no months yet
  await page.locator('#debt-months').fill('12')
  await expect(line(page)).toBeVisible()
  await expect(line(page)).toContainText('Estimated EMI for the principal, rate and months above: ₹10,661.85 a month.')
  await expect(line(page)).toContainText("Based on the principal only; unpaid interest is not included. This is a CountWise estimate; your lender's EMI may differ.")
  await expect(line(page)).toHaveAttribute('role', 'status')
  await expect(page.locator('#debt-payment')).toHaveValue('') // never filled automatically
  await page.locator('#debt-months').fill('24')
  await expect(line(page)).toContainText('₹5,648.82 a month')
  await page.locator('#debt-rate').fill('0') // a rate of 0: principal / months
  await expect(line(page)).toContainText('₹5,000.00 a month')
  await page.locator('#debt-rate').fill('12')
  await page.locator('#debt-principal').fill('')
  await expect(line(page)).toHaveCount(0)
  await expect(page.locator('#debt-payment')).toHaveValue('')
  await app.noHorizontalScroll()
  expect(await app.writes()).toEqual([])
})

test('J25: "Use this EMI" fills only the Monthly payment field, once, on click; typing afterwards is never overwritten', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await addBtn(page).click()
  await fill(page, { ...BASE, months: '12', payment: '999' })
  await expect(useBtn(page)).toBeVisible()
  await useBtn(page).click()
  await expect(page.locator('#debt-payment')).toHaveValue('10661.85')
  for (const [id, v] of [['debt-name', 'Gold loan'], ['debt-principal', '120000'], ['debt-rate', '12'], ['debt-months', '12'], ['debt-asof', '2026-10-01']]) await expect(page.locator(`#${id}`)).toHaveValue(v)
  await expect(line(page)).toBeVisible()
  await expect(useBtn(page)).toHaveCount(0) // the payment already equals the EMI
  await page.locator('#debt-months').fill('24') // the estimate moves, the typed payment stays
  await expect(line(page)).toContainText('₹5,648.82 a month')
  await expect(page.locator('#debt-payment')).toHaveValue('10661.85')
  await expect(useBtn(page)).toBeVisible()
  await page.locator('#debt-payment').fill('7000') // the user edits it: still not overwritten
  await expect(page.locator('#debt-payment')).toHaveValue('7000')
  await page.locator('#debt-rate').fill('11')
  await expect(page.locator('#debt-payment')).toHaveValue('7000')
  expect(await app.writes()).toEqual([])
})

test('J25: invalid or missing input hides the line (no NaN, no zero); a credit card never shows it; interest-free uses rate 0', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await addBtn(page).click()
  await fill(page, { ...BASE, months: '12' })
  await expect(line(page)).toBeVisible()
  for (const bad of ['', '0', '601', '1.5', 'abc', '-3']) {
    await page.locator('#debt-months').fill(bad)
    await expect(line(page)).toHaveCount(0)
  }
  await page.locator('#debt-months').fill('12')
  await page.locator('#debt-rate').fill('abc'); await expect(line(page)).toHaveCount(0)
  await page.locator('#debt-rate').fill('100.01'); await expect(line(page)).toHaveCount(0)
  await page.locator('#debt-rate').fill('12'); await expect(line(page)).toBeVisible()
  await page.locator('#debt-principal').fill('0'); await expect(line(page)).toHaveCount(0)
  await page.locator('#debt-principal').fill('0.01'); await expect(line(page)).toHaveCount(0) // a payment of 0.00 is not valid
  await page.locator('#debt-principal').fill('120000')
  await page.locator('#debt-kind').selectOption('credit_card')
  await expect(line(page)).toHaveCount(0)
  await page.locator('#debt-kind').selectOption('interest_free')
  await expect(page.locator('#debt-rate')).toHaveValue('0')
  await expect(line(page)).toContainText('₹10,000.00 a month')
  await expect(page.getByRole('dialog')).not.toContainText(/NaN|Infinity|undefined/)
  expect(await app.writes()).toEqual([])
})

test('J25: Cancel after "Use this EMI" saves nothing', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  const start = await app.counts(); const bal = await app.balance()
  await addBtn(page).click()
  await fill(page, { ...BASE, months: '12' })
  await useBtn(page).click()
  await expect(page.locator('#debt-payment')).toHaveValue('10661.85')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await app.writes()).toEqual([])
  expect(app.delta(start, await app.counts())).toEqual({})
  expect(await app.balance()).toBe(bal)
})

test('J25: saving after "Use this EMI" writes exactly what a normal save writes, with the EMI as the monthly payment; the card agrees', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  const start = await app.counts(); const bal = await app.balance()
  await addBtn(page).click()
  await fill(page, { ...BASE, months: '12' })
  await useBtn(page).click()
  await page.getByRole('button', { name: 'Save debt', exact: true }).click()
  const gold = page.getByTestId('debt-card').filter({ has: page.getByRole('heading', { name: 'Gold loan', exact: true }) })
  await expect(gold).toBeVisible()
  await expect.poll(async () => app.delta(start, await app.counts())).toEqual({ debts: 1 })
  expect(await app.writeTables()).toEqual(['debts:insert'])
  const row = (await app.rows('debts')).find((r) => r.name === 'Gold loan')
  expect(row).toMatchObject({ kind: 'term_loan', as_of_outstanding: 120000, annual_rate_pct: 12, monthly_payment: 10661.85, remaining_months: 12, status: 'active', user_id: 'u1' })
  expect(await app.balance()).toBe(bal)
  await expect(gold).toContainText('Monthly payment: ₹10,661.85')
  await gold.getByTestId('debt-details').getByText('Details', { exact: true }).click()
  await expect(gold.getByTestId('debt-projection')).toContainText('₹10,661.85') // the saved card computes the same EMI
})

test('J25: editing: the estimate shows for the saved figures; Use this EMI then Save changes updates only the payment; no confirmation is needed', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await page.getByRole('button', { name: 'Edit debt' }).click()
  await expect(line(page)).toContainText('₹5,250.47 a month') // 250,000 at 9.5% over 60 months
  await useBtn(page).click()
  await expect(page.locator('#debt-payment')).toHaveValue('5250.47')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByTestId('debt-confirm')).toHaveCount(0)
  await expect(page.getByTestId('debt-card')).toContainText('Monthly payment: ₹5,250.47')
  expect(await app.writeTables()).toEqual(['debts:update'])
  const d1 = (await app.rows('debts')).find((r) => r.id === 'd1')
  expect(d1).toMatchObject({ monthly_payment: 5250.47, as_of_outstanding: 250000, annual_rate_pct: 9.5, remaining_months: 60 })
})

test('J25: it works alongside the D12 note and the usual form errors; neither is affected', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await addBtn(page).click()
  await fill(page, { ...BASE, months: '12', payment: '1000' })
  await expect(line(page)).toBeVisible()
  await expect(page.getByTestId('debt-interest-warning')).toBeVisible()
  await useBtn(page).click() // the EMI is above the interest, so the D12 note goes away
  await expect(page.getByTestId('debt-interest-warning')).toHaveCount(0)
  await page.locator('#debt-name').fill('')
  await page.getByRole('button', { name: 'Save debt', exact: true }).click()
  await expect(page.getByText('Give this debt a name.')).toBeVisible()
  await expect(line(page)).toBeVisible()
  expect(await app.writes()).toEqual([])
})

test('J25: the line and button fit the screen (no sideways scroll) with the largest amounts', async ({ app, page }) => {
  await app.open('/debts', 'debt')
  await addBtn(page).click()
  await fill(page, { ...BASE, principal: '99999999999', rate: '12', months: '600' })
  await expect(line(page)).toContainText('a month')
  await expect(useBtn(page)).toBeVisible()
  await app.noHorizontalScroll()
  const vp = page.viewportSize()
  for (const el of [page.getByRole('dialog'), line(page), useBtn(page)]) {
    const b = await el.boundingBox()
    expect(b.x).toBeGreaterThanOrEqual(-1); expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 1)
  }
})
