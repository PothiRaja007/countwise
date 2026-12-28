# CountWise

**Every expense counts.**

CountWise is a personal finance tracker built around a single idea: money should be easy to track and honest to look at. You type what happened in plain language — *"coffee 80, bus 40, salary 25000"* — and CountWise turns it into reviewable transactions. Nothing is guessed silently. Nothing is written to your ledger without you seeing it first.

**Live app:** [countwise-one.vercel.app](https://countwise-one.vercel.app)
**Positioning:** Student first. Not student only — the same app grows with you from tracking pocket money to understanding a salary slip, CTC breakdown, and EPF contributions.

---

## What it actually does

- **Money Inbox** — the core loop. Type a sentence, get back parsed transaction candidates (amount, account, category, date), review and correct them, confirm, and only then are they saved. It also understands questions, commands and page requests, and never turns them into transactions (see the next section).
- **Accounts, Transactions, Goals, Budgets** — the usual ledger primitives, but with account balances always *computed* from transaction history, never stored as a separate number that can drift out of sync.
- **Calendar & Reports** — a monthly view of activity, and exportable summaries (CSV).
- **Learning ROI & Behavior Score** — lightweight, non-financial insight features that reflect on habits without moralizing about them.
- **Life-stage awareness** — the app adapts to whether you're a student or employed, without ever losing the student-first identity for people who don't need the extra features.
- **CTC Explorer, Salary, PF/Pension** — for employed users: a plain-language breakdown of what a CTC offer actually means, a place to log real salary structures, and a PF/EPF/EPS calculator that always cites the statutory rate and effective date it used — never a silently stale number.
- **Debts** — record a loan, interest-free loan or credit card, link the expense transactions that were payments, and see calculated figures, indicators and a repayment planner. All figures are estimates from your own numbers: not a lender statement and not financial advice (see the Debt Module section).

## Why the financial logic is more careful than it looks

A finance app is only as trustworthy as its arithmetic. CountWise enforces a small set of rules everywhere, without exception:

- **Income** increases balance. **Expense** decreases it. A **transfer** moves money between your own accounts and affects neither income, expense, nor total balance — it's not a third kind of income.
- **Account balance is never stored.** It's computed live from the full transaction history every time. There is no cached number that can quietly fall out of sync with reality.
- **A goal contribution is an allocation, not an expense.** Putting ₹500 toward a laptop fund doesn't reduce your real bank balance — it reduces what's *available* to spend, which is a different, deliberately separate number.
- **Every calculation has exactly one home.** Income/expense/balance math lives in one module (`financialEngine.js`) and nothing else is allowed to reimplement it. This rule was violated twice during development by accident — once in a charts page, once in a category-matching feature — and both times the fix was to delete the duplicate and route through the real engine instead. That's a pattern worth being honest about, not hiding.
- **Estimates are never disguised as facts.** CTC take-home, PF projections, and budget suggestions are all visually and textually marked as estimates, with their source and assumptions shown alongside them — never presented with the same confidence as a transaction that actually happened.

## A short case study: the bug that took three days

Worth including here, because it's a better demonstration of engineering judgment than any feature list.

Midway through development, the Money Inbox trigger — the button most core to the entire app — silently stopped responding to clicks. No console error. No visual glitch. It simply did nothing.

The debugging process ruled out, in order: browser extensions, Incognito mode, a stale Vite cache, a registered Service Worker, keyboard-triggered activation, and even a JavaScript-dispatched `element.click()` that bypasses the mouse entirely. Every one of them came back clean, which was itself useful information — it meant the bug wasn't where it looked like it should be.

The investigation eventually reached the point of starting a clean rebuild of the affected component from scratch, in an entirely new project, to rule out anything hidden in the old codebase. **The identical bug reappeared in the brand-new code within the same day.** Two unrelated codebases showing the same invisible symptom was the actual turning point — it meant the cause had never been in either app's code at all.

That observation led to the real root cause: a documented interaction between **React 18's Strict Mode** (which deliberately mounts, tears down, and remounts every component once in development, specifically to catch exactly this class of bug) and the native `<dialog>` element's `showModal()` API, which has strict internal state rules that don't tolerate being invoked twice in quick succession. The fix was small — guard the call with `if (!dialog.open)` — but finding it required treating "no error and no obvious cause" as a signal to keep investigating systematically, not a reason to guess.

The lesson that stuck: **when two independent systems fail identically, stop suspecting either system individually.**

## The Money Inbox command layer (phases P0 to P15)

Early on, the Money Inbox treated every sentence as an expense. "Create a goal for a laptop worth 50,000" became a 50,000 expense, and "How much did I spend on food this month?" became an empty expense row. Wrong money records written from a question or a command is a real safety problem, so it was fixed as a planned, tested, phased piece of work.

**What it does now.** Before anything is saved, the Money Inbox decides whether a sentence is a transaction, a command, a question, a request to open a page, or something it must ask about. Questions (spent, budget left, goal progress, balance) are answered in place and write nothing. Commands to create a goal, add to a goal, create a learning item, or set a budget are prepared by the Money Inbox and handed to the page that owns that data (Goals, Learning, Budgets), where you confirm in that page's own dialog. Salary and pension sentences produce clearly marked estimates. A sentence that mixes a command with another action is refused with "Please do one thing at a time."

**Rules that never changed.**
- The interpreter is rule-based and deterministic. It uses no AI model.
- The review drawer is the only place the Money Inbox saves a transaction, and that code is pinned by a checksum test.
- A pending action expires after 5 minutes, a page handoff is read once, and the short "it" memory lasts 10 minutes and is cleared on sign-out.
- The command layer added no new database write path.

**How it was built.** Sixteen phases, each with a handoff, review, approval, tests and a report. P0 froze today's behaviour as tests first, so every later phase could prove it changed nothing else. Then came the command contracts, period and name matching, the interpreter, a guard panel, read-only queries, navigation, goal, learning and budget commands, salary and pension estimates, a mixed-input guard, and end-to-end journeys. P13 was an independent audit of the whole thing. P14 and P15 fixed everything it found.

**Results.**
- 87 unit-test files, 962 checks, run in several time zones.
- 221 browser tests (Playwright) passing across phone and desktop, light and dark.
- Automated accessibility checks went from 92 violations at the audit to 0 on 12 pages in 4 modes.
- 0 false commands across the 288 frozen sample sentences.

**What the audit found and fixed.** Dates showing the previous day in time zones west of UTC; low colour contrast; unlabelled form controls; a same-instant double submit that could create two goals; and a parser case where "Received my salary, rent 4000" was read as one income. For the database, composite foreign keys, a category-owner check, unique names for active goals and open learning items, and a delete rule for transfers were added and verified on the live project. A duplicate name now shows a plain message instead of a database error.

The full write-up is in the consolidated project report (phases P0 to P15).

---

## The Debt Module

The Debts page tracks money owed. It is deliberately modest: it never claims to know your lender's balance.

**What you can do**
- Add a debt (term loan, interest-free loan or credit card) with *opening figures* on a date you choose: principal, unpaid interest, annual rate, monthly payment, months remaining.
- See a one-line **EMI estimate** on the form for loans, with a "Use this EMI" button that fills the payment field only when you click it.
- Link existing **expense transactions** as payments. A link is a pointer to a transaction you already recorded, so nothing is entered twice and your income, expense and balance figures never change because of a link.
- See **calculated figures** (the opening figures replayed month by month with your linked payments), **indicators** (total owed, monthly required payments, payment burden against recent income, interest paid to date, repayment progress) and a **Planner** that compares *avalanche* (highest rate first) and *snowball* (smallest balance first) for a monthly budget.
- Export debts and linked payments as CSV (cells that could run as spreadsheet formulas are neutralised).

**How it is kept honest**
- **Opening figures are snapshots.** They are never aged forward on their own. Anything calculated from them is labelled *calculated*, and totals that mix both kinds say so on screen ("mixed basis").
- **Estimates are marked.** Credit-card figures are estimates, the EMI is a CountWise estimate that excludes unpaid interest, and every figure carries "Not a lender statement".
- **The Planner is calculation only.** It refuses when the budget cannot cover the required payments (and states the shortfall) or when a saved payment would never pay a debt off. It never writes to the database.
- **Integer arithmetic.** The engine works in whole paise, so rounding is exact and repeatable. The EMI shown on the form is checked against an independent all-integer calculation over hundreds of cases.
- **No advice.** The module shows numbers and what they mean. It does not tell anyone what to do with their money.

**How it was checked**
- Unit tests for the engine, planner, indicators, form rules and CSV export, run in three time zones.
- A browser suite (Playwright) covering the Debts journeys on desktop and phone, in light and dark mode. It runs against an in-memory stand-in for Supabase, not a real database (see Known limitations).
- The live Supabase schema was checked read-only against the migration files: tables, row-level-security policies (own rows, signed-in users only), constraints, indexes and the trigger that lets only expense transactions be linked.

Built with AI assistance (Claude), in small reviewed stages: investigation, written handoff, approval, build, verification, report. I made the product decisions, reviewed every stage, and ran the git, deployment and database steps myself.

## Tech stack

- **Frontend:** React + Vite + Tailwind CSS
- **Backend:** Supabase (PostgreSQL, Auth, Row-Level Security)
- **Charts:** Recharts
- **Deployment:** Vercel, via GitHub

No paid services anywhere in the stack — this was a deliberate constraint from day one, not a limitation discovered later.

## Design

Warm, restrained fintech aesthetic — whitespace and typography carry the hierarchy, not cards or gradients. Fraunces for headings, Inter for interface text, IBM Plex Mono for every number that represents money (so amounts always line up in a column, the way a real ledger does). Full dark mode support, not a bolted-on afterthought.

## Engineering practices

- Every pure calculation (financial engine, date parsing, category matching, budget math, CTC/salary/PF calculations) has its own unit tests — over 200 assertions across the core logic layer, run with a plain Node test runner, no framework overhead.
- Every feature phase went through independent verification — real test runs, real production builds, and for security-sensitive work (account deletion, password recovery), a genuine end-to-end test against a real throwaway account rather than a code review alone.
- Row-Level Security policies were verified against a real Postgres instance using a restricted (non-superuser) role, to confirm user data isolation actually holds — not just that the policy text looked correct.

## Running it locally

```bash
git clone https://github.com/PothiRaja007/countwise.git
cd countwise
npm install
npm run dev
```

You'll need your own Supabase project — see `supabase/schema.sql` for the full database schema and RLS policies.

## Security notes

- The web app uses only the Supabase **anon** key, which is public by design: it ships inside every browser bundle. Access is controlled by Row-Level Security, which is on for every table, so each signed-in user can only reach their own rows.
- Early commits of this public repository contained a `.env` file and a built `dist/` bundle holding the project URL and that anon key. Both were removed from tracking later. A scan of the full history found no service-role key, Gemini key or other secret; the one JWT found has the `anon` role. History was left unchanged on purpose. The service-role key and the Gemini key live only in Supabase secrets and are never committed.

## Known limitations

- **Duplicate protection:** save buttons lock synchronously while a save runs, so a same-instant double click writes once. The database also enforces ownership checks across tables and one active goal or open learning item per name per user (script: `supabase/p15_proposed_integrity.sql`, applied to the live project). The rule matches the same name ignoring case, so "Nuttella" and "Nuttela" count as different names. Transactions have no uniqueness rule on purpose: paying the same amount twice in a day is legitimate.
- **Parser scope:** Money Inbox reads clauses split by commas, "and", "&" and new lines. A word such as "then" does not start a new entry. Every entry is shown on the review screen before anything is saved.
- **Accessibility:** automated checks (axe-core) pass with 0 violations on 12 pages in light and dark. Keyboard and screen-reader walkthroughs are manual sign-off items.
- **Password strength:** leaked-password protection requires the Supabase Pro plan and is not enabled on the free tier. This is an accepted trade-off for a project with no real users and a no-cost stack.
- **Pension:** there is no pension-paid record in the data model, so pension answers are always shown as estimates.
- **Debts, estimates:** figures come from the numbers you enter and the payments you link. Interest is calculated monthly on the principal; fees, penalties and floating-rate changes are not included. The EMI estimate is rounded to the paisa, so paying exactly that amount can take one extra month.
- **Debts, testing:** browser tests use an in-memory stand-in for Supabase, so real row-level security under two different users has not been tested end to end. The live schema and policies were verified by read-only queries only.
- **Debts, Planner:** if a saved monthly payment does not cover one month of interest, the Planner refuses and names the debt instead of showing a plan.

## What's next

The Money Inbox work (P0 to P15) is complete. Optional Gemini features already exist (CTC extraction, statement help, the assist narration and the admin rule assistant). They follow one rule: AI can suggest, but nothing is written to your financial data without you reviewing and confirming it first. Money Inbox itself is rule-based and works with no AI.

Deliberately deferred: a smaller main bundle (split by page), updating build-tool dependencies with dev-only advisories, a transaction idempotency key, and the manual keyboard and screen-reader sign-offs.

## Author

Built by **Pothi Raja D** — B.Com Fintech with AI student, building toward a career in financial data analysis.

---

*This is a portfolio project — it has no real users and isn't intended for production financial use.*
