/* ============================================================================
 * validate.js — run with `node validate.js`
 * Checks tax.js against the figures from the prior modelling session and
 * smoke-tests the simulation engine. No dependencies.
 * ========================================================================== */
'use strict';

global.Tax = require('./tax.js');
const { EA_PRESETS } = require('./ea.js');
global.EA_PRESETS = EA_PRESETS;
const App = require('./app.js');

const CASES = [
  { label: '$5,200 full pay (HECS)',        gross: 5200,    hecs: true,  expected: 3870 },
  { label: '$2,600 half pay PPL',           gross: 2600,    hecs: false, expected: 2170 },
  { label: '$3,120 3-day return',           gross: 3120,    hecs: false, expected: 2620 },
  { label: '$5,440.80 full pay (partner)',  gross: 5440.80, hecs: false, expected: 4050 },
  { label: '$2,720.40 half pay (partner)',  gross: 2720.40, hecs: false, expected: 2270 },
];

console.log('--- Tax validation (computed vs prior-modelling approximation) ---');
for (const c of CASES) {
  const t = Tax.netFromGrossFt(c.gross, c.hecs);
  const diff = t.net - c.expected;
  const pct = (100 * diff / c.expected).toFixed(1);
  console.log(
    `${c.label.padEnd(34)} net $${t.net.toFixed(2).padStart(9)}` +
    `  (expected ~$${c.expected}, diff ${diff >= 0 ? '+' : ''}${diff.toFixed(0)} / ${pct}%)` +
    `  [tax ${t.tax.toFixed(0)}, medicare ${t.medicare.toFixed(0)}, hecs ${t.hecs.toFixed(0)}]`
  );
}

// HECS threshold check: half-pay incomes annualise below/around $67,000
console.log('\n--- HECS annualisation checks ---');
for (const g of [2600, 2720.40]) {
  const annual = g * 26;
  console.log(`$${g}/ft annualises to $${annual.toFixed(0)} — HECS repayment $${Tax.helpRepayment(annual).toFixed(0)}/yr`);
}

// --- Engine smoke test -------------------------------------------------------
console.log('\n--- Engine smoke test ---');
const cfg = {
  name: 'Person A',
  salaryFt: 5200,
  leaveStart: '2026-09-14',
  eaPreset: 'DEWR',
  purchasedWeeks: 4,
  purchaseDate: '2026-08-17',
  pplWeeks: 18,
  pplHalfPay: true,
  alAccrualDaysPerYear: 20,
  alOpeningDays: 20,
  takeAL: true,
  alHalfPay: false,
  unpaidWeeks: 0,
  cpplEnabled: true,
  cpplWeeks: 24,
  cpplWeeklyRate: 948.10,
  cpplTiming: 'sequential',
  returnFTE: 0.6,
  hecs: true,
  postReturnFortnights: 6,
};

const sim = App.simulatePerson(cfg);
const s = sim.summary;
const bad = sim.rows.filter(r => !isFinite(r.net) || !isFinite(r.taxable));
console.log(`fortnights simulated: ${sim.rows.length} (NaN rows: ${bad.length})`);
console.log(`leave fortnights: ${s.leaveFortnights}, ends ${s.leaveEndDate.toISOString().slice(0, 10)}`);
console.log(`purchased-leave deduction: $${s.dedPerFt.toFixed(2)}/ft, total $${s.dedTotal.toFixed(2)}`);
console.log(`total net during leave: $${s.totalNetLeave.toFixed(2)} (incl. Centrelink gross $${s.totalClGross.toFixed(2)})`);
console.log(`lowest fortnight: $${s.lowest.net.toFixed(2)} (${s.lowest.phase})`);
console.log(`post-return deduction tail: ${s.tailFortnights} fortnights`);
console.log(`phase-1 uplift vs straight to PPL: $${s.phase1Uplift.toFixed(2)}`);
console.log(`AL balance on return: ${s.alBalanceOnReturn.toFixed(1)} days (opened with ${s.alOpening})`);

// deduction conservation: sum of deductions must equal total owed
const dedSum = sim.rows.reduce((t, r) => t + r.deduction, 0);
console.log(`deductions collected: $${dedSum.toFixed(2)} of $${s.dedTotal.toFixed(2)} ${Math.abs(dedSum - s.dedTotal) < 0.01 ? 'OK' : 'MISMATCH'}`);

console.log('\nfirst fortnights:');
for (const r of sim.rows.slice(0, 8)) {
  console.log(`  #${String(r.f).padStart(2)} ${r.date.toISOString().slice(0, 10)} ${r.phase.padEnd(28)}`
    + ` gross ${r.employerGross.toFixed(0).padStart(5)} cl ${r.clGross.toFixed(0).padStart(5)}`
    + ` ded ${r.deduction.toFixed(0).padStart(4)} net ${r.net.toFixed(2).padStart(8)} alBal ${r.alBal.toFixed(1)}`);
}

// household smoke test
const cfgB = { ...cfg, name: 'Person B', salaryFt: 5440.80, hecs: false, purchasedWeeks: 0, cpplEnabled: false, leaveStart: '2026-10-12', takeAL: false, returnFTE: 1 };
const simB = App.simulatePerson(cfgB);
const hh = App.simulateHousehold(sim, simB);
console.log(`\nhousehold: ${hh.cells.length} fortnights, overlap ${hh.summary.overlapFt} ft, `
  + `lowest $${hh.summary.lowest.total.toFixed(2)}, total in window $${hh.summary.totalNet.toFixed(2)}`);
