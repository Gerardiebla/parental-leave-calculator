/* ============================================================================
 * ea.js — Enterprise Agreement presets and Centrelink PPL defaults
 * ----------------------------------------------------------------------------
 * Presets pre-fill the person form; every value remains editable afterwards.
 * ========================================================================== */

(function (global) {
  'use strict';

  const EA_PRESETS = {
    DEWR: {
      id: 'DEWR',
      name: 'DEWR EA 2024–2027',
      description: 'Department of Employment and Workplace Relations',
      pplWeeks: 18,             // paid parental leave at full pay
      halfPayOption: true,      // PPL can be taken at half pay over double the duration
      maxPurchasedWeeks: 8,     // purchased leave cap per year
      alAccrualDaysPerYear: 20, // 4 weeks annual leave
      notes: 'Paid parental leave counts as service for all purposes including superannuation. '
        + 'Annual leave accrues during all paid leave periods.',
    },
    DTA: {
      id: 'DTA',
      name: 'DTA EA 2024–2027',
      description: 'Digital Transformation Agency',
      pplWeeks: 18,             // primary and secondary carers
      halfPayOption: true,
      maxPurchasedWeeks: 8,
      alAccrualDaysPerYear: 20,
      notes: 'Same paid parental leave entitlement for primary and secondary carers. '
        + 'Purchased leave and annual leave mechanics match DEWR.',
    },
    CUSTOM: {
      id: 'CUSTOM',
      name: 'Custom / Other EA',
      description: 'Enter all values manually',
      pplWeeks: 18,
      halfPayOption: true,
      maxPurchasedWeeks: 8,
      alAccrualDaysPerYear: 20,
      notes: 'All fields are manually configurable.',
    },
  };

  // Government (Centrelink) Paid Parental Leave — 2025–26 settings.
  // Paid at the national minimum wage and taxable. For children born or
  // adopted from 1 July 2025 the entitlement is 24 weeks (120 days), shared
  // between parents (rising to 26 weeks from July 2026). Income tests apply.
  const CENTRELINK_PPL = {
    defaultWeeks: 24,
    maxWeeksNote: '24 weeks (120 days) per child from 1 Jul 2025, shared between parents; 26 weeks from 1 Jul 2026',
    weeklyRate: 948.10,        // national minimum wage, 38h week, from 1 Jul 2025
    individualIncomeLimit: 180007,
    familyIncomeLimit: 373094,
    taxable: true,
  };

  global.EA_PRESETS = EA_PRESETS;
  global.CENTRELINK_PPL = CENTRELINK_PPL;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { EA_PRESETS, CENTRELINK_PPL };
  }
})(typeof window !== 'undefined' ? window : globalThis);
