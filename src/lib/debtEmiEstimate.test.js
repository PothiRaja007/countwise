// D13 - the EMI estimate on the debt form. Display only: it must agree EXACTLY with the engine's computeEmi and with the saved card's EMI
// (debtView), always produce a value the form itself accepts, and never read or write anything. Run: node src/lib/debtEmiEstimate.test.js
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { emiEstimate, validateDebtForm, debtView, EMPTY_FORM, MAX_MONEY } from './debtForm.js'
import { computeEmi, buildSchedule } from './debtEngine.js'

let passed = 0, failed = 0
function test(name, fn) {
  try { fn(); passed++; console.log(`  PASS  ${name}`) } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${String(e.message).split('\n').join('\n        ')}`) }
}

const form = (o) => ({ name: 'Loan', kind: 'term_loan', lender: '', asOfDate: '2026-10-01', principal: '100000', accruedInterest: '', ratePct: '12', monthlyPayment: '', remainingMonths: '12', dueDay: '', ...o })
const est = (o) => emiEstimate(form(o))

// Independent exact reference: all-integer (BigInt) arithmetic, no floating point. Rates have at most 2 decimals.
// EMI (paise) = round-half-up( P * r * f / (f - 1) ), r = rate/1200, f = (1 + r)^n.
function exactEmiPaise(principalText, rateText, months) {
  const toPaise = (t) => { const [a, b = ''] = t.split('.'); return BigInt(a) * 100n + BigInt((b + '00').slice(0, 2)) }
  const P = toPaise(principalText), ra = toPaise(rateText) // rate in hundredths of a percent
  const n = BigInt(months)
  if (ra === 0n) return { p: (2n * P + n) / (2n * n), tie: (2n * P) % (2n * n) === n }
  const D0 = 120000n, N0 = 120000n + ra
  const N = N0 ** n, D = D0 ** n
  const num = P * ra * N, den = D0 * (N - D)
  return { p: (2n * num + den) / (2n * den), tie: (2n * num) % (2n * den) === den }
}
const paiseText = (p) => `${p / 100n}.${String(p % 100n).padStart(2, '0')}`

test('E1: engine reference values (the same figures the engine tests use)', () => {
  assert.equal(est({ principal: '100000', ratePct: '12', remainingMonths: '12' }).text, '8884.88')
  assert.equal(est({ principal: '500000', ratePct: '9', remainingMonths: '60' }).text, '10379.18')
  assert.equal(est({ principal: '1000000', ratePct: '8.5', remainingMonths: '240' }).text, '8678.23')
  assert.equal(est({ kind: 'interest_free', principal: '50000', ratePct: '', remainingMonths: '10' }).text, '5000.00')
})
test("E2: the owner's Home Loan (50,00,000 at 12.5% over 212 months) is 58,596.05", () => {
  const r = est({ principal: '5000000', ratePct: '12.5', remainingMonths: '212' })
  assert.equal(r.show, true); assert.equal(r.emi, 58596.05); assert.equal(r.text, '58596.05')
})
test('E3: it equals the exact integer reference (BigInt, no floating point) over a wide grid; the only allowed difference is 1 paisa at an exact half-paisa tie', () => {
  let n = 0, ties = 0
  for (const p of ['1000', '12345.67', '99999.99', '250000', '5000000', '123456789.01'])
    for (const r of ['0', '0.01', '1', '7.25', '9.5', '12.5', '18', '36', '99.99', '100'])
      for (const m of [1, 2, 3, 12, 24, 60, 120, 212, 360, 599, 600]) {
        const got = est({ principal: p, ratePct: r, remainingMonths: String(m) })
        assert.equal(got.show, true, `${p}/${r}/${m}`)
        const x = exactEmiPaise(p, r, m)
        if (got.text !== paiseText(x.p)) { // the engine rounds in floating point, so an exact tie can fall on the other side
          assert.ok(x.tie, `${p} at ${r}% over ${m}: ${got.text} vs ${paiseText(x.p)} is not a tie`)
          assert.equal(Math.abs(Math.round(got.emi * 100) - Number(x.p)), 1)
          ties++
        }
        n++
      }
  assert.equal(n, 660); assert.ok(ties <= 2, `${ties} tie cases`)
})
test('E4: it equals computeEmi exactly (same call, same number) and the saved card EMI for the same figures', () => {
  for (const [p, r, m] of [['100000', '12', 12], ['5000000', '12.5', 212], ['25000.5', '0', 7], ['777.77', '33.33', 45]]) {
    const e = computeEmi({ principal: Number(p), annualRatePct: Number(r), months: m })
    const got = est({ principal: p, ratePct: r, remainingMonths: String(m) })
    assert.equal(got.emi, e.emi)
    const view = debtView({ kind: 'term_loan', as_of_outstanding: p, as_of_accrued_interest: '0', annual_rate_pct: r, remaining_months: m, monthly_payment: null })
    assert.equal(got.emi, view.emi, 'form and saved card disagree')
  }
})
test('E5: the text is always a value the form accepts (validateDebtForm round trip), for every grid case', () => {
  let n = 0
  for (const p of ['0.01', '0.5', '1', '10', '1000', '12345.67', '99999999999.99'])
    for (const r of ['0', '0.01', '12', '100'])
      for (const m of [1, 3, 12, 212, 600]) {
        const g = est({ principal: p, ratePct: r, remainingMonths: String(m) })
        if (!g.show) continue
        const v = validateDebtForm(form({ principal: p, ratePct: r, remainingMonths: String(m), monthlyPayment: g.text }))
        assert.equal(v.ok, true, `${p}/${r}/${m}: ${JSON.stringify(v.errors)}`)
        assert.equal(v.values.monthly_payment, Number(g.text))
        n++
      }
  assert.ok(n > 100)
})
test('E6: hidden for a credit card, an unknown kind and a blank kind', () => {
  for (const kind of ['credit_card', 'bogus', '']) assert.deepEqual(est({ kind }), { show: false })
})
test('E7: hidden when any of principal, rate (loan) or months is blank or invalid', () => {
  for (const o of [
    { principal: '' }, { principal: 'x' }, { principal: '0' }, { principal: '0.00' }, { principal: '-1' }, { principal: '1.234' }, { principal: '1e3' }, { principal: String(MAX_MONEY + 1) },
    { ratePct: '' }, { ratePct: 'x' }, { ratePct: '-3' }, { ratePct: '100.01' }, { ratePct: '1.234' },
    { remainingMonths: '' }, { remainingMonths: '0' }, { remainingMonths: '601' }, { remainingMonths: '1.5' }, { remainingMonths: '-2' }, { remainingMonths: 'abc' }, { remainingMonths: '1e2' },
  ]) assert.deepEqual(est(o), { show: false }, JSON.stringify(o))
})
test('E8: boundaries: 1 and 600 months, rate 0 and 100, the largest principal, none give NaN or Infinity', () => {
  for (const o of [{ remainingMonths: '1' }, { remainingMonths: '600' }, { ratePct: '0' }, { ratePct: '100' }, { principal: String(MAX_MONEY) }, { principal: '0.01' }]) {
    const r = est(o)
    if (r.show) { assert.ok(Number.isFinite(r.emi) && r.emi > 0); assert.ok(!/NaN|Infinity|e/.test(r.text), r.text) }
  }
  assert.equal(est({ principal: '100000', ratePct: '12', remainingMonths: '1' }).text, '101000.00')
  // an EMI above the largest amount the form accepts is hidden, so "Use this EMI" can never fill an invalid payment
  assert.deepEqual(est({ principal: String(MAX_MONEY), ratePct: '100', remainingMonths: '1' }), { show: false })
})
test('E9: an EMI that rounds to 0.00 is hidden (a payment of 0 is not valid), never shown', () => {
  let hidden = 0
  for (const p of ['0.01', '0.5', '1']) for (const m of ['600', '360', '12']) {
    const e = computeEmi({ principal: Number(p), annualRatePct: 0, months: Number(m) })
    const g = est({ principal: p, ratePct: '0', remainingMonths: m })
    if (e.ok && e.emi <= 0) { assert.deepEqual(g, { show: false }); hidden++ } else assert.ok(g.show && g.emi > 0)
  }
  assert.ok(hidden > 0, 'expected at least one tiny case')
})
test('E10: an interest-free debt always uses rate 0, whatever the rate field holds', () => {
  const a = est({ kind: 'interest_free', principal: '50000', ratePct: '', remainingMonths: '10' })
  const b = est({ kind: 'interest_free', principal: '50000', ratePct: '99', remainingMonths: '10' })
  assert.equal(a.text, '5000.00'); assert.equal(b.text, '5000.00')
})
test('E11: "same" is true only when the payment field already holds exactly the EMI', () => {
  const base = { principal: '100000', ratePct: '12', remainingMonths: '12' }
  assert.equal(est({ ...base, monthlyPayment: '8884.88' }).same, true)
  assert.equal(est({ ...base, monthlyPayment: '8884.880' }).same, false) // not a valid amount, so not "the same"
  assert.equal(est({ ...base, monthlyPayment: '8884.9' }).same, false)
  assert.equal(est({ ...base, monthlyPayment: '' }).same, false)
  assert.equal(est({ ...base, monthlyPayment: 'abc' }).same, false)
})
test('E12: the typed payment never changes the estimate, and the input object is never changed', () => {
  const input = form({ monthlyPayment: '123' }); const copy = JSON.stringify(input)
  const a = emiEstimate(input), b = emiEstimate({ ...input, monthlyPayment: '' })
  assert.equal(a.emi, b.emi); assert.equal(JSON.stringify(input), copy)
  const frozen = Object.freeze({ ...input }); assert.doesNotThrow(() => emiEstimate(frozen))
})
test('E13: never throws or returns NaN for missing, null or odd input', () => {
  for (const v of [undefined, null, {}, [], 'x', 5, { principal: null, ratePct: undefined, remainingMonths: {} }, { principal: ['1'], ratePct: ['2'], remainingMonths: ['3'] }]) {
    const r = emiEstimate(v)
    assert.equal(typeof r.show, 'boolean')
    for (const x of Object.values(r)) if (typeof x === 'number') assert.ok(Number.isFinite(x))
  }
})
test('E14: paying exactly the EMI repays the principal in the stated months, or one month later at most (realistic cases); the wording says estimate', () => {
  for (const p of ['1000', '250000', '5000000']) for (const r of ['0', '9.5', '12.5', '18']) for (const m of [3, 12, 60, 212]) {
    const g = est({ principal: p, ratePct: r, remainingMonths: String(m) })
    const sc = buildSchedule({ principal: Number(p), annualRatePct: Number(r), payment: g.emi })
    assert.ok(sc.ok && sc.paysOff, `${p}/${r}/${m}`)
    assert.ok(sc.months >= m && sc.months <= m + 1, `${p}/${r}/${m} took ${sc.months}`)
  }
})

// ---- source guards (line endings normalised: a Windows checkout has CRLF) ----
const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => readFileSync(path.join(src, f), 'utf8').replace(/\r\n/g, '\n')
const strip = (c) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
const modal = strip(read('components/debts/DebtFormModal.jsx'))
const fnBody = (code, name) => { const i = code.indexOf(`const ${name} = async`); assert.ok(i > -1, name); return code.slice(i, code.indexOf('\n  }\n', i)) }

test('E15: the save path never reads the estimate (handleSave, handleConfirm and write do not mention it)', () => {
  for (const fn of ['handleSave', 'handleConfirm', 'write']) assert.ok(!/emi|emiEstimate|debt-use-emi|debt-emi-estimate/i.test(fnBody(modal, fn)), `${fn} reads the estimate`)
})
test('E16: the estimate is a status line; the only thing that copies it into the payment field is the button click; nothing is disabled by it', () => {
  assert.match(modal, /data-testid="debt-emi-estimate" role="status"/)
  assert.equal((modal.match(/monthlyPayment: emi\.text/g) || []).length, 1)
  assert.match(modal, /data-testid="debt-use-emi" onClick=\{\(\) => setF\(\(prev\) => \(\{ \.\.\.prev, monthlyPayment: emi\.text \}\)\)\}/)
  assert.ok(!/disabled=\{[^}]*emi/.test(modal), 'a button is disabled by the estimate')
  assert.ok(!/useEffect/.test(modal), 'an effect could copy the estimate automatically')
})
test('E17: the wording says estimate, names the principal-only basis, and uses no advice words', () => {
  assert.match(modal, /Estimated EMI for the principal, rate and months above/)
  assert.match(modal, /Based on the principal only; unpaid interest is not included\. This is a CountWise estimate; your lender's EMI may differ\./)
  const block = modal.slice(modal.indexOf('debt-emi-estimate'), modal.indexOf('debt-use-emi'))
  assert.ok(!/\b(should|recommend|advise|best|ideal|must|afford)\b/i.test(block))
})
test('E18: the helper only calls the engine (no own interest formula), and debtForm.js still does not import the planner', () => {
  const code = strip(read('lib/debtForm.js'))
  const body = code.slice(code.indexOf('export function emiEstimate'), code.indexOf('export function ordinal'))
  assert.match(body, /computeEmi\(/)
  assert.ok(!/Math\.pow|\*\*|1200/.test(body), 'own EMI maths in the helper')
  assert.ok(!/debtPlanner/.test(code))
})

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
