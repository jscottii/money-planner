const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/engine.js');

const base = () => {
  const s = E.defaultState();
  s.hh.tithePct = 0; s.hh.parents = 0;
  for (const k of Object.keys(s.hh.fixed)) s.hh.fixed[k] = 0;
  s.hh.premiumsMonthly = 0; s.hh.hsaAnnual = 0; s.hh.dcfsa = 0;
  s.people.forEach(p => { p.k401Pct = 0; p.soloEmployee = 0; p.soloEmployerPct = 0; p.payslip = null; });
  return s;
};

test('zero income gives zero tax and no NaN', () => {
  const s = base();
  s.people.forEach(p => p.segments = [{ type: 'none', from: 1, to: 12, ui: false }]);
  const r = E.compute(s);
  assert.strictEqual(r.annual.totalTax, 0);
  assert.strictEqual(r.annual.gross, 0);
  for (const m of r.months) assert.ok(Number.isFinite(m.leftover));
});

test('W-2 only: FICA is 7.65% under the wage base', () => {
  const s = base();
  s.people[0].segments = [{ type: 'none', from: 1, to: 12, ui: false }];
  s.people[1].segments = [{ type: 'w2', from: 1, to: 12, salary: 182000 }];
  const r = E.compute(s);
  assert.ok(Math.abs(r.annual.fica - 182000 * 0.0765) < 1);
  assert.strictEqual(r.annual.se, 0);
});

test('SE social security limited by W-2 wages already over the base', () => {
  const s = base();
  s.people[0].segments = [
    { type: '1099', from: 1, to: 3, rate: 100, hours: 40, expenses: 0 },
    { type: 'w2', from: 4, to: 12, salary: 300000 }
  ];
  s.people[1].segments = [{ type: 'none', from: 1, to: 12, ui: false }];
  const r = E.compute(s);
  const net = 100 * 40 * 52 / 12 * 3;
  // W-2 wages 225k > base 192,300, so SE pays only 2.9% Medicare on 92.35%
  assert.ok(Math.abs(r.annual.se - net * 0.9235 * 0.029) < 1);
});

test('Roth verdict says backdoor when MAGI over phase-out', () => {
  const s = base();
  const r = E.compute(s);
  assert.ok(r.annual.magi > 260000);
  assert.strictEqual(r.verdicts.roth.status, 'backdoor');
});

test('unemployment is federally taxable, CA exempt', () => {
  const s = base();
  s.people[0].segments = [{ type: 'none', from: 1, to: 12, ui: true, uiWeekly: 450 }];
  s.people[1].segments = [{ type: 'none', from: 1, to: 12, ui: false }];
  const r = E.compute(s);
  assert.ok(r.annual.ui > 0 && r.annual.ui <= 450 * 26 + 1);
  assert.strictEqual(r.annual.ca, 0);
});

test('CSV parser handles quotes and debit/credit columns', () => {
  const csv = 'Date,Description,Debit,Credit\n01/03/2027,"PG&E, Utility",120.50,\n01/05/2027,Payroll ACME,,7000';
  const rows = E.parseCSV(csv);
  const tx = E.normalizeTx(rows);
  assert.strictEqual(tx.length, 2);
  assert.strictEqual(tx[0].amount, -120.5);
  assert.strictEqual(tx[1].amount, 7000);
});

test('Rocket Money style positive expenses are flipped', () => {
  const csv = 'Date,Name,Amount,Category\n2027-01-02,Safeway,85.10,Groceries\n2027-01-03,Safeway,40,Groceries\n2027-01-15,Paycheck,-6000,Income';
  const tx = E.normalizeTx(E.parseCSV(csv));
  assert.ok(tx.find(t => t.desc === 'Safeway').amount < 0);
  assert.strictEqual(E.categorize(tx[0]), 'food');
});

test('summary averages over calendar months covered', () => {
  const tx = [{date:'2027-01-03',desc:'Rent',amount:-4300,cat:''},{date:'2027-02-03',desc:'Rent',amount:-4300,cat:''}];
  const s = E.summarizeTx(tx);
  assert.strictEqual(s.months, 2);
  assert.strictEqual(s.monthly.housing, -4300);
});

test('tax figures can be overridden and reset', () => {
  E.setTaxFigures({ fedStd: 40000, caBrackets: [[10000, .01], [null, .05]] });
  assert.strictEqual(E.C.fedStd, 40000);
  assert.strictEqual(E.C.caBrackets[1][0], Infinity);
  E.setTaxFigures({});
  assert.strictEqual(E.C.fedStd, 33200);
  assert.strictEqual(E.C.caBrackets.length, 9);
});

test('mortgage payment matches the standard formula', () => {
  assert.ok(Math.abs(E.payment(800000, .065, 30) - 5056.54) < 1);
});

test('college target and monthly need', () => {
  const c = E.college({ childAge: 3, costToday: 40000, inflation: .05, rate: .05, have: 0 });
  assert.strictEqual(c.until, 15);
  assert.ok(c.cost > 160000 * 2);
  assert.ok(c.needMonthly > 500 && c.needMonthly < 2000);
});

test('home scenario sets housing, property tax and interest', () => {
  const s = E.defaultState();
  const h = E.home(s, { price: 1200000, downPct: 20, rate: 6.5, years: 30, taxPct: 1.25, insurance: 2400, hoa: 0, closingPct: 3 });
  assert.ok(Math.abs(h.loan - 960000) < 1);
  assert.strictEqual(h.scenario.hh.propertyTax, 15000);
  assert.ok(h.interest > 60000);
});

test('giving room is zero when targets eat the leftover', () => {
  const s = E.defaultState();
  const g = E.givingRoom(s, { retirePct: 100 });
  assert.strictEqual(g.extraGift, 0);
});
