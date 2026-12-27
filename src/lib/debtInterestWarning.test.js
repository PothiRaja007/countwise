// D12 - the interest coverage note on the debt form. Informational only: it must agree EXACTLY with the engine's own rule
// (buildSchedule 'payment-not-above-interest', planDebts 'minimum-below-interest'), never block or change anything, and never
// misreport bad input. Run: node src/lib/debtInterestWarning.test.js
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { interestCoverageCheck, validateDebtForm, EMPTY_FORM, KINDS, MAX_MONEY } from './debtForm.js'
import { buildSchedule, planDebts } from './debtEngine.js'
import { monthlyInterest } from './debtPlanner.js'

let passed = 0, failed = 0
function test(name, fn) {
  try { fn(); passed++; console.log(`  PASS  ${name}`) } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${String(e.message).split('\n').join('\n        ')}`) }
}

const form = (o) => ({ name: 'Loan', kind: 'term_loan', lender: '', asOfDate: '2026-10-01', principal: '120000', accruedInterest: '', ratePct: '12', monthlyPayment: '1200', remainingMonths: '', dueDay: '', ...o })
const warns = (o) => interestCoverageCheck(form(o)).warn
const rupees = (paise) => (paise / 100).toFixed(2)

test('W1: equality warns (payment equal to one month of interest: the principal does not go down)', () => {
  assert.equal(monthlyInterest(120000, 12), 1200)
  assert.equal(warns({ monthlyPayment: '1200' }), true)
  assert.equal(warns({ monthlyPayment: '1200.00' }), true)
})
test('W2: one paisa below warns, one paisa above does not', () => {
  assert.equal(warns({ monthlyPayment: '1199.99' }), true)
  assert.equal(warns({ monthlyPayment: '1200.01' }), false)
})
test("W3: the owner's Home Loan case warns with the planner's interest amount", () => {
  const r = interestCoverageCheck(form({ principal: '5000000', ratePct: '12.5', monthlyPayment: '37500' }))
  assert.deepEqual(r, { warn: true, principal: 5000000, ratePct: 12.5, payment: 37500 })
  assert.equal(monthlyInterest(r.principal, r.ratePct), 52083.33)
  assert.equal(warns({ principal: '5000000', ratePct: '12.5', monthlyPayment: '58596.05' }), false)
})
test('W4: it applies to every kind with a rate above 0, including a credit card', () => {
  assert.equal(warns({ kind: 'credit_card', principal: '50000', ratePct: '36', monthlyPayment: '1000' }), true) // interest 1500
  assert.equal(warns({ kind: 'credit_card', principal: '50000', ratePct: '36', monthlyPayment: '2000' }), false)
  assert.equal(warns({ kind: 'term_loan' }), true)
})
test('W5: no warning for an interest-free debt, a rate of 0, or a zero principal', () => {
  assert.equal(warns({ kind: 'interest_free', ratePct: '0', monthlyPayment: '1' }), false)
  assert.equal(warns({ kind: 'interest_free', ratePct: '12', monthlyPayment: '1' }), false) // invalid combination: the field error handles it
  assert.equal(warns({ ratePct: '0', monthlyPayment: '1' }), false)
  assert.equal(warns({ principal: '0' }), false)
})
test('W6: no warning when the payment is blank, zero or the other inputs are blank or invalid', () => {
  for (const o of [
    { monthlyPayment: '' }, { monthlyPayment: '0' }, { monthlyPayment: '  ' }, { monthlyPayment: 'abc' }, { monthlyPayment: '-5' }, { monthlyPayment: '10.555' }, { monthlyPayment: '1e3' },
    { principal: '' }, { principal: 'x' }, { principal: '-1' }, { principal: '1.234' },
    { ratePct: '' }, { ratePct: 'x' }, { ratePct: '-3' }, { ratePct: '100.01' }, { ratePct: '1.234' },
    { principal: String(MAX_MONEY + 1) }, { monthlyPayment: String(MAX_MONEY + 1) }, { kind: 'bogus' }, { kind: '' },
  ]) assert.equal(warns(o), false, JSON.stringify(o))
})
test('W7: never throws or returns NaN for missing, null or odd input', () => {
  for (const v of [undefined, null, {}, [], 'x', 5, { principal: null, ratePct: undefined, monthlyPayment: {} }, { principal: ['1'], ratePct: ['2'], monthlyPayment: ['3'] }]) {
    const r = interestCoverageCheck(v)
    assert.equal(typeof r.warn, 'boolean')
    for (const x of Object.values(r)) if (typeof x === 'number') assert.ok(Number.isFinite(x))
  }
  assert.deepEqual(interestCoverageCheck(), { warn: false })
})
test('W8: it does not change the values typed (the input object is left exactly as it was)', () => {
  const f = Object.freeze(form({ principal: '5000000', ratePct: '12.5', monthlyPayment: '37500' }))
  const before = JSON.stringify(f)
  interestCoverageCheck(f)
  assert.equal(JSON.stringify(f), before)
})
test('W9: whitespace around typed numbers is tolerated the same way validateDebtForm tolerates it', () => {
  assert.equal(warns({ principal: ' 120000 ', ratePct: ' 12 ', monthlyPayment: ' 1200 ' }), true)
})
test('W10: the warning never changes validation: the same values validate, with or without it', () => {
  for (const pay of ['1200', '1199.99', '1200.01', '1']) {
    const f = form({ monthlyPayment: pay })
    const res = validateDebtForm(f, '2026-10-15')
    assert.equal(res.ok, true, pay)
    assert.equal(res.values.monthly_payment, Number(pay))
  }
  assert.equal(warns({ monthlyPayment: '1' }), true)
  // and a form with real errors still reports exactly those errors, whatever the note says
  const bad = validateDebtForm(form({ monthlyPayment: '1', name: '' }), '2026-10-15')
  assert.equal(bad.ok, false); assert.deepEqual(Object.keys(bad.errors), ['name'])
})

// ----- agreement with the engine, at and around the boundary -----
const PRINCIPALS = ['0.01', '1', '10', '99.99', '1000.05', '12345.67', '250000', '1234567.89', '5000000']
const RATES = ['0.01', '0.5', '7.25', '9.5', '12', '12.5', '24', '36', '99.99', '100']
const OFFSETS = [-100, -2, -1, 0, 1, 2, 100] // paise around the exact interest

test('W11: the form warning agrees with buildSchedule, planDebts and monthlyInterest at the boundary (principals x rates x kinds x paise offsets)', () => {
  let cases = 0, warned = 0
  for (const kind of KINDS.map((k) => k.value).filter((k) => k !== 'interest_free')) {
    for (const pr of PRINCIPALS) {
      for (const rt of RATES) {
        const principal = Number(pr), rate = Number(rt)
        const interestPaise = Math.round(monthlyInterest(principal, rate) * 100)
        for (const off of OFFSETS) {
          const payPaise = interestPaise + off
          if (payPaise <= 0) continue
          const payText = rupees(payPaise)
          const label = `${kind} principal ${pr} rate ${rt} payment ${payText}`
          const formWarn = interestCoverageCheck(form({ kind, principal: pr, ratePct: rt, monthlyPayment: payText })).warn

          const sched = buildSchedule({ principal, annualRatePct: rate, payment: Number(payText) })
          assert.ok(sched.ok, label)
          const engineSchedule = sched.reason === 'payment-not-above-interest'

          const plan = planDebts({ debts: [{ id: 'a', name: 'A', balance: principal, annualRatePct: rate, minPayment: Number(payText) }], monthlyBudget: 1e9, strategy: 'none' })
          const enginePlan = plan.ok === false && plan.reason === 'minimum-below-interest'

          assert.equal(formWarn, engineSchedule, `form vs buildSchedule: ${label}`)
          assert.equal(formWarn, enginePlan, `form vs planDebts: ${label}`)
          assert.equal(formWarn, payPaise <= interestPaise, `form vs monthlyInterest: ${label}`)
          cases++; if (formWarn) warned++
        }
      }
    }
  }
  assert.ok(cases > 1000, `cases ${cases}`)
  assert.ok(warned > 0 && warned < cases, 'both outcomes were exercised')
})
test('W12: every warned case really is refused by the engine and every non-warned case is accepted by both (spot check on the owner figures)', () => {
  for (const [pay, want] of [['52083.32', true], ['52083.33', true], ['52083.34', false]]) {
    const f = form({ principal: '5000000', ratePct: '12.5', monthlyPayment: pay })
    assert.equal(interestCoverageCheck(f).warn, want, pay)
    const sc = buildSchedule({ principal: 5000000, annualRatePct: 12.5, payment: Number(pay) })
    assert.equal(sc.reason === 'payment-not-above-interest', want, pay)
  }
})

// ----- source guards: the note cannot block, write or change anything -----
const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => readFileSync(path.join(src, f), 'utf8').replace(/\r\n/g, '\n') // a Windows checkout has CRLF line endings
const strip = (c) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
const modal = strip(read('components/debts/DebtFormModal.jsx'))
const fnBody = (code, name) => { const i = code.indexOf(`const ${name} = async`); assert.ok(i > -1, name); return code.slice(i, code.indexOf('\n  }\n', i)) }

test('W13: the save path does not read the warning (handleSave, handleConfirm and write never mention it)', () => {
  for (const fn of ['handleSave', 'handleConfirm', 'write']) {
    const body = fnBody(modal, fn)
    assert.ok(!/coverage|interestCoverageCheck|debt-interest-warning/.test(body), `${fn} reads the note`)
  }
})
test('W14: the note is rendered only as a status message, never as an error, and the Save button is not tied to it', () => {
  assert.match(modal, /data-testid="debt-interest-warning" role="status"/)
  assert.ok(!/disabled=\{[^}]*coverage/.test(modal), 'a button is disabled by the note')
  assert.ok(!/setErrors\([^)]*coverage|setFormError\([^)]*coverage/.test(modal), 'the note sets an error')
})
test('W15: the form still adds no write of its own (the modal only calls onSubmit) and no new database, network or storage use', () => {
  for (const re of [/\.from\s*\(/, /\.(insert|update|upsert|delete|rpc)\s*\(/, /\bfetch\s*\(/, /localStorage|sessionStorage|indexedDB/, /supabase/i, /useEffect\s*\(/]) assert.ok(!re.test(modal), String(re))
})
test('W16: the wording says estimate, names the principal-only basis, says the user can still save, and uses no advice words', () => {
  const text = modal.slice(modal.indexOf('data-testid="debt-interest-warning"'), modal.indexOf('</p>', modal.indexOf('data-testid="debt-interest-warning"')))
  assert.match(text, /not above the estimated monthly interest/)
  assert.match(text, /CountWise estimate on the principal only/)
  assert.match(text, /your lender may calculate differently/)
  assert.match(text, /You can still save/)
  assert.ok(!/\b(should|must|recommend|advise|advice|ought|need to)\b/i.test(text), 'advice wording')
})
test('W17: the modal does not import the engine and debtForm does not import the planner (no import cycle)', () => {
  assert.ok(!/debtEngine/.test(modal))
  assert.ok(!/debtPlanner/.test(strip(read('lib/debtForm.js'))))
})

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
