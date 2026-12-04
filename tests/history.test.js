const test = require('node:test');
const assert = require('node:assert');
const H = require('../js/history-engine.js');

const accounts = [{ id: 'chk', type: 'checking' }, { id: 'sav', type: 'savings' }, { id: 'card', type: 'credit' }];

test('categorize uses rules first, then keywords with sign', () => {
  assert.strictEqual(H.categorize({ desc: 'SAFEWAY #1234', amt: -80 }), 'groceries');
  assert.strictEqual(H.categorize({ desc: 'ACME CORP PAYROLL', amt: 4000 }), 'payroll');
  assert.strictEqual(H.categorize({ desc: 'UBER EATS', amt: -30 }), 'dining');
  assert.strictEqual(H.categorize({ desc: 'UBER TRIP', amt: -18 }), 'transport');
  assert.strictEqual(H.categorize({ desc: 'Random Shop', amt: -10 }, [{ match: 'random shop', cat: 'kids' }]), 'kids');
});

test('transfers pair across accounts', () => {
  const tx = [{ id: 1, a: 'chk', d: '2026-03-01', amt: -1500 }, { id: 2, a: 'card', d: '2026-03-03', amt: 1500 }, { id: 3, a: 'chk', d: '2026-03-02', amt: -50 }];
  const ids = H.findTransfers(tx);
  assert.ok(ids.has(1) && ids.has(2) && !ids.has(3));
});

test('paycheck matches exact, split, partial and missing', () => {
  const slips = [
    { payDate: '2026-01-15', net: 4000 },
    { payDate: '2026-01-31', net: 4000 },
    { payDate: '2026-02-15', net: 4000 },
    { payDate: '2026-02-28', net: 4000 }
  ];
  const tx = [
    { id: 1, a: 'chk', d: '2026-01-15', amt: 4000, desc: 'ACME PAYROLL' },
    { id: 2, a: 'chk', d: '2026-01-30', amt: 3000, desc: 'ACME PAYROLL' }, { id: 3, a: 'sav', d: '2026-01-30', amt: 1000, desc: 'ACME PAYROLL' },
    { id: 4, a: 'chk', d: '2026-02-14', amt: 3500, desc: 'ACME DIR DEP' },
    { id: 5, a: 'chk', d: '2026-03-15', amt: 4000, desc: 'ACME PAYROLL' }
  ];
  const r = H.reconcile(slips, tx, accounts);
  assert.deepStrictEqual(r.results.map(x => x.status), ['found', 'found', 'partial', 'missing']);
  assert.strictEqual(r.results[2].missing, 500);
  assert.strictEqual(r.orphan.length, 1);
});

test('summary excludes transfers and suggests budgets', () => {
  const tx = [];
  for (let m = 1; m <= 6; m++) {
    const mm = String(m).padStart(2, '0');
    tx.push({ d: `2026-${mm}-02`, amt: -600, cat: 'groceries', desc: 'safeway' });
    tx.push({ d: `2026-${mm}-05`, amt: -500, cat: 'dining', desc: 'doordash' });
    tx.push({ d: `2026-${mm}-06`, amt: -15.99, cat: 'subscriptions', desc: 'NETFLIX.COM' });
    tx.push({ d: `2026-${mm}-10`, amt: -2000, cat: 'transfer', desc: 'card payment' });
    tx.push({ d: `2026-${mm}-15`, amt: 8000, cat: 'payroll', desc: 'payroll' });
  }
  const s = H.summarize(tx, 2026);
  assert.strictEqual(s.nMonths, 6);
  assert.ok(Math.abs(s.spend - 6 * 1115.99) < .01);
  const b = H.suggestBudgets(s);
  const dining = b.find(x => x.k === 'dining');
  assert.ok(dining.budget < 500 && dining.budget >= 300);
  assert.ok(b.find(x => x.k === 'subscriptions').budget <= 15.99);
  const rec = H.recurring(s.list);
  assert.ok(rec.find(r => /netflix/.test(r.name)));
  const plan = H.toPlanBuckets(b);
  assert.ok(plan.fixed.food > 0);
  assert.ok(H.insights(s, rec).length >= 2);
});

test('account types are guessed from export columns', () => {
  assert.strictEqual(H.guessType('Credit Card', 'Chase Sapphire'), 'credit');
  assert.strictEqual(H.guessType('', 'Ally Online Savings'), 'savings');
  assert.strictEqual(H.guessType('Investment', 'Fidelity Individual'), 'brokerage');
  assert.strictEqual(H.guessType('', 'Total Checking'), 'checking');
});

test('flows: pay destinations and spent vs saved', () => {
  const accounts = [{ id: 'c', name: 'Checking', type: 'checking' }, { id: 's', name: 'Savings', type: 'savings' }, { id: 'k', name: 'Card', type: 'credit' }];
  const tx = [
    { id: 1, a: 'c', d: '2026-01-15', amt: 3500, desc: 'ACME PAYROLL', cat: 'payroll' },
    { id: 2, a: 's', d: '2026-01-15', amt: 500, desc: 'ACME PAYROLL', cat: 'payroll' },
    { id: 3, a: 'k', d: '2026-01-10', amt: -800, desc: 'SAFEWAY', cat: 'groceries' },
    { id: 4, a: 'c', d: '2026-01-25', amt: -800, desc: 'CARD AUTOPAY', cat: 'transfer' },
    { id: 5, a: 'k', d: '2026-01-25', amt: 800, desc: 'PAYMENT THANK YOU', cat: 'transfer' },
    { id: 6, a: 'c', d: '2026-01-20', amt: -400, desc: 'CHURCH', cat: 'giving' },
    { id: 7, a: 'c', d: '2026-01-21', amt: -1000, desc: 'TO SAVINGS', cat: 'transfer' },
    { id: 8, a: 's', d: '2026-01-21', amt: 1000, desc: 'FROM CHECKING', cat: 'transfer' },
    { id: 9, a: 'c', d: '2026-01-22', amt: -300, desc: 'VANGUARD BUY', cat: 'savings' }
  ];
  const f = H.flows(tx, accounts, null, 2026);
  assert.strictEqual(f.payTotal, 4000);
  assert.strictEqual(f.payTo[0].name, 'Checking');
  assert.ok(Math.abs(f.payTo[1].share - .125) < 1e-9);
  assert.strictEqual(f.spent, 800);
  assert.strictEqual(f.given, 400);
  assert.strictEqual(f.savedTotal, 1800);
  assert.strictEqual(f.checking, 1000);
  assert.ok(Math.abs(f.unexplained) < .01);
});
