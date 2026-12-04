const test = require('node:test');
const assert = require('node:assert');
const R = require('../js/readers.js');

const ADP = `ACME CORP Earnings Statement
Period Beginning: 01/01/2027 Period Ending: 01/14/2027 Pay Date: 01/17/2027
Earnings rate hours this period year to date
Regular 87.5000 80.00 7,000.00 7,000.00
Gross Pay $7,000.00 7,000.00
Statutory Deductions this period year to date
Federal Income Tax -812.45 812.45
Social Security Tax -415.40 415.40
Medicare Tax -97.15 97.15
CA State Income Tax -402.10 402.10
CA SDI Tax -91.00 91.00
Other Deductions
401K -700.00 700.00
Medical Pretax -125.00 125.00
Dental -12.50 12.50
Net Pay $4,344.40`;

test('free reader pulls current-period values from an ADP-style stub', () => {
  const { vals, found } = R.parsePayslip(ADP);
  assert.strictEqual(vals.gross, 7000);
  assert.strictEqual(vals.fed, 812.45);
  assert.strictEqual(vals.ss, 415.4);
  assert.strictEqual(vals.med, 97.15);
  assert.strictEqual(vals.ca, 402.1);
  assert.strictEqual(vals.sdi, 91);
  assert.strictEqual(vals.k401, 700);
  assert.strictEqual(vals.premiums, 137.5);
  assert.strictEqual(vals.net, 4344.4);
  assert.strictEqual(vals.periodsPerYear, 26);
  assert.strictEqual(vals.payDate, '2027-01-17');
  assert.ok(found.includes('gross'));
});

test('Roth 401k is not counted as pre-tax 401k', () => {
  const { vals } = R.parsePayslip('Gross Pay 5,000.00\nRoth 401(k) 300.00 300.00\nFederal Withholding 500.00');
  assert.strictEqual(vals.k401, undefined);
});

test('statement lines with section signs', () => {
  const txt = 'Statement period Jan 2027\nDeposits and Additions\n01/05 Payroll ACME 7,000.00\nElectronic Withdrawals\n01/03 PG&E Web Online 120.50 4,512.33\n01/09 Toyota Financial 550.00';
  const tx = R.parseStatement(txt, 2027);
  assert.strictEqual(tx.length, 3);
  assert.strictEqual(tx[0].amount, 7000);
  assert.strictEqual(tx[1].amount, -120.5);
  assert.strictEqual(tx[2].date, '2027-01-09');
});

test('Gusto-style stub', () => {
  const g = `Gusto Pay Stub Pay period: 01/01/2027 - 01/15/2027 Pay Day: 01/20/2027
Gross Earnings $7,583.33 $7,583.33
Employee Taxes
Federal Income Tax $1,010.22 $1,010.22
Social Security $470.17 $470.17
Medicare $109.96 $109.96
CA Income Tax $455.80 $455.80
CA SDI $98.58 $98.58
Pre-Tax Deductions
401(k) $758.33 $758.33
Medical $140.00 $140.00
Net Pay $4,540.27 $4,540.27`;
  const { vals } = R.parsePayslip(g);
  assert.strictEqual(vals.gross, 7583.33);
  assert.strictEqual(vals.fed, 1010.22);
  assert.strictEqual(vals.ca, 455.8);
  assert.strictEqual(vals.sdi, 98.58);
  assert.strictEqual(vals.periodsPerYear, 24);
});

test('Workday/Paychex-style labels', () => {
  const w = `Pay Period Begin 01/01/2027 Pay Period End 01/14/2027 Check Date 01/16/2027
Total Earnings 7,000.00 7,000.00
Fed Inc Tax 800.00 800.00
OASDI 434.00 434.00
Medicare 101.50 101.50
State Tax - CA 390.00 390.00
CA VPDI 84.00 84.00
Net Pay 5,190.50`;
  const { vals } = R.parsePayslip(w);
  assert.strictEqual(vals.gross, 7000);
  assert.strictEqual(vals.fed, 800);
  assert.strictEqual(vals.ss, 434);
  assert.strictEqual(vals.ca, 390);
  assert.strictEqual(vals.sdi, 84);
  assert.strictEqual(vals.periodsPerYear, 26);
  assert.strictEqual(vals.payDate, '2027-01-16');
});
