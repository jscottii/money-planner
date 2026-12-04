(function (root) {
'use strict';
// Tax constants. 2027 federal from IRS releases (Nov 2026); CA uses 2026 Schedule Y until FTB publishes 2027.
const C = {
  year: 2027,
  fedBrackets: [[25600, .10], [104050, .12], [218250, .22], [416650, .24], [529100, .32], [793650, .35], [Infinity, .37]],
  fedStd: 33200,
  ssBase: 192300, ssRate: .062, medRate: .0145, addlMedThreshold: 250000, addlMedRate: .009,
  k401: 25500, ira: 7500, rothLo: 250000, rothHi: 260000,
  hsaFamily: 9000, dcfsa: 7500,
  saltCap: 40804, saltPhase: 510050, saltFloor: 10000,
  charityFloor: .005, nonItemizerCharity: 2000,
  qbiThreshold: 416650, qbiRange: 150000,
  ctc: 2200, ctcPhase: 400000,
  caBrackets: [[22912, .01], [54314, .02], [85722, .04], [118996, .06], [150394, .08], [768218, .093], [921854, .103], [1536426, .113], [Infinity, .123]],
  caStd: 11800, caPersonalCredit: 316, caDependentCredit: 491, caSdi: .013, caMentalHealth: 1000000,
  uiMaxWeeks: 26
};

const n = v => (Number.isFinite(+v) ? +v : 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function bracketTax(income, brackets) {
  let tax = 0, prev = 0;
  for (const [top, rate] of brackets) {
    if (income <= prev) break;
    tax += (Math.min(income, top) - prev) * rate;
    prev = top;
  }
  return Math.max(0, tax);
}
function marginal(income, brackets) {
  for (const [top, rate] of brackets) if (income < top) return rate;
  return brackets[brackets.length - 1][1];
}

function defaultState() {
  return {
    v: 1, name: '2027 plan',
    people: [
      { name: 'Jon', k401Pct: 10, matchPct: 4, soloEmployee: 0, soloEmployerPct: 0, payslip: null,
        segments: [
          { type: '1099', from: 1, to: 3, rate: 125, hours: 40, expenses: 0 },
          { type: 'w2', from: 4, to: 12, salary: 190000 }
        ] },
      { name: 'Wife', k401Pct: 10, matchPct: 4, soloEmployee: 0, soloEmployerPct: 0, payslip: null,
        segments: [{ type: 'w2', from: 1, to: 12, salary: 182000 }] }
    ],
    hh: {
      kids: 1, tithePct: 10, titheBase: 'gross', parents: 700,
      fixed: { housing: 4500, cars: 1100, studentLoans: 400, childcare: 1800, insurance: 350, food: 1400, other: 1500 },
      fixedSource: 'sample',
      benefitsPerson: 1, premiumsMonthly: 300, hdhp: false, hsaAnnual: 0, dcfsa: 0,
      propertyTax: 0, mortgageInterest: 0,
      cashSavings: 0, emergencyMonths: 6, priorYearTax: 0, preTaxIRA: 0, sstb: true
    }
  };
}

function segFor(p, m) { return (p.segments || []).find(s => m >= n(s.from) && m <= n(s.to)); }

// Core annual tax calc from per-person annual totals
function taxes(state, opt = {}) {
  const hh = state.hh;
  const bp = n(hh.benefitsPerson);
  const per = state.people.map((p, i) => {
    let w2 = 0, se = 0, ui = 0, seExp = 0, w2Months = 0, uiWeeks = 0;
    const months = [];
    for (let m = 1; m <= 12; m++) {
      const s = segFor(p, m);
      const row = { w2: 0, se: 0, ui: 0 };
      if (s && s.type === 'w2') { row.w2 = n(s.salary) / 12; w2Months++; }
      else if (s && s.type === '1099' && !(opt.drop1099 === i)) { row.se = n(s.rate) * n(s.hours) * 52 / 12; seExp += n(s.expenses); }
      else if (s && s.type === 'none' && s.ui) {
        const wk = Math.min(52 / 12, C.uiMaxWeeks - uiWeeks);
        if (wk > 0) { row.ui = n(s.uiWeekly || 450) * wk; uiWeeks += wk; }
      }
      w2 += row.w2; se += row.se; ui += row.ui;
      months.push(row);
    }
    const ben = i === bp;
    const benefitMonths = ben ? w2Months : 0;
    const prem = ben ? n(hh.premiumsMonthly) * benefitMonths : 0;
    const hsa = ben && hh.hdhp && w2Months ? Math.min(n(hh.hsaAnnual), C.hsaFamily) : 0;
    const dcfsa = ben && w2Months ? Math.min(n(hh.dcfsa), C.dcfsa) : 0;
    const k401 = Math.min(w2 * n(p.k401Pct) / 100, C.k401);
    const sec125 = Math.min(w2, prem + hsa + dcfsa);
    const ficaWages = Math.max(0, w2 - sec125);
    const fedWages = Math.max(0, ficaWages - k401);
    const seNet = Math.max(0, se - seExp);
    const seBase = seNet * .9235;
    const ssRoom = Math.max(0, C.ssBase - ficaWages);
    const seTax = .124 * Math.min(seBase, ssRoom) + .029 * seBase;
    const halfSE = seTax / 2;
    const soloEmpMax = Math.max(0, Math.min(C.k401 - k401, seNet - halfSE));
    const soloEmp = Math.min(n(p.soloEmployee), soloEmpMax);
    const soloErMax = Math.max(0, .2 * (seNet - halfSE));
    const soloEr = soloErMax * clamp(n(p.soloEmployerPct), 0, 100) / 100;
    const fica = C.ssRate * Math.min(ficaWages, C.ssBase) + C.medRate * ficaWages;
    const sdi = C.caSdi * (ficaWages + hsa);
    return { i, name: p.name, w2, se, seNet, seExp, ui, months, w2Months, prem, hsa, dcfsa, k401, ficaWages, fedWages,
      seBase, seTax, halfSE, soloEmp, soloEmpMax, soloEr, soloErMax, fica, sdi, match: w2 * n(p.matchPct) / 100 };
  });

  const sum = k => per.reduce((a, p) => a + p[k], 0);
  const gross = sum('w2') + sum('se') + sum('ui');
  const titheBaseAmt = gross;
  const tithe = titheBaseAmt * n(hh.tithePct) / 100;
  const agi = Math.max(0, sum('fedWages') + sum('seNet') - sum('halfSE') - sum('soloEmp') - sum('soloEr') + sum('ui'));
  const magi = agi;

  // CA first (needed for SALT)
  const caAgi = Math.max(0, agi + sum('hsa') - sum('ui'));
  const caCharity = Math.min(tithe, .5 * caAgi);
  const caItemized = caCharity + n(hh.propertyTax) + n(hh.mortgageInterest);
  const caDed = Math.max(C.caStd, caItemized);
  const caTaxable = Math.max(0, caAgi - caDed);
  const caCredits = 2 * C.caPersonalCredit + n(hh.kids) * C.caDependentCredit;
  let ca = Math.max(0, bracketTax(caTaxable, C.caBrackets) - caCredits);
  if (caTaxable > C.caMentalHealth) ca += .01 * (caTaxable - C.caMentalHealth);
  const sdi = sum('sdi');

  // Federal deductions
  const cap = Math.max(C.saltFloor, C.saltCap - .3 * Math.max(0, magi - C.saltPhase));
  const saltPaid = ca + sdi + n(hh.propertyTax);
  const salt = Math.min(cap, saltPaid);
  const charity = Math.min(Math.max(0, tithe - C.charityFloor * agi), .6 * agi);
  const itemizedAmt = salt + charity + n(hh.mortgageInterest);
  const itemize = itemizedAmt > C.fedStd;
  const deduction = itemize ? itemizedAmt : C.fedStd + Math.min(C.nonItemizerCharity, tithe);
  const tiBeforeQbi = Math.max(0, agi - deduction);
  const qbiBase = Math.max(0, sum('seNet') - sum('halfSE') - sum('soloEmp') - sum('soloEr'));
  const qbiPct = clamp(1 - (tiBeforeQbi - C.qbiThreshold) / C.qbiRange, 0, 1);
  const qbi = Math.min(.2 * qbiBase * qbiPct, .2 * tiBeforeQbi);
  const taxable = Math.max(0, tiBeforeQbi - qbi);
  const regular = bracketTax(taxable, C.fedBrackets);
  const ctc = Math.max(0, n(hh.kids) * C.ctc - 50 * Math.ceil(Math.max(0, magi - C.ctcPhase) / 1000));
  const fedIncome = Math.max(0, regular - ctc);
  const medWages = sum('ficaWages') + sum('seBase');
  const addlMed = C.addlMedRate * Math.max(0, medWages - C.addlMedThreshold);
  const se = sum('seTax');
  const fica = sum('fica');
  const totalTax = fedIncome + addlMed + se + fica + ca + sdi;

  return { per, gross, tithe, agi, magi, caAgi, caTaxable, ca, sdi, cap, salt, saltPaid, charity, itemizedAmt, itemize,
    deduction, qbiBase, qbi, taxable, regular, ctc, fedIncome, addlMed, se, fica, totalTax,
    fedMarginal: marginal(taxable, C.fedBrackets), caMarginal: marginal(caTaxable, C.caBrackets) };
}

// Withholding estimate for one W-2 job at an annual rate (W-4 "married filing jointly", no step 2)
function estWithholding(annualFedWages) {
  const fed = bracketTax(Math.max(0, annualFedWages - C.fedStd), C.fedBrackets);
  const ca = Math.max(0, bracketTax(Math.max(0, annualFedWages - C.caStd), C.caBrackets) - 2 * C.caPersonalCredit);
  return { fed, ca };
}

function compute(state) {
  const t = taxes(state);
  const hh = state.hh;
  const fixedMonthly = Object.values(hh.fixed || {}).reduce((a, v) => a + n(v), 0);

  // Withholding per person
  let withholding = 0;
  const wh = t.per.map((pp, i) => {
    const p = state.people[i];
    if (!pp.w2Months) return { fed: 0, ca: 0, source: 'none', monthly: 0 };
    const frac = pp.w2Months / 12;
    let fed, ca, source;
    const ps = p.payslip;
    if (ps && n(ps.periodsPerYear) > 0 && (n(ps.fed) || n(ps.ca))) {
      fed = n(ps.fed) * n(ps.periodsPerYear) * frac; ca = n(ps.ca) * n(ps.periodsPerYear) * frac; source = 'pay slip';
    } else {
      const annualRate = pp.fedWages / frac;
      const e = estWithholding(annualRate);
      fed = e.fed * frac; ca = e.ca * frac; source = 'estimate';
    }
    withholding += fed + ca;
    return { fed, ca, source, monthly: (fed + ca) / pp.w2Months };
  });

  // 1099 set-aside = extra total tax caused by each person's 1099 income
  let setAsideTotal = 0;
  const setAside = t.per.map((pp, i) => {
    if (!pp.se) return 0;
    const without = taxes(state, { drop1099: i });
    const extra = Math.max(0, t.totalTax - without.totalTax);
    setAsideTotal += extra;
    return extra / pp.se;
  });

  // Monthly cash flow
  const months = [];
  for (let m = 0; m < 12; m++) {
    let w2 = 0, se = 0, ui = 0, payroll = 0, pretax = 0, withheld = 0, reserve = 0;
    t.per.forEach((pp, i) => {
      const r = pp.months[m];
      w2 += r.w2; se += r.se; ui += r.ui;
      if (r.w2 && pp.w2Months) {
        const share = 1 / pp.w2Months;
        payroll += (pp.fica + pp.sdi) * share;
        pretax += (pp.k401 + pp.prem + pp.hsa + pp.dcfsa) * share;
        withheld += wh[i].monthly;
      }
      if (r.se) reserve += r.se * setAside[i];
    });
    const gross = w2 + se + ui;
    const tithe = gross * n(hh.tithePct) / 100;
    const takeHome = gross - payroll - pretax - withheld - reserve;
    const leftover = takeHome - tithe - n(hh.parents) - fixedMonthly;
    months.push({ m: m + 1, w2, se, ui, gross, payroll, pretax, withheld, reserve, takeHome, tithe, parents: n(hh.parents), fixed: fixedMonthly, leftover });
  }

  const solo = t.per.reduce((a, p) => a + p.soloEmp + p.soloEr, 0);
  const pretaxTotal = t.per.reduce((a, p) => a + p.k401 + p.hsa + p.dcfsa, 0) + solo;
  const paidIn = withholding + setAsideTotal;
  const owed = (t.fedIncome + t.addlMed + t.se + t.ca) - paidIn;

  // Quarterly estimates (annualized idea: follow when 1099/UI income arrives)
  const quarterRanges = [[1, 3, 'Apr 15, 2027'], [4, 5, 'Jun 15, 2027'], [6, 8, 'Sep 15, 2027'], [9, 12, 'Jan 15, 2028']];
  const incomeTaxDue = t.fedIncome + t.addlMed + t.se;
  const fedWithheld = wh.reduce((a, w) => a + w.fed, 0);
  const safeHarbor = n(hh.priorYearTax) > 0 ? Math.min(.9 * incomeTaxDue, (t.agi > 150000 ? 1.1 : 1) * n(hh.priorYearTax)) : .9 * incomeTaxDue;
  const fedNeed = Math.max(0, safeHarbor - fedWithheld);
  const caDueNeed = Math.max(0, .9 * t.ca - wh.reduce((a, w) => a + w.ca, 0));
  const seByQ = quarterRanges.map(([a, b]) => months.slice(a - 1, b).reduce((s, mm) => s + mm.se + mm.ui, 0));
  const seTot = seByQ.reduce((a, b) => a + b, 0);
  const caPattern = [.3, .4, 0, .3]; // CA estimated payments: 30/40/0/30
  const quarterly = quarterRanges.map(([a, b, due], q) => ({
    due,
    fed: seTot ? fedNeed * seByQ[q] / seTot : fedNeed / 4,
    ca: caDueNeed * caPattern[q]
  }));

  const annual = {
    gross: t.gross, w2: t.per.reduce((a, p) => a + p.w2, 0), seGross: t.per.reduce((a, p) => a + p.se, 0), ui: t.per.reduce((a, p) => a + p.ui, 0),
    fed: t.fedIncome, addlMed: t.addlMed, ca: t.ca, fica: t.fica, se: t.se, sdi: t.sdi, totalTax: t.totalTax,
    agi: t.agi, magi: t.magi, taxable: t.taxable, deduction: t.deduction, itemize: t.itemize, itemizedAmt: t.itemizedAmt,
    salt: t.salt, saltPaid: t.saltPaid, cap: t.cap, charity: t.charity, qbi: t.qbi, ctc: t.ctc,
    pretax: pretaxTotal, solo, match: t.per.reduce((a, p) => a + p.match, 0),
    tithe: months.reduce((a, m) => a + m.tithe, 0), parents: n(hh.parents) * 12, fixed: fixedMonthly * 12,
    withholding, setAsideTotal, owed, effRate: t.gross ? t.totalTax / t.gross : 0,
    fedMarginal: t.fedMarginal, caMarginal: t.caMarginal,
    leftover: months.reduce((a, m) => a + m.leftover, 0) - Math.max(0, owed),
    fixedMonthly, quarterly, wh, setAside
  };
  return { annual, months, per: t.per, verdicts: verdicts(state, t, annual) };
}

function money(v) { return '$' + Math.round(v).toLocaleString('en-US'); }

function verdicts(state, t, a) {
  const hh = state.hh;
  const v = {};
  const seNet = t.per.reduce((s, p) => s + p.seNet, 0);
  const seMonths = state.people.reduce((s, p) => s + (p.segments || []).filter(x => x.type === '1099').reduce((k, x) => k + (n(x.to) - n(x.from) + 1), 0), 0);
  const annualizedSE = seMonths ? seNet / seMonths * 12 : 0;

  v.roth = a.magi >= C.rothHi
    ? { status: 'backdoor', text: `Household MAGI is about ${money(a.magi)}, above the ${money(C.rothHi)} limit. Use a backdoor Roth: contribute ${money(C.ira)} each to a traditional IRA (nondeductible), then convert.` + (n(hh.preTaxIRA) > 0 ? ` Warning: ${money(hh.preTaxIRA)} of pre-tax IRA money makes part of each conversion taxable (pro-rata rule). Roll it into a 401(k) first.` : '') }
    : a.magi > C.rothLo
      ? { status: 'partial', text: `MAGI of ${money(a.magi)} is inside the ${money(C.rothLo)}–${money(C.rothHi)} phase-out. Direct Roth is partly allowed; a backdoor Roth avoids the math.` }
      : { status: 'direct', text: `MAGI of ${money(a.magi)} is under ${money(C.rothLo)}. You can each contribute ${money(C.ira)} directly to a Roth IRA.` };

  const soloRoom = t.per.reduce((s, p) => s + (p.soloEmpMax - p.soloEmp) + (p.soloErMax - p.soloEr), 0);
  v.solo = seNet > 0
    ? { status: 'yes', text: `You have ${money(seNet)} of 1099 income. A solo 401(k) could still shelter about ${money(soloRoom)} more (employee deferral shares the ${money(C.k401)} limit with any W-2 401(k) that year, plus an employer share near 20% of net self-employment income). At a ${Math.round((a.fedMarginal + a.caMarginal) * 100)}% combined marginal rate that saves about ${money(soloRoom * (a.fedMarginal + a.caMarginal))} in income tax. It can also take your old 401(k) as a rollover, which keeps IRAs clean for backdoor Roths. Open it by Dec 31, 2027 to make employee deferrals for 2027.` }
    : { status: 'no', text: 'No 1099 income in this scenario, so no solo 401(k).' };

  v.scorp = seNet <= 0
    ? { status: 'no', text: 'No self-employment income in this scenario.' }
    : annualizedSE < 100000 || seMonths < 12
      ? { status: 'no', text: `Not worth it now. ${seMonths} month(s) of 1099 work at about ${money(annualizedSE)} a year. An S-corp saves self-employment tax only on profit above a reasonable salary, and in California it costs at least $800 a year plus 1.5% franchise tax, payroll service fees and a separate tax return. It usually starts to pay when net profit is steadily above roughly $100k a year and will continue for years.` }
      : { status: 'maybe', text: `With about ${money(annualizedSE)} a year of steady profit, an S-corp may save money. Your W-2 wages already pass the Social Security base, so the saving is mostly the 2.9% Medicare portion. Get a CPA quote before electing.` };

  v.llc = { status: seNet > 0 ? 'maybe' : 'no', text: seNet > 0
    ? 'A single-member LLC changes nothing about your taxes; the IRS ignores it unless you elect S-corp. It adds liability protection for contract disputes, costs $800 a year in California franchise tax plus filing fees. For a short contract with good professional liability insurance and a solid contract, a sole proprietorship under your own name is usually fine.'
    : 'No business income in this scenario.' };

  v.trust = { status: 'maybe', text: 'Trusts do not lower your income tax. A revocable living trust matters in California mainly to avoid probate, which is slow and costly. If you own a home, it is worth doing with your wills and guardian choice for your daughter. An irrevocable trust for your parents only helps if they get means-tested benefits.' };

  v.hsa = hh.hdhp
    ? { status: 'yes', text: `On a high-deductible family plan you can put up to ${money(C.hsaFamily)} in an HSA. It lowers federal tax and payroll tax if done through payroll. California taxes HSA contributions and earnings, so the state saving is zero. Invest it and pay current medical bills from cash if you can.` }
    : { status: 'maybe', text: `Only possible on an HSA-qualified high-deductible plan. When choosing plans, compare: (premium difference + expected out-of-pocket) against the tax saving on ${money(C.hsaFamily)} (about ${money(C.hsaFamily * (a.fedMarginal + .0765))} federally). Both of you on one family plan through the employer with the cheaper family premium is usually best; you can't contribute to an HSA if either of you has a general-purpose health FSA.` };

  const bothWork = state.people.every(p => (p.segments || []).some(s => s.type !== 'none'));
  v.dcfsa = n(hh.fixed && hh.fixed.childcare) > 0
    ? { status: bothWork ? 'yes' : 'maybe', text: `${money(C.dcfsa)} of childcare can be paid pre-tax through a dependent care FSA, saving about ${money(C.dcfsa * (a.fedMarginal + a.caMarginal + .0765))}.` + (bothWork ? '' : ' Both spouses must be working or job hunting, so check eligibility for the months one of you is out of work.') }
    : { status: 'no', text: 'No childcare costs entered.' };

  v.qbi = seNet > 0
    ? { status: a.qbi > 0 ? 'yes' : 'no', text: a.qbi > 0 ? `Your 1099 income earns a qualified business income deduction of about ${money(a.qbi)} because taxable income stays under the phase-out.` : 'Taxable income is above the phase-out, so the QBI deduction is gone for consulting income.' }
    : { status: 'no', text: 'No 1099 income in this scenario.' };

  v.estimates = a.seGross > 0 || a.ui > 0
    ? { status: 'yes', text: `Hold back about ${Math.round((a.setAside.find(x => x) || 0) * 100)}% of each 1099 payment. Pay quarterly estimates (schedule below) or raise withholding on the W-2 paycheck, which the IRS treats as paid evenly all year.` }
    : { status: 'no', text: 'All income is W-2 in this scenario; check withholding with a pay slip instead.' };

  v.giving = { status: 'yes', text: a.itemize
    ? `You itemize (${money(a.itemizedAmt)} vs ${money(C.fedStd)} standard), so your tithe is deductible above the 0.5% AGI floor. Giving appreciated stock you've held over a year instead of cash skips capital gains tax and still deducts full value. A donor-advised fund helps if you want to front-load a big year, like a high-income year, and grant it out later.`
    : `You take the standard deduction, so only ${money(C.nonItemizerCharity)} of giving is deductible. Bunching two years of giving into one year through a donor-advised fund could push you over the standard deduction.` };

  const months = n(hh.emergencyMonths) || 6;
  const need = (a.fixedMonthly + n(hh.parents)) * months;
  v.emergency = n(hh.cashSavings) >= need
    ? { status: 'yes', text: `Emergency fund of ${money(hh.cashSavings)} covers ${months} months of fixed costs and parent support.` }
    : { status: 'no', text: `Target ${money(need)} (${months} months of fixed costs and parent support). You entered ${money(hh.cashSavings)}. Fill this before paying extra on low-rate debt.` };
  return v;
}

// ---------- Imports ----------
function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(x => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell); if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows;
}

function num(s) {
  if (s == null) return NaN;
  let t = String(s).trim(); if (!t) return NaN;
  let neg = /^\(.*\)$/.test(t) || /^-/.test(t) || /-$/.test(t);
  t = t.replace(/[^0-9.]/g, '');
  const v = parseFloat(t);
  return Number.isFinite(v) ? (neg ? -v : v) : NaN;
}

function normalizeTx(rows) {
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim().toLowerCase());
  const ACCT_COL = /^(account|institution)/;
  // exact header names first, then partial matches that aren't account/institution columns
  const find = (...names) => {
    for (const nm of names) { const i = head.indexOf(nm); if (i >= 0) return i; }
    return head.findIndex(h => !ACCT_COL.test(h) && names.some(nm => h.includes(nm)));
  };
  const di = find('date', 'transaction date', 'posting date', 'posted date', 'posted');
  const custom = head.indexOf('custom name');
  const desc = find('name', 'description', 'payee', 'merchant', 'memo');
  const amt = head.findIndex(h => h === 'amount' || (!ACCT_COL.test(h) && h.includes('amount')));
  const deb = find('debit', 'withdrawal');
  const cred = find('credit', 'deposit');
  const cat = find('category');
  const aName = head.findIndex(h => h === 'account name' || h === 'account');
  const aType = head.indexOf('account type');
  const aInst = head.findIndex(h => h === 'institution name' || h === 'institution');
  const aNum = head.findIndex(h => h === 'account number' || h === 'account mask' || h === 'mask');
  const isRocket = head.includes('custom name') || head.includes('ignored from') || (head.includes('name') && head.includes('category') && head.includes('amount'));
  let tx = rows.slice(1).map(r => {
    let amount;
    if (amt >= 0 && r[amt] !== undefined && String(r[amt]).trim() !== '') amount = num(r[amt]);
    else {
      const d = num(r[deb]), c = num(r[cred]);
      amount = (Number.isFinite(c) ? Math.abs(c) : 0) - (Number.isFinite(d) ? Math.abs(d) : 0);
    }
    const t = { date: (r[di] || '').trim(), desc: ((custom >= 0 && (r[custom] || '').trim()) || r[desc] || '').trim(), amount, cat: cat >= 0 ? (r[cat] || '').trim() : '' };
    if (aName >= 0 || aInst >= 0) {
      const last4 = aNum >= 0 ? String(r[aNum] || '').replace(/\D/g, '').slice(-4) : '';
      const nm = [(r[aInst] || '').trim(), (r[aName] || '').trim()].filter(Boolean).join(' ');
      t.acct = { key: (nm + '|' + last4).toLowerCase(), name: nm + (last4 ? ' ···' + last4 : ''), typeHint: aType >= 0 ? (r[aType] || '').trim() : '' };
    }
    return t;
  }).filter(t => Number.isFinite(t.amount) && t.amount !== 0);
  // Rocket Money (and some cards) list spending as positive: flip if most rows are positive and look like spending
  const pos = tx.filter(t => t.amount > 0).length;
  if (isRocket || (amt >= 0 && pos > tx.length * .7 && tx.some(t => /income|paycheck|payroll|deposit/i.test(t.desc + ' ' + t.cat) && t.amount < 0))) {
    tx = tx.map(t => ({ ...t, amount: -t.amount }));
  }
  return tx;
}

const RULES = [
  ['income', /payroll|paycheck|direct dep|salary|edd|unemployment|income|invoice payment|stripe transfer|deposit/i],
  ['transfer', /transfer|xfer|credit card payment|autopay payment|payment thank|zelle to self|venmo cashout/i],
  ['giving', /church|tithe|acts2|ministr|donat|charit|offering|givelify|tithe\.ly|pushpay|planning center/i],
  ['parents', /\bmom\b|\bdad\b|parents/i],
  ['housing', /rent|mortgage|hoa|property mgmt|apartment|landlord|escrow/i],
  ['cars', /auto loan|car loan|toyota financial|honda financial|ally auto|tesla|chase auto|capital one auto|carmax|lexus financial|vw credit/i],
  ['studentLoans', /student|nelnet|mohela|aidvantage|edfinancial|navient|dept of ed|great lakes/i],
  ['childcare', /daycare|day care|preschool|childcare|child care|nanny|kindercare|bright horizons|montessori/i],
  ['insurance', /insurance|geico|state farm|allstate|progressive|lemonade|kaiser|blue shield|aetna/i],
  ['food', /grocer|safeway|trader joe|costco|whole foods|nob hill|lucky|target|restaurant|doordash|uber eats|cafe|coffee|dining|food/i],
];
function categorize(t) {
  const hay = (t.cat + ' ' + t.desc);
  for (const [k, re] of RULES) if (re.test(hay)) return k;
  return t.amount > 0 ? 'income' : 'other';
}

function summarizeTx(tx, overrides = {}) {
  const dates = tx.map(t => new Date(t.date)).filter(d => !isNaN(d));
  // count the calendar months the statements cover
  const months = Math.max(1, new Set(dates.map(d => d.getFullYear() + '-' + d.getMonth())).size);
  const totals = {};
  tx.forEach((t, i) => {
    const k = overrides[i] || categorize(t);
    totals[k] = (totals[k] || 0) + t.amount;
  });
  const monthly = {};
  for (const k in totals) monthly[k] = totals[k] / months;
  return { months, totals, monthly };
}


// ---------- editable tax figures ----------
const cloneC = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.map(r => r.slice()) : v]));
const C_DEFAULT = cloneC(C);
// over: {key: number | [[top|null, rate], ...]}; null top means "and up"
function setTaxFigures(over) {
  const d = cloneC(C_DEFAULT);
  for (const k of Object.keys(C)) delete C[k];
  Object.assign(C, d);
  for (const [k, v] of Object.entries(over || {})) {
    if (!(k in C_DEFAULT)) continue;
    if (Array.isArray(C_DEFAULT[k])) {
      if (Array.isArray(v) && v.length) C[k] = v.map(([t, r]) => [t == null || t === '' ? Infinity : +t, +r]).sort((a, b) => a[0] - b[0]);
    } else if (Number.isFinite(+v)) C[k] = +v;
  }
  return C;
}

// ---------- long-range planning ----------
function project({ start = 0, annual = 0, years = 0, rate = .05, growth = .03 }) {
  const out = [start]; let b = start, c = annual;
  for (let y = 1; y <= years; y++) { b = b * (1 + rate) + c; c *= 1 + growth; out.push(b); }
  return out;
}
function payment(principal, annualRate, years) {
  const r = annualRate / 12, n = years * 12;
  if (!principal || !n) return 0;
  return r ? principal * r / (1 - Math.pow(1 + r, -n)) : principal / n;
}
// Monthly saving needed to reach target in `years` at `rate`
function monthlyFor(target, years, rate, have = 0) {
  const r = rate / 12, n = Math.max(1, Math.round(years * 12));
  const fvHave = have * Math.pow(1 + r, n);
  const need = Math.max(0, target - fvHave);
  return r ? need * r / (Math.pow(1 + r, n) - 1) : need / n;
}
function college({ childAge = 3, startAge = 18, costToday = 40000, years = 4, inflation = .05, rate = .05, have = 0, monthly = 0 }) {
  const until = Math.max(0, startAge - childAge);
  let cost = 0;
  for (let y = 0; y < years; y++) cost += costToday * Math.pow(1 + inflation, until + y);
  const r = rate / 12, n = until * 12;
  const fv = have * Math.pow(1 + r, n) + (r ? monthly * (Math.pow(1 + r, n) - 1) / r : monthly * n);
  return { until, cost, projected: fv, needMonthly: monthlyFor(cost, until, rate, have) };
}
function home(state, h, opts = {}) {
  const price = n(h.price), down = price * n(h.downPct) / 100, loan = price - down;
  const pi = payment(loan, n(h.rate) / 100, n(h.years) || 30);
  const propTax = price * n(h.taxPct) / 100;
  const monthly = pi + propTax / 12 + n(h.insurance) / 12 + n(h.hoa);
  const r = n(h.rate) / 100 / 12; let bal = loan, interest = 0;
  for (let m = 0; m < 12; m++) { const i = bal * r; interest += i; bal -= (pi - i); }
  const cashNeeded = down + price * n(h.closingPct) / 100;
  const s = JSON.parse(JSON.stringify(state));
  s.hh.fixed.housing = Math.round(monthly);
  s.hh.propertyTax = Math.round(propTax);
  s.hh.mortgageInterest = Math.round(Math.min(interest, interest * Math.min(1, 750000 / Math.max(loan, 1))));
  s.name = (opts.name || 'Buy a home') ;
  const before = compute(state), after = compute(s);
  return { down, loan, pi, monthly, propTax, interest, cashNeeded, scenario: s,
    leftoverBefore: before.annual.leftover / 12, leftoverAfter: after.annual.leftover / 12,
    taxBefore: before.annual.totalTax, taxAfter: after.annual.totalTax };
}
// How much more could be given while still meeting savings targets
function givingRoom(state, targets) {
  const r = compute(state), a = r.annual;
  // retirement target counts what already goes in pre-tax, the employer match and Roth IRAs
  const retireGap = Math.max(0, n(targets.retirePct) / 100 * a.gross - a.pretax - a.match - n(targets.roth));
  const saveTargets = retireGap + n(targets.roth) + (n(targets.college) + n(targets.house) + n(targets.emergency)) * 12;
  const spare = a.leftover - Math.max(0, saveTargets);
  const marg = a.itemize ? (a.fedMarginal + a.caMarginal) : a.caMarginal;
  // each extra dollar given costs (1 - tax saved)
  const extraGift = Math.max(0, spare) / Math.max(.01, 1 - marg);
  return { leftover: a.leftover, saveTargets, retireGap, spare, marginal: marg, extraGift,
    currentPct: a.gross ? a.tithe / a.gross : 0, possiblePct: a.gross ? (a.tithe + extraGift) / a.gross : 0, gross: a.gross, tithe: a.tithe };
}

const api = { C, C_DEFAULT, setTaxFigures, project, payment, monthlyFor, college, home, givingRoom, defaultState, compute, taxes, bracketTax, estWithholding, parseCSV, normalizeTx, categorize, summarizeTx, money };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PlannerEngine = api;
})(typeof window !== 'undefined' ? window : this);
