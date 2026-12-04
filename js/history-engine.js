// Look-back analysis: categorize, find transfers, match paychecks to deposits, summarize spending, suggest budgets.
(function (root) {
'use strict';

const CATS = [
  // [key, label, kind]  kind: fixed (hard to change), flex (adjustable), nonspend
  ['housing', 'Rent or mortgage', 'fixed'], ['utilities', 'Utilities and phone', 'fixed'], ['groceries', 'Groceries', 'flex'],
  ['dining', 'Dining and takeout', 'flex'], ['transport', 'Gas, transit, parking', 'flex'], ['cars', 'Car loans', 'fixed'],
  ['insurance', 'Insurance', 'fixed'], ['childcare', 'Childcare and school', 'fixed'], ['kids', 'Kids', 'flex'],
  ['health', 'Health and medical', 'fixed'], ['shopping', 'Shopping', 'flex'], ['subscriptions', 'Subscriptions', 'flex'],
  ['entertainment', 'Entertainment', 'flex'], ['travel', 'Travel', 'flex'], ['personal', 'Personal care', 'flex'],
  ['studentLoans', 'Student loans', 'fixed'], ['giving', 'Giving', 'giving'], ['parents', 'Family support', 'giving'],
  ['fees', 'Fees and interest', 'flex'], ['taxes', 'Taxes', 'fixed'], ['other', 'Other spending', 'flex'],
  ['payroll', 'Paycheck', 'nonspend'], ['income', 'Other income', 'nonspend'], ['refund', 'Refund', 'nonspend'],
  ['transfer', 'Transfer between accounts', 'nonspend'], ['savings', 'Saving and investing', 'nonspend']
];
const LABEL = Object.fromEntries(CATS.map(([k, l]) => [k, l]));
const KIND = Object.fromEntries(CATS.map(([k, , t]) => [k, t]));
const SPEND = CATS.filter(c => c[2] !== 'nonspend').map(c => c[0]);

const RULES = [
  ['payroll', /payroll|direct dep|dir dep|salary|paycheck|adp\b|gusto|paychex|rippling|workday pay/i, 1],
  ['income', /\bedd\b|unemploy|interest paid|dividend|invoice|stripe transfer|deposit/i, 1],
  ['refund', /refund|return|reversal|cashback|credit adj/i, 1],
  ['transfer', /transfer|xfer|online banking|credit card payment|card payment|autopay|payment thank you|payment received|applecard payment|chase card|amex epayment|discover e-payment|citi card|bk of amer|to savings|from savings|from checking|to checking/i, 0],
  ['savings', /vanguard|fidelity|schwab|betterment|wealthfront|robinhood|e\*?trade|acorns|529|scholarshare/i, -1],
  ['giving', /church|tithe|acts2|ministr|donat|charit|offering|givelify|tithe\.ly|pushpay|planning center|compassion|world vision/i, -1],
  ['parents', /\bmom\b|\bdad\b|parents|zelle to .*scott/i, -1],
  ['housing', /\brent\b|mortgage|\bhoa\b|property mgmt|apartment|landlord|escrow|bilt/i, -1],
  ['utilities', /pg&e|pge|pacific gas|ebmud|water|comcast|xfinity|at&t|verizon|t-mobile|tmobile|sonic|mint mobile|waste|recology|electric/i, -1],
  ['cars', /auto loan|car loan|toyota financial|toyota motor|honda financial|ally auto|tesla|chase auto|capital one auto|lexus financial|vw credit|hyundai motor|kia motors fin/i, -1],
  ['insurance', /insurance|geico|state farm|allstate|progressive|lemonade|farmers ins|usaa ins|mercury ins|life ins/i, -1],
  ['childcare', /daycare|day care|preschool|childcare|child care|nanny|kindercare|bright horizons|montessori|tuition|brightwheel/i, -1],
  ['studentLoans', /student|nelnet|mohela|aidvantage|edfinancial|navient|dept of ed|great lakes/i, -1],
  ['taxes', /irs|ftb|franchise tax|tax payment|treas tax|dmv/i, -1],
  ['groceries', /grocer|safeway|trader joe|costco|whole foods|nob hill|lucky|sprouts|99 ranch|ranch 99|h mart|smart & final|grocery outlet|instacart|walmart|aldi|raley|berkeley bowl/i, -1],
  ['dining', /restaurant|doordash|uber eats|grubhub|caviar|cafe|coffee|starbucks|peet|chipotle|mcdonald|in-n-out|taco|pizza|sushi|ramen|boba|bakery|kitchen|grill|diner|bar &|toast tab|sq \*|chick-fil|panda express/i, -1],
  ['transport', /chevron|shell|arco|76 |valero|exxon|gas station|fuel|clipper|bart|uber(?! eats)|lyft|parking|fastrak|toll|bay bridge|smog|car wash|jiffy|tire/i, -1],
  ['subscriptions', /netflix|spotify|hulu|disney\+|disneyplus|youtube|apple\.com\/bill|icloud|google storage|google one|amazon prime|prime video|max\.com|hbo|paramount|peacock|audible|adobe|microsoft|chatgpt|openai|anthropic|claude\.ai|dropbox|patreon|substack|nyt|wsj|duolingo|peloton|gym|fitness|planet fitness/i, -1],
  ['health', /pharmacy|cvs|walgreens|kaiser|sutter|dental|dentist|orthodont|optometr|vision|medical|clinic|hospital|labcorp|quest diag|copay|therapy/i, -1],
  ['kids', /toys|kids|children|carter|janie|gymboree|crayola|pediatric|swim school|lesson|camp/i, -1],
  ['travel', /airline|united air|southwest|alaska air|delta|american air|jetblue|hotel|marriott|hilton|hyatt|airbnb|vrbo|expedia|booking\.com/i, -1],
  ['entertainment', /movie|cinema|amc|regal|ticketmaster|stubhub|concert|museum|zoo|bowling|steam|playstation|xbox|nintendo/i, -1],
  ['personal', /salon|barber|haircut|spa|nail|sephora|ulta/i, -1],
  ['fees', /\bfee\b|interest charge|finance charge|overdraft|late fee|annual fee|atm fee/i, -1],
  ['shopping', /amazon|amzn|target|best buy|home depot|lowe|ikea|ross|tj ?maxx|marshalls|old navy|gap|nordstrom|macy|etsy|ebay|shein|temu|apple store/i, -1],
];

function normDesc(s) {
  return String(s || '').toLowerCase().replace(/\b(pos|debit|purchase|card|recurring|ach|ppd|web|id:?\s*\w+|#\d+|\d{3,})\b/g, ' ').replace(/[^a-z&\s]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
}

// sign: 1 needs money in, -1 needs money out, 0 either
function categorize(t, rules = [], acctType = '') {
  const desc = (t.desc || '') + ' ' + (t.bankCat || '');
  const low = (t.desc || '').toLowerCase();
  for (const r of rules) if (r.match && low.includes(String(r.match).toLowerCase())) return r.cat;
  for (const [k, re, sign] of RULES) {
    if (sign === 1 && t.amt <= 0) continue;
    if (sign === -1 && t.amt >= 0) continue;
    if (re.test(desc)) return k;
  }
  if (t.amt > 0) return acctType === 'credit' ? 'refund' : 'income';
  return 'other';
}

// Pair equal and opposite amounts in two different accounts within 4 days (card payments, moves to savings)
function findTransfers(tx) {
  const ids = new Set();
  const outs = tx.filter(t => t.amt < 0), ins = tx.filter(t => t.amt > 0);
  const byAmt = new Map();
  for (const t of ins) { const k = Math.round(t.amt * 100); if (!byAmt.has(k)) byAmt.set(k, []); byAmt.get(k).push(t); }
  for (const o of outs) {
    const cand = byAmt.get(Math.round(-o.amt * 100)) || [];
    const hit = cand.find(i => !ids.has(i.id) && i.a !== o.a && Math.abs(dayNum(i.d) - dayNum(o.d)) <= 4);
    if (hit) { ids.add(hit.id); ids.add(o.id); }
  }
  return ids;
}
const dayNum = d => Math.floor(Date.parse(d + 'T12:00:00Z') / 864e5);

// Match pay slip net pay to deposits; handles split deposits (up to 3 deposits on one day)
function reconcile(slips, tx, accounts) {
  const depAccts = new Set(accounts.filter(a => ['checking', 'savings'].includes(a.type)).map(a => a.id));
  const deposits = tx.filter(t => t.amt > 0 && depAccts.has(t.a));
  const used = new Set();
  const results = slips.map(s => {
    const net = +s.net || 0, pd = dayNum(s.payDate);
    if (!net || !Number.isFinite(pd)) return { slip: s, status: 'unknown', note: 'Pay slip is missing a pay date or net pay.' };
    const win = deposits.filter(t => !used.has(t.id) && dayNum(t.d) - pd >= -3 && dayNum(t.d) - pd <= 5);
    const exact = win.find(t => Math.abs(t.amt - net) <= 1);
    if (exact) { used.add(exact.id); return { slip: s, status: 'found', deposits: [exact], found: exact.amt }; }
    // combinations of 2–3 deposits (split direct deposit)
    for (let i = 0; i < win.length; i++) for (let j = i + 1; j < win.length; j++) {
      if (Math.abs(win[i].amt + win[j].amt - net) <= 1) { used.add(win[i].id); used.add(win[j].id); return { slip: s, status: 'found', deposits: [win[i], win[j]], found: net }; }
      for (let k = j + 1; k < win.length; k++) if (Math.abs(win[i].amt + win[j].amt + win[k].amt - net) <= 1) { [i, j, k].forEach(x => used.add(win[x].id)); return { slip: s, status: 'found', deposits: [win[i], win[j], win[k]], found: net }; }
    }
    const partial = win.filter(t => /payroll|direct dep|dir dep|salary|paycheck|adp|gusto|paychex|rippling|workday/i.test(t.desc) && t.amt < net);
    if (partial.length) {
      const got = partial.reduce((a, t) => a + t.amt, 0);
      partial.forEach(t => used.add(t.id));
      return { slip: s, status: 'partial', deposits: partial, found: got, missing: net - got };
    }
    return { slip: s, status: 'missing', found: 0, missing: net };
  });
  const orphan = deposits.filter(t => !used.has(t.id) && /payroll|direct dep|dir dep|salary|paycheck|adp|gusto|paychex|rippling|workday/i.test(t.desc));
  const pretax = slips.reduce((a, s) => ({ k401: a.k401 + (+s.k401 || 0), hsa: a.hsa + (+s.hsa || 0), dcfsa: a.dcfsa + (+s.dcfsa || 0) }), { k401: 0, hsa: 0, dcfsa: 0 });
  return { results, orphan, matchedIds: used, pretax };
}

const ym = d => String(d).slice(0, 7);
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const round25 = v => Math.round(v / 25) * 25;
const floorNice = v => v < 100 ? Math.floor(v / 5) * 5 : Math.floor(v / 25) * 25;

// t has .cat resolved; returns summary for one year
function summarize(tx, year) {
  const list = tx.filter(t => String(t.d).startsWith(String(year)));
  const months = [...new Set(list.map(t => ym(t.d)))].sort();
  const nMonths = Math.max(1, months.length);
  const byCat = {}, byMonth = {}, byCatMonth = {};
  let income = 0, spend = 0, refunds = 0;
  for (const t of list) {
    const k = t.cat, m = ym(t.d);
    if (k === 'transfer' || k === 'savings') continue;
    if (k === 'payroll' || k === 'income') { income += t.amt; continue; }
    if (k === 'refund') { refunds += t.amt; continue; }
    const v = -t.amt; // spending positive (a refund coded to a spend category reduces it)
    spend += v; byCat[k] = (byCat[k] || 0) + v; byMonth[m] = (byMonth[m] || 0) + v;
    (byCatMonth[k] = byCatMonth[k] || {})[m] = (byCatMonth[k][m] || 0) + v;
  }
  spend -= refunds;
  const saved = list.filter(t => t.cat === 'savings').reduce((a, t) => a - t.amt, 0);
  return { year, months, nMonths, income, spend, refunds, saved, byCat, byMonth, byCatMonth, count: list.length, list };
}

function suggestBudgets(sum) {
  const out = [];
  for (const k of SPEND) {
    const total = sum.byCat[k] || 0; if (total <= 0) continue;
    const vals = sum.months.map(m => (sum.byCatMonth[k] || {})[m] || 0);
    const avg = total / sum.nMonths, med = median(vals);
    let budget, why;
    if (KIND[k] === 'fixed' || KIND[k] === 'giving') { budget = round25(avg); why = KIND[k] === 'giving' ? 'Your choice, kept as is' : 'Hard to change month to month'; }
    else {
      const base = Math.min(avg, med || avg);
      budget = floorNice(base * .9);
      why = base < avg ? 'Typical month (ignores spikes), less 10%' : 'Average, less 10%';
      if (k === 'dining' && sum.byCat.groceries) { const g = (sum.byCat.groceries / sum.nMonths); if (budget > g * .5) { budget = floorNice(Math.max(g * .5, base * .75)); why = 'Bring dining closer to half of groceries'; } }
      if (k === 'subscriptions') why = 'Cancel one or two you rarely use';
      if (k === 'fees') { budget = 0; why = 'Most fees can be avoided (autopay, alerts, fee-free accounts)'; }
    }
    out.push({ k, label: LABEL[k], kind: KIND[k], avg, med, budget: Math.max(0, budget), save: Math.max(0, avg - budget), why });
  }
  return out.sort((a, b) => b.avg - a.avg);
}

function recurring(list) {
  const g = {};
  for (const t of list) { if (t.amt >= 0 || ['transfer', 'savings', 'housing', 'cars', 'studentLoans', 'childcare', 'insurance', 'utilities', 'giving', 'parents', 'taxes'].includes(t.cat)) continue; const k = normDesc(t.desc); if (!k) continue; (g[k] = g[k] || []).push(t); }
  const out = [];
  for (const [k, ts] of Object.entries(g)) {
    const months = new Set(ts.map(t => ym(t.d)));
    if (months.size < 3 || ts.length > months.size * 1.5) continue; // about once a month
    const amts = ts.map(t => -t.amt), m = median(amts);
    const steady = amts.filter(a => Math.abs(a - m) <= Math.max(2, m * .12)).length >= amts.length * .7;
    if (!steady || m > 300) continue;
    out.push({ name: k, monthly: m, yearly: m * 12, times: ts.length, cat: ts[0].cat });
  }
  return out.sort((a, b) => b.yearly - a.yearly);
}

function insights(sum, rec) {
  const tips = [], money = v => '$' + Math.round(v).toLocaleString('en-US'), n = sum.nMonths, c = sum.byCat;
  const spendList = sum.list.filter(t => t.amt < 0 && SPEND.includes(t.cat));
  if (c.dining && c.groceries) {
    const r = c.dining / c.groceries;
    tips.push({ t: `For every $1 on groceries you spent ${money(r * 100).replace('$', '')}¢ eating out.`, d: r > .6 ? `Dining averaged ${money(c.dining / n)} a month. Cooking two more dinners a week at home typically trims $150 to $300 a month.` : 'That ratio is in a healthy range.', level: r > .6 ? 'act' : 'ok' });
  }
  if (rec.length) {
    const tot = rec.reduce((a, r) => a + r.yearly, 0);
    tips.push({ t: `${rec.length} repeat charges add up to ${money(tot)} a year.`, d: 'Top ones: ' + rec.slice(0, 5).map(r => `${r.name} (${money(r.monthly)}/mo)`).join(', ') + '. Check which you still use.', level: 'act' });
  }
  const small = spendList.filter(t => -t.amt < 20 && ['dining', 'shopping', 'other', 'transport', 'entertainment'].includes(t.cat));
  if (small.length > n * 15) tips.push({ t: `${small.length} purchases under $20 added up to ${money(small.reduce((a, t) => a - t.amt, 0))}.`, d: `That's about ${Math.round(small.length / n)} small buys a month. Coffee, snacks and quick orders are the easiest place to trim without noticing.`, level: 'act' });
  const wk = spendList.reduce((a, t) => { const d = new Date(t.d + 'T12:00:00').getDay(); a[d === 0 || d === 6 ? 'we' : 'wd'] += -t.amt; return a; }, { we: 0, wd: 0 });
  const weShare = wk.we / Math.max(1, wk.we + wk.wd);
  if (weShare > .4) tips.push({ t: `${Math.round(weShare * 100)}% of everyday spending happened on weekends.`, d: 'Weekends are only 2 of 7 days. Planning weekend meals and outings ahead is the biggest lever here.', level: 'act' });
  if (sum.months.length >= 6) {
    for (const k of ['dining', 'shopping', 'groceries', 'entertainment', 'travel', 'kids', 'transport']) {
      const byM = sum.months.map(m => (sum.byCatMonth[k] || {})[m] || 0);
      const last3 = byM.slice(-3).reduce((a, b) => a + b, 0) / 3, prior = byM.slice(0, -3).reduce((a, b) => a + b, 0) / Math.max(1, byM.length - 3);
      if (prior > 100 && last3 > prior * 1.25) tips.push({ t: `${LABEL[k]} is up ${Math.round((last3 / prior - 1) * 100)}% in the last 3 months.`, d: `${money(last3)} a month lately vs ${money(prior)} before.`, level: 'act' });
    }
  }
  if (c.fees > 0) tips.push({ t: `You paid ${money(c.fees)} in fees and interest.`, d: 'Autopay the full card balance and turn on low-balance alerts to get this near zero.', level: 'act' });
  const peak = Object.entries(sum.byMonth).sort((a, b) => b[1] - a[1])[0];
  if (peak) {
    const avg = sum.spend / n;
    if (peak[1] > avg * 1.3) {
      const spike = Object.entries(sum.byCatMonth).map(([k, m]) => [k, (m[peak[0]] || 0) - (sum.byCat[k] || 0) / n]).sort((a, b) => b[1] - a[1])[0];
      tips.push({ t: `Your biggest month was ${peak[0]}, at ${money(peak[1])}.`, d: spike ? `Mostly ${LABEL[spike[0]].toLowerCase()} (${money(spike[1])} above normal). Planning for one-off months like this in a sinking fund keeps them from hitting savings.` : '', level: 'info' });
    }
  }
  if (sum.income > 0) {
    const rate = (sum.income - sum.spend) / sum.income;
    tips.unshift({ t: `You kept ${Math.round(rate * 100)}% of what came in.`, d: `${money(sum.income)} in, ${money(sum.spend)} spent (giving included, transfers excluded). ${rate >= .2 ? 'A 20%+ savings rate is strong.' : 'Aim for 20% or more once things settle.'}`, level: rate >= .2 ? 'ok' : 'act' });
  }
  return tips;
}

// Map look-back budgets into the plan's monthly buckets
function toPlanBuckets(budgets) {
  const b = Object.fromEntries(budgets.map(x => [x.k, x.budget]));
  const g = k => b[k] || 0;
  return {
    fixed: { housing: g('housing'), cars: g('cars'), studentLoans: g('studentLoans'), childcare: g('childcare') + g('kids'), insurance: g('insurance'), food: g('groceries') + g('dining'),
      other: g('utilities') + g('transport') + g('health') + g('shopping') + g('subscriptions') + g('entertainment') + g('travel') + g('personal') + g('fees') + g('other') },
    parents: g('parents')
  };
}


function guessType(hint, name) {
  const t = (String(hint || '') + ' ' + String(name || '')).toLowerCase();
  if (/credit|card|sapphire|freedom|amex|american express|discover|visa|mastercard|venture|quicksilver/.test(t)) return 'credit';
  if (/401|403b|\bira\b|roth|retire|pension/.test(t)) return 'retirement';
  if (/\bhsa\b|health savings/.test(t)) return 'hsa';
  if (/broker|invest|individual|joint wros|vanguard|fidelity|schwab|robinhood|e\*?trade|529/.test(t)) return 'brokerage';
  if (/loan|mortgage|auto|student/.test(t)) return 'loan';
  if (/saving|money market|high yield|hysa|\bcd\b/.test(t)) return 'savings';
  if (/checking|chk|debit|everyday|cash/.test(t)) return 'checking';
  return 'checking';
}

const SAVE_TYPES = ['savings', 'brokerage', 'retirement', 'hsa'];
const PAY_RE = /payroll|direct dep|dir dep|salary|paycheck|adp|gusto|paychex|rippling|workday/i;
// Where pay lands, and what happened to the money: spent, given, saved (by account), left in checking, card balances
function flows(tx, accounts, rec, year) {
  const acct = Object.fromEntries(accounts.map(a => [a.id, a]));
  const list = tx.filter(t => String(t.d).startsWith(String(year)) && acct[t.a]);
  const payIds = new Set([...(rec ? rec.matchedIds : [])]);
  const pay = {}; let payTotal = 0;
  for (const t of list) {
    if (t.amt <= 0) continue;
    if (!(payIds.has(t.id) || t.cat === 'payroll' || PAY_RE.test(t.desc))) continue;
    pay[t.a] = (pay[t.a] || 0) + t.amt; payTotal += t.amt;
  }
  const payTo = Object.entries(pay).map(([a, v]) => ({ id: a, name: acct[a].name, type: acct[a].type, amount: v, share: payTotal ? v / payTotal : 0 })).sort((x, y) => y.amount - x.amount);
  let income = 0, spent = 0, given = 0, refunds = 0;
  const savedTo = {}, net = {};
  for (const t of list) {
    net[t.a] = (net[t.a] || 0) + t.amt;
    const k = t.cat;
    if (k === 'transfer') continue;
    if (k === 'payroll' || k === 'income') { income += t.amt; continue; }
    if (k === 'refund') { refunds += t.amt; continue; }
    if (k === 'savings') { if (t.amt < 0) { const key = 'out:' + (normDesc(t.desc) || 'investments'); savedTo[key] = (savedTo[key] || 0) - t.amt; } else income += t.amt; continue; }
    if (k === 'giving' || k === 'parents') given -= t.amt; else spent -= t.amt;
  }
  spent -= refunds;
  const saved = [];
  for (const a of accounts) {
    if (!SAVE_TYPES.includes(a.type) || net[a.id] == null) continue;
    // interest and dividends inside a savings account are growth, not new saving: leave them in, label honestly
    saved.push({ name: a.name, type: a.type, amount: net[a.id] });
  }
  for (const [k, v] of Object.entries(savedTo)) saved.push({ name: k.slice(4) + ' (account not imported)', type: 'external', amount: v });
  const checking = accounts.filter(a => a.type === 'checking').reduce((s, a) => s + (net[a.id] || 0), 0);
  const cards = accounts.filter(a => a.type === 'credit').reduce((s, a) => s + (net[a.id] || 0), 0);
  const loans = accounts.filter(a => a.type === 'loan').reduce((s, a) => s + (net[a.id] || 0), 0);
  const savedTotal = saved.reduce((s, x) => s + x.amount, 0);
  const missingPay = rec ? rec.results.reduce((s, r) => s + (r.missing || 0), 0) : 0;
  return { payTo, payTotal, missingPay, income, spent, given, saved: saved.sort((a, b) => b.amount - a.amount), savedTotal, checking, cards, loans,
    rate: income ? savedTotal / income : 0, unexplained: income - spent - given - savedTotal - checking - cards - loans };
}

const api = { guessType, flows, SAVE_TYPES, CATS, LABEL, KIND, SPEND, categorize, findTransfers, reconcile, summarize, suggestBudgets, recurring, insights, toPlanBuckets, normDesc };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.History = api;
})(typeof window !== 'undefined' ? window : this);
