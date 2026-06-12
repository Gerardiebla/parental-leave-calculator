/* ============================================================================
 * ui.js — forms, rendering, charts and state for the Parental Leave Modeller
 * ----------------------------------------------------------------------------
 * Depends on tax.js (Tax), ea.js (EA_PRESETS, CENTRELINK_PPL) and app.js (App).
 * No frameworks; renders HTML strings and a hand-rolled responsive SVG chart.
 * State persists to localStorage.
 * ========================================================================== */

(function () {
  'use strict';

  /* ---- formatting helpers ----------------------------------------------- */

  const aud0 = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 });
  const aud2 = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const num1 = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 1 });

  const esc = s => String(s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const fmtDate = d => d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  const fmtDateShort = d => d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: '2-digit' });

  const PHASE_COLORS = {
    'Working': '#9aa5b1',
    'Purchased leave': '#6366f1',
    'Employer PPL': '#0d9488',
    'Annual leave': '#f59e0b',
    'Centrelink PPL': '#3b82f6',
    'Unpaid leave': '#cbd5e1',
    'Post-return': '#10b981',
  };
  const PERSON_COLORS = { a: '#6366f1', b: '#0d9488' };

  /* ---- state -------------------------------------------------------------- */

  const STORE_KEY = 'aplim-state-v1';

  function defaultA() {
    return {
      name: 'Person A', salaryFt: 5200, leaveStart: '2026-09-14', eaPreset: 'DEWR',
      purchasedWeeks: 4, purchaseDate: '2026-09-14',
      pplWeeks: 18, pplHalfPay: true, alAccrualDaysPerYear: 20,
      alOpeningDays: 20, takeAL: true, alHalfPay: false,
      cpplEnabled: true, cpplWeeks: CENTRELINK_PPL.defaultWeeks,
      cpplWeeklyRate: CENTRELINK_PPL.weeklyRate, cpplTiming: 'sequential',
      unpaidWeeks: 0, returnPct: 60, postReturnFortnights: 6, hecs: true,
    };
  }

  function defaultB() {
    return {
      ...defaultA(), name: 'Person B', salaryFt: 5440.80, eaPreset: 'DTA',
      purchasedWeeks: 0, pplHalfPay: true, alOpeningDays: 10, takeAL: false,
      cpplEnabled: false, cpplWeeks: 0, returnPct: 100, hecs: false,
    };
  }

  let state;
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    state = {
      a: { ...defaultA(), ...(saved && saved.a) },
      b: { ...defaultB(), ...(saved && saved.b) },
    };
  } catch (e) {
    state = { a: defaultA(), b: defaultB() };
  }

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* private mode */ }
  }

  /** Engine config from UI state (returnPct % → returnFTE fraction). */
  function engineCfg(p) {
    return { ...p, returnFTE: (+p.returnPct || 0) / 100 };
  }

  /* ---- person form --------------------------------------------------------- */

  function personFormHTML(key) {
    const p = state[key];
    const B = f => `data-person="${key}" data-field="${f}"`;
    const eaOptions = Object.values(EA_PRESETS).map(e =>
      `<option value="${e.id}"${p.eaPreset === e.id ? ' selected' : ''}>${esc(e.name)}</option>`).join('');
    return `
    <div class="card">
      <div class="field"><label>Name</label>
        <input type="text" ${B('name')} value="${esc(p.name)}" maxlength="30"></div>
      <div class="field"><label>Full-time fortnightly salary (gross $)</label>
        <input type="number" min="0" step="50" ${B('salaryFt')} value="${p.salaryFt}"></div>
      <div class="field"><label>Leave start date</label>
        <input type="date" ${B('leaveStart')} value="${p.leaveStart}"></div>
      <label class="check"><input type="checkbox" ${B('hecs')}${p.hecs ? ' checked' : ''}>
        <span>HECS/HELP debt <small>repayments withheld when annualised income exceeds $${Tax.SETTINGS.help.threshold.toLocaleString('en-AU')}</small></span></label>
    </div>

    <div class="card"><h3>Enterprise agreement</h3>
      <div class="field"><label>Preset</label><select ${B('eaPreset')}>${eaOptions}</select></div>
      <div class="two-col">
        <div class="field"><label>Employer PPL (weeks)</label>
          <input type="number" min="0" max="52" ${B('pplWeeks')} value="${p.pplWeeks}"></div>
        <div class="field"><label>AL accrual (days/year)</label>
          <input type="number" min="0" max="40" ${B('alAccrualDaysPerYear')} value="${p.alAccrualDaysPerYear}"></div>
      </div>
      <label class="check"><input type="checkbox" ${B('pplHalfPay')}${p.pplHalfPay ? ' checked' : ''}>
        <span>Take employer PPL at half pay <small>same dollar value spread over twice the duration</small></span></label>
      <div class="ea-note" id="ea-note-${key}"></div>
    </div>

    <div class="card"><h3>Purchased leave</h3>
      <div class="field">
        <label>Weeks purchased — <span class="range-value" id="pw-label-${key}"></span></label>
        <input type="range" min="0" max="8" step="1" ${B('purchasedWeeks')} value="${p.purchasedWeeks}">
      </div>
      <div class="field" id="pw-date-${key}"><label>Purchase date</label>
        <input type="date" ${B('purchaseDate')} value="${p.purchaseDate}">
        <span class="hint">Deducted pre-tax over 26 fortnights from this date; deductions defer across
        unpaid fortnights and continue post-return until fully repaid. The leave itself is taken at
        full pay at the start of the leave period.</span></div>
    </div>

    <div class="card"><h3>Annual leave</h3>
      <div class="field"><label>Opening balance at leave start (days)</label>
        <input type="number" min="0" step="0.5" ${B('alOpeningDays')} value="${p.alOpeningDays}"></div>
      <label class="check"><input type="checkbox" ${B('takeAL')}${p.takeAL ? ' checked' : ''}>
        <span>Take annual leave after employer PPL <small>runs until the balance (plus accrual) is used</small></span></label>
      <label class="check" id="al-half-${key}"><input type="checkbox" ${B('alHalfPay')}${p.alHalfPay ? ' checked' : ''}>
        <span>… at half pay <small>5 days of balance per fortnight, doubling the duration</small></span></label>
    </div>

    <div class="card"><h3>Government paid parental leave</h3>
      <label class="check"><input type="checkbox" ${B('cpplEnabled')}${p.cpplEnabled ? ' checked' : ''}>
        <span>Include Centrelink Parental Leave Pay <small>${esc(CENTRELINK_PPL.maxWeeksNote)}</small></span></label>
      <div id="cl-fields-${key}">
        <div class="two-col">
          <div class="field"><label>Weeks claimed</label>
            <input type="number" min="0" max="26" ${B('cpplWeeks')} value="${p.cpplWeeks}"></div>
          <div class="field"><label>Weekly rate ($)</label>
            <input type="number" min="0" step="0.05" ${B('cpplWeeklyRate')} value="${p.cpplWeeklyRate}"></div>
        </div>
        <div class="field"><label>Timing</label>
          <select ${B('cpplTiming')}>
            <option value="sequential"${p.cpplTiming === 'sequential' ? ' selected' : ''}>After employer-paid leave ends</option>
            <option value="concurrent"${p.cpplTiming === 'concurrent' ? ' selected' : ''}>Alongside other leave, from leave start</option>
          </select>
          <span class="hint">Taxable, paid at the national minimum wage. Income, work and residency
          tests apply, and the entitlement is shared between parents — confirm your claim with
          Services Australia.</span></div>
      </div>
    </div>

    <div class="card"><h3>After paid leave</h3>
      <div class="field"><label>Extra unpaid leave (weeks)</label>
        <input type="number" min="0" max="104" ${B('unpaidWeeks')} value="${p.unpaidWeeks}"></div>
      <div class="two-col">
        <div class="field"><label>Return at (% of full-time)</label>
          <input type="number" min="0" max="100" step="5" ${B('returnPct')} value="${p.returnPct}">
          <span class="hint" id="ret-hint-${key}"></span></div>
        <div class="field"><label>Fortnights shown post-return</label>
          <input type="number" min="1" max="52" ${B('postReturnFortnights')} value="${p.postReturnFortnights}"></div>
      </div>
    </div>

    <div class="form-actions">
      <button class="btn" type="button" data-reset="${key}">Reset to defaults</button>
    </div>`;
  }

  function syncForm(key) {
    const p = state[key];
    const show = (id, on) => {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('collapsed', !on);
    };
    const dedFt = (+p.purchasedWeeks || 0) * (+p.salaryFt || 0) / 2 / 26;
    const lbl = document.getElementById(`pw-label-${key}`);
    if (lbl) {
      lbl.textContent = +p.purchasedWeeks > 0
        ? `${p.purchasedWeeks} wk · ${aud2.format(dedFt)}/fortnight deduction`
        : 'none';
    }
    show(`pw-date-${key}`, +p.purchasedWeeks > 0);
    show(`al-half-${key}`, !!p.takeAL);
    show(`cl-fields-${key}`, !!p.cpplEnabled);
    const note = document.getElementById(`ea-note-${key}`);
    const ea = EA_PRESETS[p.eaPreset];
    if (note && ea) note.textContent = `${ea.description}. ${ea.notes}`;
    const hint = document.getElementById(`ret-hint-${key}`);
    if (hint) {
      const days = (+p.returnPct || 0) / 20;
      hint.textContent = `≈ ${num1.format(days)} day${days === 1 ? '' : 's'}/week`;
    }
  }

  function setFormValues(key, fields) {
    for (const f of fields) {
      const el = document.querySelector(`[data-person="${key}"][data-field="${f}"]`);
      if (!el) continue;
      if (el.type === 'checkbox') el.checked = !!state[key][f];
      else el.value = state[key][f];
    }
  }

  function applyPreset(key) {
    const ea = EA_PRESETS[state[key].eaPreset];
    if (!ea) return;
    const p = state[key];
    p.pplWeeks = ea.pplWeeks;
    p.alAccrualDaysPerYear = ea.alAccrualDaysPerYear;
    if (+p.purchasedWeeks > ea.maxPurchasedWeeks) p.purchasedWeeks = ea.maxPurchasedWeeks;
    setFormValues(key, ['pplWeeks', 'alAccrualDaysPerYear', 'purchasedWeeks']);
  }

  function onFieldChange(e) {
    const el = e.target;
    const key = el.dataset.person;
    const field = el.dataset.field;
    if (!key || !field) return;
    let v;
    if (el.type === 'checkbox') v = el.checked;
    else if (el.type === 'number' || el.type === 'range') v = el.value === '' ? '' : +el.value;
    else v = el.value;
    state[key][field] = v;
    if (field === 'eaPreset') applyPreset(key);
    if (field === 'name') updateLabels();
    syncForm(key);
    recalc();
    save();
  }

  /* ---- chart ---------------------------------------------------------------- */

  function niceCeil(v) {
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
      if (m * p >= v) return m * p;
    }
    return 10 * p;
  }

  /**
   * Responsive stacked bar chart.
   * bars: [{ xLabel, title, segments: [{ v, color }] }]
   */
  function chartSVG(bars, { baseline = null } = {}) {
    const W = 940, H = 300, mL = 62, mR = 10, mT = 14, mB = 32;
    const pw = W - mL - mR, ph = H - mT - mB;
    const tot = b => b.segments.reduce((s, x) => s + x.v, 0);
    const ymax = niceCeil(Math.max(1, baseline || 0, ...bars.map(tot)));
    const y = v => mT + ph - (v / ymax) * ph;
    const n = Math.max(1, bars.length);
    const step = pw / n;
    const bw = Math.max(2, Math.min(step * 0.78, 36));
    let g = '';

    for (let i = 0; i <= 4; i++) {
      const v = (ymax * i) / 4, yy = y(v);
      g += `<line x1="${mL}" x2="${W - mR}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="#e2e8f0"/>`
        + `<text x="${mL - 8}" y="${(yy + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#8a99a8">${aud0.format(v)}</text>`;
    }

    const every = Math.ceil(n / 10);
    bars.forEach((b, i) => {
      const x0 = mL + i * step;
      const x = x0 + (step - bw) / 2;
      let acc = 0, rects = '';
      for (const sgm of b.segments) {
        if (!(sgm.v > 0)) continue;
        const yTop = y(acc + sgm.v);
        const hgt = Math.max(0.75, y(acc) - yTop);
        rects += `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${hgt.toFixed(1)}" rx="1.5" fill="${sgm.color}"/>`;
        acc += sgm.v;
      }
      g += `<g>${rects}<rect x="${x0.toFixed(1)}" y="${mT}" width="${step.toFixed(1)}" height="${ph}" fill="transparent"><title>${esc(b.title)}</title></rect></g>`;
      if (i % every === 0) {
        g += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="10.5" fill="#8a99a8">${esc(b.xLabel)}</text>`;
      }
    });

    if (baseline != null && baseline > 0) {
      const by = y(baseline).toFixed(1);
      g += `<line x1="${mL}" x2="${W - mR}" y1="${by}" y2="${by}" stroke="#64748b" stroke-width="1.5" stroke-dasharray="5 4"/>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Fortnightly net income chart">${g}</svg>`;
  }

  function legendHTML(items) {
    return `<div class="legend">${items.map(it => it.dash
      ? `<span class="chip"><span class="dash"></span>${esc(it.label)}</span>`
      : `<span class="chip"><span class="swatch" style="background:${it.color}"></span>${esc(it.label)}</span>`
    ).join('')}</div>`;
  }

  /** Pick the colour for a fortnight that may straddle two phases. */
  function barColor(row) {
    const [p1, p2] = row.phases;
    if (p1 !== p2 && App.LEAVE_PHASES.has(p2) && !App.LEAVE_PHASES.has(p1)) {
      return PHASE_COLORS[p2] || '#9aa5b1';
    }
    return PHASE_COLORS[p1] || '#9aa5b1';
  }

  /* ---- person outputs --------------------------------------------------------- */

  function metricHTML(k, v, sub, cls = '') {
    return `<div class="metric"><div class="k">${esc(k)}</div>`
      + `<div class="v ${cls}">${v}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
  }

  function personMetricsHTML(sim) {
    const s = sim.summary;
    const cards = [];
    cards.push(metricHTML('Total net during leave', aud0.format(s.totalNetLeave),
      s.totalClGross > 0 ? `includes Centrelink PPL (${aud0.format(s.totalClGross)} gross)` : 'employer payments only'));
    cards.push(metricHTML('Leave duration', `${s.leaveFortnights} fts`,
      `${s.leaveWeeks} weeks · back ${fmtDate(s.leaveEndDate)}`));
    cards.push(metricHTML('Lowest fortnight', s.lowest ? aud0.format(s.lowest.net) : '—',
      s.lowest ? `${esc(s.lowest.phase)} · ${fmtDate(s.lowest.date)}` : 'no leave fortnights'));
    cards.push(metricHTML('Deduction tail after return',
      s.tailFortnights > 0 ? `${s.tailFortnights} fts` : 'None',
      s.dedTotal > 0 ? `${aud2.format(s.dedPerFt)}/ft · ${aud0.format(s.dedTotal)} total cost` : 'no purchased leave'));
    if (s.phase1Uplift != null) {
      cards.push(metricHTML('Phase-1 uplift', `+${aud0.format(s.phase1Uplift)}`,
        'purchased leave first vs straight to PPL', 'pos'));
    }
    cards.push(metricHTML('Annual leave on return', `${num1.format(s.alBalanceOnReturn)} days`,
      `opened with ${num1.format(s.alOpening)} days`));
    return `<div class="metrics">${cards.join('')}</div>`;
  }

  function personChartHTML(sim) {
    const bars = sim.rows.map(r => ({
      xLabel: fmtDateShort(r.date),
      title: `#${r.f + 1} · ${fmtDate(r.date)} · ${r.phase}\n`
        + `Net ${aud2.format(r.net)}\n`
        + `Employer gross ${aud2.format(r.employerGross)}`
        + (r.clGross > 0 ? ` + Centrelink ${aud2.format(r.clGross)}` : '')
        + (r.deduction > 0 ? `\nPurchased-leave deduction −${aud2.format(r.deduction)}` : ''),
      segments: [{ v: Math.max(0, r.net), color: barColor(r) }],
    }));
    const present = new Set();
    sim.rows.forEach(r => r.phases.forEach(p => present.add(p)));
    const legend = Object.keys(PHASE_COLORS).filter(p => present.has(p))
      .map(p => ({ label: p, color: PHASE_COLORS[p] }));
    legend.push({ label: 'Full-pay net (baseline)', dash: true });
    return `<div class="card chart-card">${chartSVG(bars, { baseline: sim.baseline.net })}${legendHTML(legend)}</div>`;
  }

  function accrualTableHTML(sim) {
    const rows = sim.phaseSummary.map(ps => `
      <tr><td>${esc(ps.phase)}</td><td>${ps.weeks}</td>
      <td>${num1.format(ps.accrued)}</td><td>${num1.format(ps.consumed)}</td>
      <td>${num1.format(ps.balEnd)}</td></tr>`).join('');
    return `<h2 class="section-title">Annual leave accrual</h2>
    <div class="card table-wrap"><table>
      <thead><tr><th>Phase</th><th>Weeks</th><th>Accrued (days)</th><th>Used (days)</th><th>Balance at end (days)</th></tr></thead>
      <tbody>
        <tr><td>Opening balance at leave start</td><td>—</td><td>—</td><td>—</td><td>${num1.format(sim.summary.alOpening)}</td></tr>
        ${rows}
      </tbody></table></div>`;
  }

  function detailTableHTML(sim) {
    const hecsOn = !!sim.cfg.hecs;
    const body = sim.rows.map(r => {
      const accent = barColor(r);
      const diff = r.vsBaseline;
      return `<tr class="${r.isLeave ? 'leave-row' : ''}" style="--row-accent:${accent}">
        <td>${r.f + 1}</td><td>${fmtDate(r.date)}</td>
        <td><span class="phase-dot" style="background:${accent}"></span>${esc(r.phase)}</td>
        <td>${aud2.format(r.employerGross)}</td>
        <td>${r.clGross > 0 ? aud2.format(r.clGross) : '—'}</td>
        <td>${r.deduction > 0 ? '−' + aud2.format(r.deduction) : '—'}</td>
        <td>${aud2.format(r.taxable)}</td>
        <td>${aud2.format(r.tax + r.medicare)}</td>
        ${hecsOn ? `<td>${r.hecs > 0 ? aud2.format(r.hecs) : '—'}</td>` : ''}
        <td><strong>${aud2.format(r.net)}</strong></td>
        <td class="${diff < -0.5 ? 'neg' : diff > 0.5 ? 'pos' : ''}">${diff >= 0 ? '+' : '−'}${aud0.format(Math.abs(diff))}</td>
        <td>${num1.format(r.alBal)}</td>
      </tr>`;
    }).join('');
    const lt = sim.rows.filter(r => r.isLeave);
    const sum = f => lt.reduce((s, r) => s + f(r), 0);
    const foot = `<tr><td colspan="3">Leave period totals (${lt.length} fts)</td>
      <td>${aud0.format(sum(r => r.employerGross))}</td>
      <td>${aud0.format(sum(r => r.clGross))}</td>
      <td>−${aud0.format(sum(r => r.deduction))}</td>
      <td>${aud0.format(sum(r => r.taxable))}</td>
      <td>${aud0.format(sum(r => r.tax + r.medicare))}</td>
      ${hecsOn ? `<td>${aud0.format(sum(r => r.hecs))}</td>` : ''}
      <td>${aud0.format(sum(r => r.net))}</td><td></td><td></td></tr>`;
    return `<h2 class="section-title">Fortnight detail</h2>
    <div class="card table-wrap"><table>
      <thead><tr><th>#</th><th>Date</th><th>Phase</th><th>Gross</th><th>C&rsquo;link</th>
      <th>Deduction</th><th>Taxable</th><th title="Income tax less LITO, plus Medicare levy">Tax + Medicare</th>
      ${hecsOn ? '<th>HECS</th>' : ''}<th>Net</th><th>vs full pay</th><th>AL days</th></tr></thead>
      <tbody>${body}</tbody><tfoot>${foot}</tfoot></table></div>`;
  }

  function renderPerson(key, sim) {
    document.getElementById(`out-${key}`).innerHTML =
      personMetricsHTML(sim)
      + `<h2 class="section-title">Net income per fortnight</h2>`
      + personChartHTML(sim)
      + accrualTableHTML(sim)
      + detailTableHTML(sim);
  }

  /* ---- household view ----------------------------------------------------------- */

  function renderHousehold(hh, simA, simB) {
    const s = hh.summary;
    const nameA = state.a.name || 'Person A';
    const nameB = state.b.name || 'Person B';

    const metrics = `<div class="metrics">${[
      metricHTML('Household net over leave window', aud0.format(s.totalNet),
        `${fmtDate(s.winStart)} – ${fmtDate(s.winEnd)} (${s.windowFortnights} fts)`),
      metricHTML('Lowest household fortnight', s.lowest ? aud0.format(s.lowest.total) : '—',
        s.lowest ? fmtDate(s.lowest.date) : ''),
      metricHTML('Both on leave at once', `${s.overlapFt} fts`,
        s.overlapFt > 0 ? `${s.overlapFt * 2} weeks of overlap` : 'no overlap'),
      metricHTML(`${esc(nameA)} · net during leave`, aud0.format(simA.summary.totalNetLeave),
        `${simA.summary.leaveFortnights} fts on leave`),
      metricHTML(`${esc(nameB)} · net during leave`, aud0.format(simB.summary.totalNetLeave),
        `${simB.summary.leaveFortnights} fts on leave`),
    ].join('')}</div>`;

    const bars = hh.cells.map(c => ({
      xLabel: fmtDateShort(c.date),
      title: `${fmtDate(c.date)}\n${nameA}: ${aud2.format(c.a.net)} (${c.a.phase})\n`
        + `${nameB}: ${aud2.format(c.b.net)} (${c.b.phase})\nHousehold: ${aud2.format(c.total)}`,
      segments: [
        { v: Math.max(0, c.a.net), color: PERSON_COLORS.a },
        { v: Math.max(0, c.b.net), color: PERSON_COLORS.b },
      ],
    }));
    const baselineHH = simA.baseline.net + simB.baseline.net;
    const chart = `<div class="card chart-card">${chartSVG(bars, { baseline: baselineHH })}${legendHTML([
      { label: nameA, color: PERSON_COLORS.a },
      { label: nameB, color: PERSON_COLORS.b },
      { label: 'Both at full pay (baseline)', dash: true },
    ])}</div>`;

    const tableRows = hh.cells.map(c => `<tr class="${c.a.isLeave || c.b.isLeave ? 'leave-row' : ''}"
      style="--row-accent:${c.a.isLeave || c.b.isLeave ? '#0f766e' : 'transparent'}">
      <td>${c.f + 1}</td><td>${fmtDate(c.date)}</td>
      <td>${esc(c.a.phase)}</td><td>${aud2.format(c.a.net)}</td>
      <td>${esc(c.b.phase)}</td><td>${aud2.format(c.b.net)}</td>
      <td><strong>${aud2.format(c.total)}</strong></td></tr>`).join('');

    document.getElementById('out-h').innerHTML = metrics
      + `<h2 class="section-title">Household net income per fortnight</h2>` + chart
      + `<h2 class="section-title">Fortnight detail</h2>
      <div class="card table-wrap"><table>
        <thead><tr><th>#</th><th>Date</th><th>${esc(nameA)} phase</th><th>${esc(nameA)} net</th>
        <th>${esc(nameB)} phase</th><th>${esc(nameB)} net</th><th>Household net</th></tr></thead>
        <tbody>${tableRows}</tbody></table></div>`;
  }

  /* ---- assumptions tab ------------------------------------------------------------ */

  function renderAssumptions() {
    const S = Tax.SETTINGS;
    const validation = [
      { label: '$5,200 full pay', gross: 5200, hecs: true, expected: '~$3,870 (after tax + HECS)' },
      { label: '$2,600 half pay (PPL)', gross: 2600, hecs: false, expected: '~$2,170' },
      { label: '$3,120 three-day return', gross: 3120, hecs: false, expected: '~$2,620' },
      { label: '$5,440.80 full pay', gross: 5440.80, hecs: false, expected: '~$4,050' },
      { label: '$2,720.40 half pay', gross: 2720.40, hecs: false, expected: '~$2,270' },
    ].map(c => {
      const t = Tax.netFromGrossFt(c.gross, c.hecs);
      return `<tr><td>${esc(c.label)}</td><td>${aud2.format(c.gross)}</td>
        <td>${aud2.format(t.net)}</td><td>${esc(c.expected)}</td></tr>`;
    }).join('');

    const brackets = S.brackets.map((b, i) => {
      const lo = i === 0 ? 0 : S.brackets[i - 1].upTo + 1;
      const range = b.upTo === Infinity
        ? `$${lo.toLocaleString('en-AU')}+`
        : `$${lo.toLocaleString('en-AU')} – $${b.upTo.toLocaleString('en-AU')}`;
      return `<tr><td>${range}</td><td>${(b.rate * 100).toFixed(0)}%</td></tr>`;
    }).join('');

    document.getElementById('assumptions').innerHTML = `
      <div class="callout"><strong>This tool provides estimates only.</strong> Consult your payroll
      team and a financial adviser before making decisions. Confirm Centrelink eligibility and
      payment rates with Services Australia, and your leave entitlements against your enterprise
      agreement.</div>

      <h2>Tax settings — ${esc(S.taxYear)}</h2>
      <div class="card table-wrap"><table>
        <thead><tr><th>Taxable income</th><th>Marginal rate</th></tr></thead>
        <tbody>${brackets}</tbody></table></div>
      <ul>
        <li><strong>LITO:</strong> $${S.lito.maxOffset} up to $${S.lito.fullUpTo.toLocaleString('en-AU')},
          tapering at 5c then 1.5c per $1; nil above ≈ $66,667.</li>
        <li><strong>Medicare levy:</strong> ${(S.medicare.rate * 100).toFixed(0)}% of taxable income, with the
          single low-income shade-in from $${S.medicare.lowIncomeThreshold.toLocaleString('en-AU')}
          (10c per $1 over the threshold, capped at 2%).</li>
        <li><strong>HECS/HELP (marginal system from 1 Jul 2025):</strong> nil to
          $${S.help.threshold.toLocaleString('en-AU')}; 15c per $1 to $${S.help.band1Top.toLocaleString('en-AU')};
          $${S.help.band1Repayment.toLocaleString('en-AU')} + 17c per $1 to $${S.help.band2Top.toLocaleString('en-AU')};
          10% of repayment income above that.</li>
      </ul>

      <h2>How the model works</h2>
      <ul>
        <li>Each fortnight's taxable pay is annualised (× 26) to find tax, Medicare and HECS, then
          converted back to a fortnightly figure — the same idea as PAYG withholding. Your actual
          end-of-year tax depends on total annual income across all phases, so a year that mixes
          full pay and leave will usually produce a <em>refund</em> at tax time relative to these figures.</li>
        <li>The simulation runs week-by-week internally (so odd numbers of weeks work) and pays in
          fortnights. Phases run: purchased leave → employer PPL → annual leave → Centrelink
          PPL/unpaid → return to work.</li>
        <li>Purchased-leave deductions are pre-tax, spread over 26 fortnights from the purchase
          date; they defer in fortnights with no employer pay and continue after return until repaid.</li>
        <li>Annual leave accrues during every week with employer pay (full rate during leave,
          pro-rata by FTE after return) and is consumed at 5 days/week at full pay or 2.5 days/week
          at half pay.</li>
        <li>Centrelink Parental Leave Pay is modelled as taxable income at the weekly rate you set.
          Income/work/residency tests and the rules for sharing days between parents are
          <em>not</em> enforced — check your eligibility.</li>
        <li>Household view aligns both people on a calendar fortnight grid anchored to the earlier
          timeline; before leave each person contributes full-time net pay, and after their
          simulated window, their post-return net.</li>
        <li><strong>Not modelled:</strong> superannuation (employer PPL counts as service under both
          EAs, so super continues — it just isn't displayed), salary packaging, leave loading,
          Family Tax Benefit, Child Care Subsidy, and payroll rounding.</li>
      </ul>

      <h2>Validation against prior modelling</h2>
      <div class="card table-wrap"><table>
        <thead><tr><th>Scenario</th><th>Gross/ft</th><th>This tool</th><th>Prior estimate</th></tr></thead>
        <tbody>${validation}</tbody></table></div>
      <p>Computed figures apply the 2025–26 rules above exactly. The prior estimates were
      approximations; the largest gap is the $5,200 + HECS case, where the prior figure
      (~$3,870) is close to the <em>no-HECS</em> net — under the new marginal HECS system,
      $135,200 of annualised income attracts about $401 per fortnight in HECS, giving
      ${aud0.format(Tax.netFromGrossFt(5200, true).net)} net.</p>`;
  }

  /* ---- orchestration ----------------------------------------------------------------- */

  function recalc() {
    const simA = App.simulatePerson(engineCfg(state.a));
    const simB = App.simulatePerson(engineCfg(state.b));
    renderPerson('a', simA);
    renderPerson('b', simB);
    renderHousehold(App.simulateHousehold(simA, simB), simA, simB);
  }

  function updateLabels() {
    document.getElementById('tab-a').textContent = state.a.name || 'Person A';
    document.getElementById('tab-b').textContent = state.b.name || 'Person B';
    document.getElementById('panel-a').dataset.printTitle = state.a.name || 'Person A';
    document.getElementById('panel-b').dataset.printTitle = state.b.name || 'Person B';
  }

  function buildForm(key) {
    const host = document.getElementById(`form-${key}`);
    host.innerHTML = personFormHTML(key);
    syncForm(key);
  }

  function init() {
    buildForm('a');
    buildForm('b');
    renderAssumptions();
    updateLabels();
    recalc();

    document.querySelectorAll('.person-form').forEach(form => {
      form.addEventListener('input', onFieldChange);
      form.addEventListener('change', onFieldChange);
      form.addEventListener('click', e => {
        const key = e.target.dataset && e.target.dataset.reset;
        if (!key) return;
        state[key] = key === 'a' ? defaultA() : defaultB();
        buildForm(key);
        updateLabels();
        recalc();
        save();
      });
    });

    document.querySelector('.tabs').addEventListener('click', e => {
      const btn = e.target.closest('button[data-tab]');
      if (!btn) return;
      document.querySelectorAll('.tabs button[data-tab]').forEach(b =>
        b.classList.toggle('active', b === btn));
      document.querySelectorAll('.panel').forEach(p =>
        p.classList.toggle('active', p.id === `panel-${btn.dataset.tab}`));
    });

    const printBtn = document.getElementById('printBtn');
    if (printBtn) printBtn.addEventListener('click', () => window.print());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
