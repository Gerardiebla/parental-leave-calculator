/* ============================================================================
 * tax.js — Australian resident personal tax calculations, 2025–26
 * ----------------------------------------------------------------------------
 * Implements:
 *   - Resident income tax brackets (2025–26)
 *   - Low Income Tax Offset (LITO)
 *   - Medicare levy (2%) with the low-income shade-in for singles
 *   - HECS/HELP repayments under the NEW marginal system (from 1 July 2025)
 *
 * Approach: each fortnight's gross is annualised (× 26) to find the applicable
 * rates, then the annual liability is divided back by 26. This mirrors how
 * the app models a "steady state" fortnight and will differ slightly from
 * ATO PAYG withholding schedules and from the end-of-year reconciliation
 * (where actual annual income across mixed phases determines the final bill).
 * ========================================================================== */

(function (global) {
  'use strict';

  const SETTINGS = {
    taxYear: '2025–26',

    // Resident income tax brackets. Each entry: tax applies at `rate`
    // to income above the previous bracket's `upTo`, up to this `upTo`.
    brackets: [
      { upTo: 18200,    rate: 0    },
      { upTo: 45000,    rate: 0.16 },
      { upTo: 135000,   rate: 0.30 },
      { upTo: 190000,   rate: 0.37 },
      { upTo: Infinity, rate: 0.45 },
    ],

    // Low Income Tax Offset
    lito: {
      maxOffset: 700,
      fullUpTo: 37500,    // full $700 at or below this income
      taper1Rate: 0.05,   // reduces 5c per $1 from 37,501–45,000
      taper1UpTo: 45000,
      taper2Rate: 0.015,  // reduces 1.5c per $1 from 45,001 until exhausted (~66,667)
    },

    // Medicare levy with the standard low-income reduction for singles.
    // Below the threshold: nil. Above it the levy shades in at 10c per $1
    // over the threshold, capped at 2% of taxable income.
    medicare: {
      rate: 0.02,
      lowIncomeThreshold: 27222, // singles threshold (most recently legislated; indexed annually)
      shadeInRate: 0.10,
    },

    // HECS/HELP — marginal repayment system from 1 July 2025
    help: {
      threshold: 67000,     // no repayment at or below this
      rate1: 0.15,          // 15c per $1 between 67,001 and 125,000
      band1Top: 125000,
      band1Repayment: 8700, // repayment accumulated at the top of band 1
      rate2: 0.17,          // 17c per $1 between 125,001 and 179,285
      band2Top: 179285,
      flatRate: 0.10,       // above 179,285: 10% of total repayment income
    },
  };

  /** Gross income tax (before offsets) on annual taxable income. */
  function incomeTax(annual) {
    let tax = 0;
    let prev = 0;
    for (const b of SETTINGS.brackets) {
      if (annual <= prev) break;
      const slice = Math.min(annual, b.upTo) - prev;
      tax += slice * b.rate;
      prev = b.upTo;
    }
    return Math.max(0, tax);
  }

  /** Low Income Tax Offset for annual taxable income. */
  function lito(annual) {
    const L = SETTINGS.lito;
    if (annual <= L.fullUpTo) return L.maxOffset;
    let offset = L.maxOffset;
    offset -= Math.max(0, Math.min(annual, L.taper1UpTo) - L.fullUpTo) * L.taper1Rate;
    offset -= Math.max(0, annual - L.taper1UpTo) * L.taper2Rate;
    return Math.max(0, offset);
  }

  /** Medicare levy with the low-income shade-in (singles). */
  function medicareLevy(annual) {
    const M = SETTINGS.medicare;
    if (annual <= M.lowIncomeThreshold) return 0;
    return Math.min(M.shadeInRate * (annual - M.lowIncomeThreshold), M.rate * annual);
  }

  /** HECS/HELP repayment under the post-July-2025 marginal system. */
  function helpRepayment(annual) {
    const H = SETTINGS.help;
    if (annual <= H.threshold) return 0;
    if (annual <= H.band1Top) return H.rate1 * (annual - H.threshold);
    if (annual <= H.band2Top) return H.band1Repayment + H.rate2 * (annual - H.band1Top);
    return H.flatRate * annual;
  }

  /**
   * Net fortnightly pay from gross fortnightly pay.
   * Annualises (× 26), computes annual liabilities, divides back by 26.
   * @param {number} grossFt  gross pay for the fortnight
   * @param {boolean} withHelp  whether the person has a HECS/HELP debt
   * @returns {{gross, annualised, tax, medicare, hecs, net}} all per-fortnight except `annualised`
   */
  function netFromGrossFt(grossFt, withHelp) {
    const gross = Math.max(0, grossFt || 0);
    const annual = gross * 26;
    const annualTax = Math.max(0, incomeTax(annual) - lito(annual));
    const annualMedicare = medicareLevy(annual);
    const annualHelp = withHelp ? helpRepayment(annual) : 0;
    return {
      gross,
      annualised: annual,
      tax: annualTax / 26,
      medicare: annualMedicare / 26,
      hecs: annualHelp / 26,
      net: gross - (annualTax + annualMedicare + annualHelp) / 26,
    };
  }

  const Tax = { SETTINGS, incomeTax, lito, medicareLevy, helpRepayment, netFromGrossFt };

  global.Tax = Tax;
  if (typeof module !== 'undefined' && module.exports) module.exports = Tax;
})(typeof window !== 'undefined' ? window : globalThis);
