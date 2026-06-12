# Australian Parental Leave Income Modeller

A fully client-side single-page web app that models household income, fortnight by fortnight,
across a parental leave period for Australian public servants. No build step, no frameworks,
no server — open `index.html` or host the folder anywhere static.

## Features

- **2025–26 Australian tax**: resident brackets, LITO, Medicare levy (with the single
  low-income shade-in) and the **new marginal HECS/HELP system** (from 1 July 2025), applied by
  annualising each fortnight (× 26) and converting back — the same idea as PAYG withholding.
- **EA presets** for DEWR EA 2024–2027 and DTA EA 2024–2027, plus a fully manual Custom option.
  Presets pre-fill fields; everything remains editable.
- **Leave mechanics**:
  - *Purchased leave* — taken at full pay at the start of leave; cost
    `(weeks × fortnightly salary ÷ 2) ÷ 26` deducted pre-tax per fortnight for 26 fortnights from
    a configurable purchase date, deferring across unpaid fortnights and continuing post-return
    until fully repaid.
  - *Employer PPL* — N weeks at full pay or the same value at half pay over double the duration.
  - *Annual leave* — iterative balance model: accrues during all paid leave (20 days/year by
    default), consumed at 10 days/fortnight at full pay or 5 at half pay, pro-rata accrual after
    a part-time return.
  - *Centrelink Parental Leave Pay* — taxable, at the national minimum wage rate, taken either
    after employer-paid leave ends or concurrently from leave start; weeks and rate configurable.
  - *Unpaid leave* and a configurable part-time return (% of full-time).
- **Two people + household view**: independent configurations and start dates, calendar-aligned
  stacked household chart, overlap and lowest-fortnight metrics.
- **Outputs**: summary metric cards, phase-coloured fortnightly net income charts with a
  full-pay baseline, an annual-leave accrual breakdown, and a full fortnight-detail table
  (gross, Centrelink, deduction, taxable, tax + Medicare, HECS, net, difference vs full pay,
  AL balance).
- Inputs persist to `localStorage`; print/PDF friendly; responsive; nothing leaves the browser.

## Files

```
index.html    # page shell
styles.css    # styling, responsive layout, print rules
tax.js        # 2025–26 tax / LITO / Medicare / HECS calculations
ea.js         # EA presets + Centrelink PPL defaults
app.js        # simulation engine (weekly model, fortnight aggregation, household combiner)
ui.js         # forms, charts (hand-rolled SVG), tables, tabs, persistence
validate.js   # node validate.js — tax checks + engine smoke test
```

## Run / deploy

- **Locally**: open `index.html` in a browser (no server needed).
- **GitHub Pages / Netlify / Vercel**: deploy the folder as-is; `index.html` is the entry point.
- **Validate the maths**: `node validate.js`.

## Validation notes

Four of the five reference figures from the prior modelling session reproduce within ~3%.
The "$5,200 full pay with HECS ≈ $3,870" case computes to **$3,488**: under the new marginal
HECS system, $135,200 of annualised income attracts ≈ $401/fortnight of HECS, and the prior
~$3,870 figure matches the *no-HECS* net (~$3,890). The Assumptions tab in the app shows the
live computed comparison.

## Deliberate modelling choices

- Annualised per-fortnight tax means a year mixing full pay and leave will usually produce a
  refund at tax time relative to these figures.
- Purchased-leave deductions pause (defer) in fortnights with no employer pay rather than being
  skipped, so the full cost is always repaid.
- Not modelled: superannuation (PPL counts as service under both EAs, so super continues — it
  just isn't displayed), salary packaging, leave loading, FTB, Child Care Subsidy, Centrelink
  income/work tests, payroll rounding.

## Disclaimer

This tool provides estimates only. Consult your payroll team and a financial adviser before
making decisions.
