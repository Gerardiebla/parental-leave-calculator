/* ============================================================================
 * app.js — simulation engine
 * ----------------------------------------------------------------------------
 * Models a person's income week-by-week through their leave phases, then
 * aggregates pairs of weeks into fortnights for pay, deductions and tax.
 *
 * Phase order (from leave start):
 *   Purchased leave (full pay)  →  Employer PPL (full or half pay)
 *   →  Annual leave (full or half pay, iterative balance)
 *   →  Centrelink PPL / Unpaid leave  →  Post-return (part- or full-time)
 *
 * Purchased leave deduction: (weeks × fortnightly salary ÷ 2) ÷ 26 per
 * fortnight, for 26 fortnights from the fortnight containing the purchase
 * date. The purchase date may precede leave start (pre-leave working
 * fortnights are shown). Deductions are pre-tax, continue across phases, and
 * defer in fortnights with no employer pay until the full amount is repaid.
 *
 * Annual leave: accrues at (days/year ÷ 52) per week during every week with
 * employer pay; consumed at 5 days/week (full pay) or 2.5 days/week (half
 * pay). Post-return accrual is pro-rated by FTE fraction.
 * ========================================================================== */

(function (global) {
  'use strict';

  const MS_DAY = 86400000;
  const LEAVE_PHASES = new Set([
    'Purchased leave', 'Employer PPL', 'Annual leave', 'Centrelink PPL', 'Unpaid leave',
  ]);

  /** Parse 'YYYY-MM-DD' at midday UTC (avoids DST edge cases). */
  function parseISO(s) {
    return new Date(`${s}T12:00:00Z`);
  }

  function addDays(date, days) {
    return new Date(date.getTime() + days * MS_DAY);
  }

  function daysBetween(a, b) {
    return Math.round((b - a) / MS_DAY);
  }

  /**
   * Simulate one person's fortnightly income across their leave.
   * @param {object} cfg person configuration (see ui.js defaultPerson)
   * @param {object} [opts] opts.noAlt suppresses the no-purchase comparison run
   */
  function simulatePerson(cfg, opts = {}) {
    const sal = Math.max(0, +cfg.salaryFt || 0);
    const weeklySal = sal / 2;
    const leaveStart = parseISO(cfg.leaveStart);
    const purchasedWeeks = Math.max(0, Math.round(+cfg.purchasedWeeks || 0));
    const purchaseDate = purchasedWeeks > 0
      ? parseISO(cfg.purchaseDate || cfg.leaveStart)
      : null;

    // If leave is purchased before leave starts, show the pre-leave working
    // fortnights so the deduction's effect on normal pay is visible.
    // Rounded up to whole fortnights so leave start lands on a boundary.
    let preWeeks = 0;
    if (purchaseDate && purchaseDate < leaveStart) {
      preWeeks = Math.ceil(daysBetween(purchaseDate, leaveStart) / 14) * 2;
    }
    const timelineStart = addDays(leaveStart, -7 * preWeeks);

    const accrualWk = (+cfg.alAccrualDaysPerYear > 0 ? +cfg.alAccrualDaysPerYear : 20) / 52;

    // ---- Build the weekly schedule ----------------------------------------
    const weeks = [];
    let bal = Math.max(0, +cfg.alOpeningDays || 0); // AL balance, in days, at leave start

    function pushWeek(phase, frac, consume = 0, cl = 0) {
      // Accrual: none pre-leave (opening balance is "at leave start"), full
      // rate during paid leave, pro-rated by FTE after return.
      let accrued = 0;
      if (phase !== 'Working' && frac > 0) {
        accrued = phase === 'Post-return' ? accrualWk * frac : accrualWk;
      }
      bal += accrued - consume;
      weeks.push({ phase, frac, cl, accrued, consumed: consume, bal });
    }

    for (let i = 0; i < preWeeks; i++) pushWeek('Working', 1);

    for (let i = 0; i < purchasedWeeks; i++) pushWeek('Purchased leave', 1);

    const pplWeeks = Math.max(0, Math.round(+cfg.pplWeeks || 0));
    const pplDuration = cfg.pplHalfPay ? pplWeeks * 2 : pplWeeks;
    const pplFrac = cfg.pplHalfPay ? 0.5 : 1;
    for (let i = 0; i < pplDuration; i++) pushWeek('Employer PPL', pplFrac);

    if (cfg.takeAL) {
      const consume = cfg.alHalfPay ? 2.5 : 5; // days of balance per week
      const frac = cfg.alHalfPay ? 0.5 : 1;
      let guard = 0;
      while (bal + accrualWk >= consume && guard++ < 520) {
        pushWeek('Annual leave', frac, consume);
      }
    }

    const clEnabled = !!cfg.cpplEnabled;
    const clWeeks = clEnabled ? Math.max(0, Math.round(+cfg.cpplWeeks || 0)) : 0;
    const clWeekly = Math.max(0, +cfg.cpplWeeklyRate || 0);

    if (clEnabled && cfg.cpplTiming === 'sequential') {
      for (let i = 0; i < clWeeks; i++) pushWeek('Centrelink PPL', 0, 0, clWeekly);
    }

    const unpaidWeeks = Math.max(0, Math.round(+cfg.unpaidWeeks || 0));
    for (let i = 0; i < unpaidWeeks; i++) pushWeek('Unpaid leave', 0);

    if (clEnabled && cfg.cpplTiming === 'concurrent') {
      // Overlay the government payment on top of leave weeks from leave
      // start; any weeks beyond the end of employer leave extend the leave
      // period as Centrelink-only weeks.
      let placed = 0;
      for (let i = preWeeks; i < weeks.length && placed < clWeeks; i++, placed++) {
        weeks[i].cl += clWeekly;
      }
      while (placed < clWeeks) { pushWeek('Centrelink PPL', 0, 0, clWeekly); placed++; }
    }

    const leaveEndWeek = weeks.length;
    const leaveEndDate = addDays(timelineStart, leaveEndWeek * 7);
    const alBalanceOnReturn = bal;

    // ---- Aggregate into fortnights, generating post-return weeks on demand
    const retFrac = Math.min(1, Math.max(0, cfg.returnFTE == null ? 1 : +cfg.returnFTE));
    const minPostFt = Math.max(1, Math.round(+cfg.postReturnFortnights || 6));

    const dedTotal = purchasedWeeks * weeklySal; // (weeks × ft salary ÷ 2)
    const dedPerFt = dedTotal / 26;
    const dedStartFt = purchaseDate
      ? Math.max(0, Math.floor(daysBetween(timelineStart, purchaseDate) / 14))
      : -1;
    let owed = dedTotal;

    const baseline = Tax.netFromGrossFt(sal, !!cfg.hecs);

    let wi = 0;
    function nextWeek() {
      if (wi < weeks.length) return weeks[wi++];
      pushWeek('Post-return', retFrac);
      return weeks[wi++];
    }

    const rows = [];
    let f = 0;
    let postFt = 0;
    while (f < 400) {
      const exhausted = wi >= weeks.length;
      if (exhausted && postFt >= minPostFt && owed <= 0.005) break;

      const w1 = nextWeek();
      const w2 = nextWeek();

      const employerGross = (w1.frac + w2.frac) * weeklySal;
      const clGross = w1.cl + w2.cl;

      let deduction = 0;
      if (dedStartFt >= 0 && f >= dedStartFt && owed > 0.005 && employerGross > 0) {
        deduction = Math.min(dedPerFt, owed, employerGross);
        owed -= deduction;
      }

      const taxable = employerGross - deduction + clGross;
      const t = Tax.netFromGrossFt(taxable, !!cfg.hecs);
      const isLeave = LEAVE_PHASES.has(w1.phase) || LEAVE_PHASES.has(w2.phase);
      const isPost = w1.phase === 'Post-return' || w2.phase === 'Post-return';

      rows.push({
        f,
        date: addDays(timelineStart, f * 14),
        phase: w1.phase === w2.phase ? w1.phase : `${w1.phase} / ${w2.phase}`,
        phases: [w1.phase, w2.phase],
        employerGross,
        clGross,
        deduction,
        taxable,
        tax: t.tax,
        medicare: t.medicare,
        hecs: t.hecs,
        net: t.net,
        vsBaseline: t.net - baseline.net,
        alBal: w2.bal,
        isLeave,
      });

      if (isPost && w1.phase === 'Post-return' && w2.phase === 'Post-return') postFt++;
      f++;
    }

    // ---- Phase summary (for the accrual breakdown) -------------------------
    const phaseSummary = [];
    for (const w of weeks) {
      const last = phaseSummary[phaseSummary.length - 1];
      if (last && last.phase === w.phase) {
        last.weeks++;
        last.accrued += w.accrued;
        last.consumed += w.consumed;
        last.balEnd = w.bal;
      } else {
        phaseSummary.push({
          phase: w.phase,
          weeks: 1,
          accrued: w.accrued,
          consumed: w.consumed,
          balStart: w.bal - w.accrued + w.consumed,
          balEnd: w.bal,
        });
      }
    }

    // ---- Summary metrics ----------------------------------------------------
    const leaveRows = rows.filter(r => r.isLeave);
    const totalNetLeave = leaveRows.reduce((s, r) => s + r.net, 0);
    const totalClGross = leaveRows.reduce((s, r) => s + r.clGross, 0);
    const lowest = leaveRows.reduce(
      (m, r) => (m === null || r.net < m.net ? r : m), null);
    const tailRows = rows.filter(
      r => r.phases.includes('Post-return') && r.deduction > 0.005);

    // Phase-1 uplift: net earned in the purchased-leave fortnights versus the
    // same number of opening fortnights had leave begun directly with PPL.
    let phase1Uplift = null;
    if (purchasedWeeks > 0 && !opts.noAlt) {
      const alt = simulatePerson({ ...cfg, purchasedWeeks: 0 }, { noAlt: true });
      const k = rows.filter(r => r.phases.includes('Purchased leave')).length;
      const mine = leaveRows.slice(0, k).reduce((s, r) => s + r.net, 0);
      const theirs = alt.rows.filter(r => r.isLeave).slice(0, k)
        .reduce((s, r) => s + r.net, 0);
      phase1Uplift = mine - theirs;
    }

    return {
      cfg,
      rows,
      weeks,
      timelineStart,
      leaveStart,
      leaveEndDate,
      baseline,
      phaseSummary,
      summary: {
        totalNetLeave,
        totalClGross,
        leaveFortnights: leaveRows.length,
        leaveWeeks: leaveEndWeek - preWeeks,
        leaveEndDate,
        lowest,
        tailFortnights: tailRows.length,
        dedPerFt,
        dedTotal,
        phase1Uplift,
        alBalanceOnReturn,
        alOpening: Math.max(0, +cfg.alOpeningDays || 0),
      },
    };
  }

  /**
   * Combine two person simulations onto one calendar-aligned fortnight grid.
   * Fortnights are anchored to the earlier person's timeline; the other
   * person's fortnights map to the grid cell containing their start date.
   * Outside their simulated window, each person contributes their steady
   * state: full-time net before leave, post-return net after.
   */
  function simulateHousehold(simA, simB) {
    const start = simA.timelineStart <= simB.timelineStart
      ? simA.timelineStart : simB.timelineStart;
    const endOf = s => addDays(s.timelineStart, s.rows.length * 14);
    const end = endOf(simA) >= endOf(simB) ? endOf(simA) : endOf(simB);
    const n = Math.max(1, Math.round(daysBetween(start, end) / 14));

    function sample(sim, date) {
      const idx = Math.floor(daysBetween(sim.timelineStart, date) / 14);
      if (idx < 0) {
        return { net: sim.baseline.net, phase: 'Working', isLeave: false };
      }
      if (idx >= sim.rows.length) {
        const retFrac = Math.min(1, Math.max(0,
          sim.cfg.returnFTE == null ? 1 : +sim.cfg.returnFTE));
        const t = Tax.netFromGrossFt(retFrac * (+sim.cfg.salaryFt || 0), !!sim.cfg.hecs);
        return { net: t.net, phase: 'Post-return', isLeave: false };
      }
      const r = sim.rows[idx];
      return { net: r.net, phase: r.phase, isLeave: r.isLeave };
    }

    const cells = [];
    for (let f = 0; f < n; f++) {
      const date = addDays(start, f * 14);
      const a = sample(simA, date);
      const b = sample(simB, date);
      cells.push({ f, date, a, b, total: a.net + b.net });
    }

    // Household window: earliest leave start to latest leave end.
    const winStart = simA.leaveStart <= simB.leaveStart ? simA.leaveStart : simB.leaveStart;
    const winEnd = simA.leaveEndDate >= simB.leaveEndDate ? simA.leaveEndDate : simB.leaveEndDate;
    const windowCells = cells.filter(c => c.date >= addDays(winStart, -13) && c.date < winEnd);

    const lowest = windowCells.reduce(
      (m, c) => (m === null || c.total < m.total ? c : m), null);
    const overlapFt = cells.filter(c => c.a.isLeave && c.b.isLeave).length;
    const totalNet = windowCells.reduce((s, c) => s + c.total, 0);

    return {
      cells,
      start,
      summary: { lowest, overlapFt, totalNet, windowFortnights: windowCells.length, winStart, winEnd },
    };
  }

  const App = { simulatePerson, simulateHousehold, parseISO, addDays, LEAVE_PHASES };
  global.App = App;
  if (typeof module !== 'undefined' && module.exports) module.exports = App;
})(typeof window !== 'undefined' ? window : globalThis);
