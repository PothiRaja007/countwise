// Product-code guard. Every file under src/ must be byte-for-byte what it was when the last approved phase was locked.
// P12 locked src/ against p11-src-manifest.json (kept in this folder as the P11 record, unchanged). P14 changed product code
// on purpose, listed in the P14 report (p14-src-manifest.json is kept as that record). P15 fixed the open findings on purpose and
// locked the result in p15-src-manifest.json. D7 (verification only) added two test files under src/lib and no product code (p21-src-manifest.json is the record: p20 plus exactly those two files).
// The KL-2 fix (D8) changed product code on purpose: src/components/debts/DebtCard.jsx and src/lib/debtForm.js (one added helper), plus the new test
// src/lib/debtOpeningFigures.test.js. p22-src-manifest.json records that result.
// The KL-13 fix (D9) changed product code on purpose: the same two files (DebtCard.jsx, and debtForm.js: one more helper, savedFieldProblems), plus the new test
// src/lib/debtSavedFields.test.js. p23-src-manifest.json records that result.
// D10 (Debt Module UI simplification) changed product code on purpose, presentation only: DebtCard.jsx, IndicatorRow.jsx, PlannerPanel.jsx, pages/Debts.jsx (list layout)
// and one new component, components/debts/Disclosure.jsx, plus the new test src/lib/debtUiGuard.test.js and the import lists in the two write-guard tests (they now allow ./Disclosure.jsx). p24-src-manifest.json records that result.
// D10.1 (closing audit) fixed three small display problems found in D10, in DebtCard.jsx (long names and lender wrap instead of being cut or pushing the page sideways;
// the Closed badge text now passes 4.5:1 contrast) and PlannerPanel.jsx (the refusal message wraps). p25-src-manifest.json records that result.
// D12 (interest coverage note on the debt form) changed product code on purpose, display only: src/components/debts/DebtFormModal.jsx (the note) and src/lib/debtForm.js
// (one added helper, interestCoverageCheck), plus the new test src/lib/debtInterestWarning.test.js. p26-src-manifest.json records that result.
// D13 (EMI estimate on the debt form) changed product code on purpose, display only: src/components/debts/DebtFormModal.jsx (the line and the Use this EMI button) and src/lib/debtForm.js
// (one added helper, emiEstimate), plus the new test src/lib/debtEmiEstimate.test.js. p27-src-manifest.json records that result.
// D14 (Planner rule C2: labelled scenarios when a saved payment does not cover one month of interest) changed product code on purpose, Planner layer only:
// src/lib/debtPlanner.js and src/components/debts/PlannerPanel.jsx, plus the updated and new tests in src/lib/debtPlanner.test.js. The engine (src/lib/debtEngine.js) is unchanged.
// p28-src-manifest.json records that result and is what this test checks.
// (Line endings are ignored so a Windows checkout compares equal.) If a LATER phase changes product code on purpose,
// add a new manifest in that phase and say so in its report.
import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const manifest = JSON.parse(readFileSync(path.join(root, 'e2e/support/p28-src-manifest.json'), 'utf8'))

function hashTree(dir, out = {}) {
  for (const name of readdirSync(path.join(root, dir)).sort()) {
    const rel = `${dir}/${name}`
    if (statSync(path.join(root, rel)).isDirectory()) hashTree(rel, out)
    else out[rel] = createHash('sha256').update(readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 16)
  }
  return out
}

test('src/ equals the P15 lock (no product code changed since P15)', async ({}, info) => {
  test.skip(info.project.name !== 'desktop-light', 'one project is enough')
  const now = hashTree('src')
  const changed = Object.keys({ ...manifest, ...now }).filter((k) => manifest[k] !== now[k])
  expect(changed, 'files under src/ that differ from the P15 lock').toEqual([])
  expect(Object.keys(now)).toHaveLength(Object.keys(manifest).length)
})
