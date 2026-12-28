// D3 - the Debts form: validation, mapping and the display rules. Pure: no network, no database, no clock
// (today is always a parameter, except todayISO, which only the page calls).
//
// Form fields are TEXT, exactly as typed. validateDebtForm turns them into the values the `debts` table stores
// (see supabase/p16_debts.sql). The database re-checks everything; this gives the user a plain message first.
//
// Money rules: at most 2 decimals, never negative, at most 100,000,000,000. The rate is required, has no default,
// has at most 2 decimals and is 0 to 100. An interest-free debt always has rate 0.

import { computeEmi, buildSchedule } from './debtEngine.js'

export const ACTIVE_DEBT_LIMIT = 20
export const MAX_MONEY = 100000000000

export const KINDS = [
  { value: 'term_loan', label: 'Loan' },
  { value: 'interest_free', label: 'Interest-free' },
  { value: 'credit_card', label: 'Credit card' },
]
export const kindLabel = (kind) => (KINDS.find((k) => k.value === kind) || { label: kind }).label

export const EMPTY_FORM = {
  name: '', kind: 'term_loan', lender: '', asOfDate: '', principal: '', accruedInterest: '',
  ratePct: '', monthlyPayment: '', remainingMonths: '', dueDay: '',
}

const MONEY_RE = /^\d+(\.\d{1,2})?$/
const INT_RE = /^\d+$/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function daysInMonth(y, m) {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28
  return [4, 6, 9, 11].includes(m) ? 30 : 31
}
export function isRealDate(s) {
  const g = DATE_RE.exec(String(s || ''))
  if (!g) return false
  const y = Number(g[1]), m = Number(g[2]), d = Number(g[3])
  return y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m)
}

/** The user's own calendar date as 'YYYY-MM-DD'. The only function here that reads the clock; pages call it. */
export function todayISO(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

const s = (v) => (v == null ? '' : String(v)).trim()

function money(text, label, errors, key, { required, allowZero }) {
  const t = s(text)
  if (t === '') {
    if (required) errors[key] = `${label} is required.`
    return null
  }
  if (!MONEY_RE.test(t)) { errors[key] = `${label} must be a number with at most 2 decimals, for example 25000 or 1250.50.`; return null }
  const n = Number(t)
  if (!Number.isFinite(n) || n > MAX_MONEY) { errors[key] = `${label} is too large.`; return null }
  if (n === 0 && !allowZero) { errors[key] = `${label} must be more than 0.`; return null }
  return n
}

/**
 * fields: the text values of the form. today: 'YYYY-MM-DD'.
 * Returns { ok: true, values } or { ok: false, errors } where errors is { fieldName: message }.
 * values are the `debts` columns (without user_id): name, kind, lender, as_of_date, as_of_outstanding,
 * as_of_accrued_interest, annual_rate_pct, monthly_payment, remaining_months, due_day.
 */
export function validateDebtForm(fields, today) {
  const f = { ...EMPTY_FORM, ...(fields || {}) }
  const errors = {}

  const name = s(f.name)
  if (name === '') errors.name = 'Give this debt a name.'
  else if (name.length > 80) errors.name = 'The name can be at most 80 characters.'

  const kind = f.kind
  if (!KINDS.some((k) => k.value === kind)) errors.kind = 'Choose the type of debt.'

  const lender = s(f.lender)
  if (lender.length > 80) errors.lender = 'The lender can be at most 80 characters.'

  const asOfDate = s(f.asOfDate)
  if (asOfDate === '') errors.asOfDate = 'Enter the date these figures are true.'
  else if (!isRealDate(asOfDate)) errors.asOfDate = 'Enter a real date.'
  else if (typeof today === 'string' && asOfDate > today) errors.asOfDate = 'This date cannot be in the future. Use the date the figures were last true.'

  const principal = money(f.principal, 'Principal owed', errors, 'principal', { required: true, allowZero: true })
  const accrued = money(f.accruedInterest, 'Unpaid interest', errors, 'accruedInterest', { required: false, allowZero: true })

  let rate = null
  const rateText = s(f.ratePct)
  if (rateText === '') errors.ratePct = 'Enter the yearly interest rate. Use 0 if there is none.'
  else if (!MONEY_RE.test(rateText)) errors.ratePct = 'The rate must be a number with at most 2 decimals, for example 10.5.'
  else {
    rate = Number(rateText)
    if (rate > 100) { errors.ratePct = 'The rate must be between 0 and 100.'; rate = null }
    else if (kind === 'interest_free' && rate !== 0) { errors.ratePct = 'An interest-free debt has a rate of 0.'; rate = null }
  }

  const payment = money(f.monthlyPayment, 'Monthly payment', errors, 'monthlyPayment', { required: false, allowZero: false })

  let months = null
  const monthsText = s(f.remainingMonths)
  if (monthsText !== '') {
    if (!INT_RE.test(monthsText) || Number(monthsText) < 1 || Number(monthsText) > 600) errors.remainingMonths = 'Months remaining must be a whole number from 1 to 600.'
    else months = Number(monthsText)
  }

  let dueDay = null
  const dueText = s(f.dueDay)
  if (dueText !== '') {
    if (!INT_RE.test(dueText) || Number(dueText) < 1 || Number(dueText) > 31) errors.dueDay = 'The due day must be a whole number from 1 to 31.'
    else dueDay = Number(dueText)
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return {
    ok: true,
    values: {
      name, kind, lender: lender === '' ? null : lender, as_of_date: asOfDate,
      as_of_outstanding: principal, as_of_accrued_interest: accrued == null ? 0 : accrued,
      annual_rate_pct: rate, monthly_payment: payment, remaining_months: months, due_day: dueDay,
    },
  }
}

/**
 * D12 - interest coverage note for the Add / Edit form. INFORMATIONAL ONLY: it never blocks a save and never changes a value.
 * Is the typed monthly payment NOT above one month of interest on the typed principal (payment <= interest)?
 * The yes/no comes from the engine itself (buildSchedule's 'payment-not-above-interest', the same rule the saved card and the
 * Planner's refusal use), so equality warns: the principal does not go down. The principal only is used; unpaid interest is not.
 * Invalid or missing input never warns (the field errors say what is wrong). Applies to every kind with a rate above 0.
 * Returns { warn: false } or { warn: true, principal, ratePct, payment } (numbers). The screen shows the interest amount with
 * debtPlanner.monthlyInterest (not imported here: debtPlanner imports this file).
 */
export function interestCoverageCheck(fields) {
  const NO = { warn: false }
  const f = { ...EMPTY_FORM, ...(fields || {}) }
  if (!KINDS.some((k) => k.value === f.kind) || f.kind === 'interest_free') return NO
  const principalText = s(f.principal), rateText = s(f.ratePct), payText = s(f.monthlyPayment)
  if (!MONEY_RE.test(principalText) || !MONEY_RE.test(rateText) || !MONEY_RE.test(payText)) return NO
  const principal = Number(principalText), ratePct = Number(rateText), payment = Number(payText)
  if (!(principal > 0) || principal > MAX_MONEY || !(ratePct > 0) || ratePct > 100 || !(payment > 0) || payment > MAX_MONEY) return NO
  const sc = buildSchedule({ principal, annualRatePct: ratePct, payment })
  return sc.ok && sc.reason === 'payment-not-above-interest' ? { warn: true, principal, ratePct, payment } : NO
}

/** A stored row, as the text a form shows. */
export function rowToForm(row) {
  const t = (v) => (v == null ? '' : String(v))
  return {
    name: t(row.name), kind: row.kind || 'term_loan', lender: t(row.lender), asOfDate: t(row.as_of_date),
    principal: t(row.as_of_outstanding), accruedInterest: t(row.as_of_accrued_interest), ratePct: t(row.annual_rate_pct),
    monthlyPayment: t(row.monthly_payment), remainingMonths: t(row.remaining_months), dueDay: t(row.due_day),
  }
}

/** True when an edit changes a figure every calculation starts from (needs the user's confirmation). */
export function openingFiguresChanged(row, values) {
  return (
    Number(row.as_of_outstanding) !== Number(values.as_of_outstanding) ||
    Number(row.as_of_accrued_interest) !== Number(values.as_of_accrued_interest) ||
    Number(row.annual_rate_pct) !== Number(values.annual_rate_pct) ||
    String(row.as_of_date).slice(0, 10) !== values.as_of_date
  )
}

/** Total still owed on the as-of date, in whole paise (so 0.1 + 0.2 style sums stay exact). */
export function totalOwedPaise(row) {
  return Math.round(Number(row.as_of_outstanding) * 100) + Math.round(Number(row.as_of_accrued_interest || 0) * 100)
}

/**
 * KL-2 (D8 fix): may the saved opening figures of this row be shown and calculated from? Exactly the rule the D6 indicators
 * use for "Figures are not valid" (a real as-of date; principal and unpaid interest finite and not negative; the total a whole
 * number of paise). debtForm.test.js checks that the two never disagree. An invalid row is never treated as zero.
 */
export function hasValidOpeningFigures(row) {
  if (!row || typeof row !== 'object') return false
  const fin = (x) => typeof x === 'number' && Number.isFinite(x)
  const asOf = String(row.as_of_date == null ? '' : row.as_of_date).slice(0, 10)
  if (!isRealDate(asOf)) return false
  const principal = Number(row.as_of_outstanding), interest = Number(row.as_of_accrued_interest || 0)
  if (!fin(principal) || principal < 0 || !fin(interest) || interest < 0) return false
  const paise = totalOwedPaise(row)
  return Number.isSafeInteger(paise) && paise >= 0
}

/**
 * KL-13 (D9 fix): which SAVED non-opening fields are not valid? Same limits as the database constraints
 * (supabase/p16_debts.sql) and the engine: rate 0 to 100 with at most 2 decimals; monthly payment above 0, at most
 * MAX_MONEY, at most 2 decimals; months left a whole number 1 to 600; due day a whole number 1 to 31.
 * A monthly payment, months left or due day that is null/undefined is simply not entered (not a problem). The rate is
 * required, so a missing rate IS a problem. Never treated as zero. At least as strict as the D6 indicators' payment rule.
 */
export function savedFieldProblems(row) {
  const r = row && typeof row === 'object' ? row : {}
  const empty = (v) => v == null
  const num = (v) => (v === '' || typeof v === 'boolean' || Array.isArray(v) ? NaN : Number(v))
  const twoDp = (n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6
  const rate = num(r.annual_rate_pct)
  const pay = num(r.monthly_payment)
  const months = num(r.remaining_months)
  const due = num(r.due_day)
  return {
    rate: empty(r.annual_rate_pct) || !Number.isFinite(rate) || rate < 0 || rate > 100 || !twoDp(rate),
    payment: !empty(r.monthly_payment) && (!Number.isFinite(pay) || !(pay > 0) || pay > MAX_MONEY || !twoDp(pay)),
    months: !empty(r.remaining_months) && !(Number.isInteger(months) && months >= 1 && months <= 600),
    dueDay: !empty(r.due_day) && !(Number.isInteger(due) && due >= 1 && due <= 31),
  }
}

/**
 * What the card may show for a debt. Cleared and credit-card rows never reach the engine.
 *   { state: 'cleared' }
 *   { state: 'estimate' }                          credit card: opening figures and rate only, labelled an estimate
 *   { state: 'projection', emi?, schedule? }       loan / interest-free, calculated from the PRINCIPAL on the as-of date
 * All figures are calculated scenarios, not a statement from the lender. Unpaid interest is not part of the projection.
 */
export function debtView(row) {
  if (totalOwedPaise(row) === 0) return { state: 'cleared' }
  if (row.kind === 'credit_card') return { state: 'estimate' }
  const principal = Number(row.as_of_outstanding)
  if (!(principal > 0)) return { state: 'projection' } // only unpaid interest is owed: nothing to project
  const rate = Number(row.annual_rate_pct)
  const out = { state: 'projection' }
  if (row.remaining_months != null) {
    const e = computeEmi({ principal, annualRatePct: rate, months: Number(row.remaining_months) })
    if (e.ok) out.emi = e.emi
  }
  if (row.monthly_payment != null) {
    const sc = buildSchedule({ principal, annualRatePct: rate, payment: Number(row.monthly_payment) })
    if (sc.ok) out.schedule = { paysOff: sc.paysOff, months: sc.months, totalInterest: sc.totalInterest, reason: sc.reason || null }
  }
  return out
}

/**
 * D13 - the EMI estimate shown on the debt form. DISPLAY ONLY: it reads the form's own principal, rate and months, calls the
 * engine's computeEmi (no new maths) and returns what to show. It never writes, saves or changes a field.
 *   { show: false }                                   nothing to show (bad or missing input, a credit card, or an EMI of 0)
 *   { show: true, emi, text, same }                   emi in rupees, text = emi with 2 decimals (always a valid form amount),
 *                                                     same = the payment field already holds exactly this amount
 * Loan and interest-free only: a credit card has no fixed EMI. An interest-free debt always uses rate 0.
 * Principal only: unpaid interest is not included. The EMI is rounded to the paisa, so paying exactly it can take one extra
 * month with a tiny last payment: the wording must say "estimate".
 */
export function emiEstimate(fields) {
  const NO = { show: false }
  const f = { ...EMPTY_FORM, ...(fields || {}) }
  if (f.kind !== 'term_loan' && f.kind !== 'interest_free') return NO
  const principalText = s(f.principal), monthsText = s(f.remainingMonths)
  const rateText = f.kind === 'interest_free' ? '0' : s(f.ratePct)
  if (!MONEY_RE.test(principalText) || !MONEY_RE.test(rateText) || !INT_RE.test(monthsText)) return NO
  const principal = Number(principalText), ratePct = Number(rateText), months = Number(monthsText)
  if (!(principal > 0) || principal > MAX_MONEY || ratePct > 100 || months < 1 || months > 600) return NO
  const e = computeEmi({ principal, annualRatePct: ratePct, months })
  if (!e.ok || !Number.isFinite(e.emi) || !(e.emi > 0) || e.emi > MAX_MONEY) return NO
  const text = e.emi.toFixed(2)
  if (!MONEY_RE.test(text)) return NO
  const payText = s(f.monthlyPayment)
  const same = MONEY_RE.test(payText) && Number(payText) === Number(text)
  return { show: true, emi: e.emi, text, same }
}

export function ordinal(n) {
  const v = n % 100
  if (v >= 11 && v <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`
}
/** 'the 5th of each month'; 29 to 31 say what happens in a shorter month. */
export function dueDayText(n) {
  if (n == null) return null
  return n > 28 ? `the ${ordinal(n)} of each month (the last day in shorter months)` : `the ${ordinal(n)} of each month`
}
