// "Look back" tab: accounts, past statements and pay slips, paycheck check, spending breakdown, habits, budgets.
(function () {
'use strict';
const H = window.History, E = window.PlannerEngine;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = v => (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
const fmt2 = v => (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const TYPES = [['checking', 'Checking'], ['savings', 'Savings'], ['credit', 'Credit card'], ['brokerage', 'Brokerage'], ['retirement', '401(k) or IRA'], ['hsa', 'HSA'], ['loan', 'Loan'], ['other', 'Other']];
const SLIP_LINES = [['periodsPerYear', 'Pay periods per year'], ['fed', 'Federal tax'], ['ca', 'California tax'], ['ss', 'Social Security'], ['med', 'Medicare'], ['sdi', 'CA SDI'], ['k401', '401(k)'], ['hsa', 'HSA'], ['dcfsa', 'Dependent care FSA'], ['premiums', 'Health premiums']];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
let view = { year: 2026, filterCat: '', filterAcct: '', q: '', page: 0, importAcct: '' };

function D() {
  const st = App.data();
  if (!st.history) st.history = { accounts: [], tx: [], slips: [], rules: [], budgets: {} };
  const h = st.history; h.accounts ||= []; h.tx ||= []; h.slips ||= []; h.rules ||= []; h.budgets ||= {};
  return h;
}
const people = () => App.cur().people.map(p => p.name);
const uid = () => Math.random().toString(36).slice(2, 10);
function toISO(d) {
  const s = String(d || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const t = new Date(s); return isNaN(t) ? '' : `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

// ---------- resolve categories ----------
function analyze() {
  const h = D();
  const acct = Object.fromEntries(h.accounts.map(a => [a.id, a]));
  const live = h.tx.filter(t => acct[t.a] && acct[t.a].include !== false);
  const transfers = H.findTransfers(live);
  const rec = H.reconcile(h.slips.filter(s => String(s.payDate || '').startsWith(String(view.year))), live, h.accounts);
  for (const t of live) {
    t._cat = t.cat || (transfers.has(t.id) ? 'transfer' : rec.matchedIds.has(t.id) ? 'payroll' : H.categorize({ desc: t.desc, amt: t.amt, bankCat: t.bankCat }, h.rules, acct[t.a].type));
  }
  const sum = H.summarize(live.map(t => ({ ...t, cat: t._cat })), view.year);
  const budgets = H.suggestBudgets(sum);
  const rc = H.recurring(sum.list);
  const flow = H.flows(live.map(t => ({ ...t, cat: t._cat })), h.accounts.filter(a => a.include !== false), rec, view.year);
  return { h, acct, live, rec, sum, budgets, rc, flow, tips: H.insights(sum, rc) };
}

// ---------- render ----------
window.renderHistory = function () {
  const box = $('#historyBody'); if (!box || !App.data) return;
  const A = analyze(), { h, sum } = A;
  const years = [...new Set([view.year, 2026, 2025, ...h.tx.map(t => +String(t.d).slice(0, 4)).filter(Boolean), ...h.slips.map(x => +String(x.payDate).slice(0, 4)).filter(Boolean)])].sort((a, b) => b - a);
  if (!h.tx.length && !h.slips.length) { box.innerHTML = `<div class="card"><h2>Nothing imported yet</h2><p>Go to <a href="#import">Import</a> and drop in your bank or Rocket Money export and your pay slips. This page fills in from there.</p></div>`; return; }
  box.innerHTML = `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;margin-bottom:12px">
      <label class="f">Year<select id="hYear">${years.map(y => `<option${y === view.year ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
      <span class="note">Using ${h.tx.length} transactions from ${h.accounts.length} account(s) and ${h.slips.length} pay slip(s). <a href="#import">Add or fix data</a></span>
    </div>
    <div class="cols"><div>${flowCard(A)}</div><div>${paycheckCard(A)}</div></div>
    ${sum.count ? `<div class="cols"><div>${summaryCard(A)}</div><div>${habitsCard(A)}</div></div><div class="cols">${budgetCard(A)}<div></div></div>${txCard(A)}` : `<div class="card"><p>No transactions in ${view.year}. Pick another year or import statements for it.</p></div>`}`;
};

window.renderImportHub = function () {
  const box = $('#importBody'); if (!box || !App.data) return;
  const h = D();
  box.innerHTML = `<div class="cols"><div>${importCard(h)}${accountsCard(h)}</div><div>${slipsCard(h)}</div></div>`;
};
const refresh = () => { renderHistory(); renderImportHub(); };

function accountsCard(h) {
  const ppl = people();
  return `<div class="card"><h2>Your accounts</h2>
    <p class="note">Name each account and say what kind it is and whose it is. Transfers between accounts you've added are matched up and left out of spending.</p>
    ${h.accounts.length ? h.accounts.map(a => `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:end;padding:10px 0;border-bottom:1px solid var(--line)">
      <label class="f" style="flex:1 1 180px">Name<input data-acct="${a.id}" data-af="name" value="${esc(a.name)}"></label>
      <label class="f">Type<select data-acct="${a.id}" data-af="type">${TYPES.map(([k, l]) => `<option value="${k}"${a.type === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f">Whose<select data-acct="${a.id}" data-af="owner">${[...ppl, 'Joint'].map(p => `<option${a.owner === p ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
      <label class="c"><input type="checkbox" data-acct="${a.id}" data-af="include"${a.include !== false ? ' checked' : ''}>Count it</label>
      <span class="note" style="min-height:44px;display:flex;align-items:center">${h.tx.filter(t => t.a === a.id).length} rows</span>
      <button class="x" type="button" data-delacct="${a.id}">Remove</button></div>`).join('') : '<p>No accounts yet. Import a Rocket Money or bank export below and they will be found automatically, or add one by hand.</p>'}
    <form id="addAcct" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-top:10px">
      <label class="f" style="flex:1 1 160px">New account name<input id="naName" placeholder="Chase checking" autocomplete="off"></label>
      <label class="f">Type<select id="naType">${TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="f">Whose<select id="naOwner">${[...ppl, 'Joint'].map(p => `<option>${esc(p)}</option>`).join('')}</select></label>
      <button class="btn" type="submit">Add account</button>
    </form></div>`;
}
function importCard(h) {
  const sel = view.importAcct && (view.importAcct === '__auto' || h.accounts.find(a => a.id === view.importAcct)) ? view.importAcct : '__auto';
  view.importAcct = sel;
  return `<div class="card"><h2>Import statements</h2>
    <label class="f">Into account<select id="hImpAcct"><option value="__auto"${sel === '__auto' ? ' selected' : ''}>Find the accounts in the file</option>${h.accounts.map(a => `<option value="${a.id}"${a.id === sel ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
    <p class="note">A Rocket Money or Mint export lists every account in one file; each one is set up for you. Check the types and owners under Your accounts afterward.</p>
    <div class="drop" id="hDrop" style="margin-top:10px"><p><b>Drop CSV or PDF statements here</b></p><input type="file" id="hFile" multiple accept=".csv,.pdf,text/csv,application/pdf"></div>
    <p class="status" id="hStatus" role="status"></p>
    <p class="note">Already-imported rows are skipped, so overlapping statements are fine.</p></div>`;
}
function slipsCard(h) {
  const ppl = people();
  const yr = [...h.slips].sort((a, b) => String(b.payDate || '9').localeCompare(String(a.payDate || '9')));
  return `<div class="card"><h2>Pay slips</h2>
    <p class="note">Any year, either of you. Look back uses them to check paychecks against your accounts; the button below updates your plan from the newest ones.</p>
    <label class="f">Whose<select id="hSlipPerson">${ppl.map(p => `<option>${esc(p)}</option>`).join('')}</select></label>
    <div class="drop" id="hSlipDrop" style="margin-top:10px"><p><b>Drop pay slips here (PDF or photo)</b></p><input type="file" id="hSlipFile" multiple accept=".pdf,image/png,image/jpeg,image/webp,application/pdf"></div>
    <p class="status" id="hSlipStatus" role="status"></p>
    ${yr.length ? `<div style="max-height:460px;overflow:auto">${yr.map(sl => `<div style="border-bottom:1px solid var(--line);padding:8px 0">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
        <label class="f">Pay date<input data-slip2="${sl.id}" data-sf="payDate" value="${esc(sl.payDate)}" style="width:8.5em"></label>
        <label class="f">Whose<select data-slip2="${sl.id}" data-sf="person">${ppl.map(p => `<option${sl.person === p ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
        <label class="f">Gross<input data-slip2="${sl.id}" data-sf="gross" value="${esc(sl.gross ?? '')}" inputmode="decimal" style="width:7em"></label>
        <label class="f">Net<input data-slip2="${sl.id}" data-sf="net" value="${esc(sl.net ?? '')}" inputmode="decimal" style="width:7em"></label>
        <button class="x" type="button" data-delslip="${sl.id}">Remove</button>
      </div>
      <details><summary class="note">All lines${sl.file ? ' · ' + esc(sl.file) : ''}${sl.edited ? ' · edited' : ''}</summary><div class="grid2" style="margin-top:6px">${SLIP_LINES.map(([k, l]) => `<label class="f">${l}<input data-slip2="${sl.id}" data-sf="${k}" value="${esc(sl[k] ?? 0)}" inputmode="decimal"></label>`).join('')}</div></details>
    </div>`).join('')}</div>
    <button class="btn pri" type="button" id="slipsToPlan" style="margin-top:10px">Use my latest pay slips in the plan</button>
    <p class="status" id="slipsPlanMsg" role="status"></p>` : ''}
    </div>`;
}
function flowCard(A) {
  const f = A.flow;
  if (!A.sum.count && !f.payTotal) return '';
  const max = Math.max(1, f.income, f.spent + f.given + Math.max(0, f.savedTotal));
  const bar = (label, v, color, note = '') => `<div><span>${label}</span><span class="bar" style="width:${Math.max(.5, Math.abs(v) / max * 100)}%;background:${color}"></span><span class="num">${fmt(v)}</span></div>${note ? `<div class="note" style="margin:-2px 0 4px">${note}</div>` : ''}`;
  const tl = { savings: 'savings', brokerage: 'investing', retirement: 'retirement', hsa: 'HSA', external: 'investing' };
  return `<div class="card"><h2>Where your money goes</h2>
    ${f.payTo.length ? `<h3>Your paychecks land in</h3><div class="wf">${f.payTo.map(p => bar(esc(p.name), p.amount, H.SAVE_TYPES.includes(p.type) ? 'var(--teal)' : 'var(--slate)', `${Math.round(p.share * 100)}% of take-home pay`)).join('')}</div>
      ${f.missingPay > 1 ? `<p class="warn">${fmt(f.missingPay)} of net pay on your pay slips never showed up in these accounts. See Paycheck check below.</p>` : ''}
      <p class="note">${f.payTo.some(p => H.SAVE_TYPES.includes(p.type)) ? 'Part of your pay goes straight to savings. That automatic split is the most reliable way to save.' : 'All of your pay lands in spending accounts. Splitting a fixed amount straight to savings through payroll makes saving automatic.'}</p>` : '<p class="note">No paycheck deposits found yet. Import checking and savings statements, plus pay slips, to see where pay lands.</p>'}
    <h3 style="margin-top:14px">What happened to it in ${view.year}</h3>
    <div class="wf">
      ${bar('Came in', f.income, 'var(--ink)')}
      ${bar('Spent', -f.spent, 'var(--claret)')}
      ${bar('Given', -f.given, 'var(--gold)')}
      ${f.saved.filter(x => Math.abs(x.amount) > 1).map(x => bar(`Saved: ${esc(x.name)}`, x.amount, x.amount >= 0 ? 'var(--teal)' : 'var(--claret)', `${tl[x.type] || x.type}${x.amount < 0 ? ', drawn down' : ''}`)).join('')}
      ${Math.abs(f.checking) > 1 ? bar('Left in checking', f.checking, 'var(--slate)', f.checking >= 0 ? 'checking balance grew' : 'checking balance shrank') : ''}
      ${Math.abs(f.cards) > 1 ? bar('Card balances', f.cards, f.cards < 0 ? 'var(--claret)' : 'var(--slate)', f.cards < 0 ? 'you charged more than you paid off' : 'paid down card balances') : ''}
      ${Math.abs(f.loans) > 1 ? bar('Loans', f.loans, 'var(--slate)') : ''}
    </div>
    <p>${f.income ? `You saved <b>${Math.round(f.rate * 100)}%</b> of what came in by moving it into savings and investments${f.checking > 0 ? `, plus ${fmt(f.checking)} that built up in checking` : ''}.` : ''}</p>
    ${Math.abs(f.unexplained) > Math.max(100, f.income * .02) ? `<p class="note">${fmt(Math.abs(f.unexplained))} doesn't balance. That usually means a statement month is missing, an account isn't imported, or a transaction needs a different category.</p>` : ''}
  </div>`;
}
function paycheckCard(A) {
  const { rec, h } = A;
  const res = rec.results;
  if (!res.length) return `<div class="card"><h2>Paycheck check</h2><p>Add ${view.year} pay slips and your checking and savings statements. Every paycheck's net pay is matched to a deposit, including pay split across accounts, and anything that didn't land in an account you've added gets flagged.</p></div>`;
  const miss = res.filter(r => r.status !== 'found');
  const lost = miss.reduce((a, r) => a + (r.missing || 0), 0);
  const nm = a => esc((A.acct[a] || {}).name || '');
  return `<div class="card"><h2>Paycheck check</h2>
    <p>${res.length - miss.length} of ${res.length} paychecks found in your accounts.${miss.length ? ` <b>${fmt(lost)}</b> of net pay didn't show up in any account you've added.` : ' Everything is accounted for.'}</p>
    ${miss.length ? `<div class="warn">${miss.map(r => `<div style="margin:4px 0">${esc(r.slip.person || '')} · paid ${esc(r.slip.payDate)} · net ${fmt2(+r.slip.net)}: ${r.status === 'partial' ? `only ${fmt2(r.found)} arrived (${r.deposits.map(d => nm(d.a)).join(', ')}); <b>${fmt2(r.missing)}</b> went somewhere else` : r.status === 'unknown' ? esc(r.note) : '<b>not found</b> in any checking or savings account you\'ve added'}</div>`).join('')}
      <p class="note" style="margin-top:6px">Usually this means part of the paycheck goes to an account you haven't imported (a second savings account, your spouse's account, a credit union). Add that account, or check the direct deposit split with payroll.</p></div>` : ''}
    ${rec.orphan.length ? `<div class="warn ok"><b>${rec.orphan.length} paycheck deposit(s) have no matching pay slip</b>, totaling ${fmt(rec.orphan.reduce((a, t) => a + t.amt, 0))}. Add those pay slips to complete the picture.</div>` : ''}
    <p class="note">Before your paycheck hit the bank, ${fmt(rec.pretax.k401)} went to 401(k)${rec.pretax.hsa ? `, ${fmt(rec.pretax.hsa)} to the HSA` : ''}${rec.pretax.dcfsa ? `, ${fmt(rec.pretax.dcfsa)} to dependent care FSA` : ''} this year. ${h.accounts.some(a => a.type === 'retirement') ? '' : 'Add your 401(k) as an account to track it.'}</p>
  </div>`;
}
function summaryCard(A) {
  const { sum } = A;
  if (!sum.count) return `<div class="card"><h2>Where the money went</h2><p>Import ${view.year} statements to see this.</p></div>`;
  const n = sum.nMonths, give = (sum.byCat.giving || 0) + (sum.byCat.parents || 0);
  const max = Math.max(1, ...Object.values(sum.byMonth));
  const cats = Object.entries(sum.byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const top = Math.max(1, cats[0] ? cats[0][1] : 1);
  return `<div class="card"><h2>Where the money went in ${view.year}</h2>
    <div class="figs" style="margin-top:6px"><div><b>${fmt(sum.income)}</b><span>came in</span></div><div><b>${fmt(sum.spend)}</b><span>spent, ${fmt(sum.spend / n)}/mo</span></div><div><b>${fmt(give)}</b><span>given</span></div><div><b>${fmt(sum.income - sum.spend)}</b><span>kept</span></div></div>
    <p class="note">${n} month(s) of data: ${esc(sum.months[0] || '')} to ${esc(sum.months[sum.months.length - 1] || '')}. Transfers between your accounts and money moved to investments are left out.</p>
    <h3>By month</h3><div class="wf">${sum.months.map(m => `<div><span>${MON[+m.slice(5) - 1]}</span><span class="bar" style="width:${sum.byMonth[m] / max * 100}%;background:var(--claret)"></span><span class="num">${fmt(sum.byMonth[m])}</span></div>`).join('')}</div>
    <h3 style="margin-top:14px">By category</h3><div class="wf">${cats.map(([k, v]) => `<div><span>${esc(H.LABEL[k])}</span><span class="bar" style="width:${v / top * 100}%;background:${H.KIND[k] === 'fixed' ? 'var(--mute)' : H.KIND[k] === 'giving' ? 'var(--gold)' : 'var(--teal)'}"></span><span class="num">${fmt(v / n)}/mo</span></div>`).join('')}</div>
    <p class="note">Grey: hard to change. Teal: flexible. Gold: giving.</p></div>`;
}
function budgetCard(A) {
  const h = A.h, b = A.budgets;
  const rows = b.map(x => ({ ...x, mine: h.budgets[x.k] != null ? +h.budgets[x.k] : x.budget }));
  const save = rows.reduce((a, r) => a + Math.max(0, r.avg - r.mine), 0);
  return `<div class="card"><h2>Suggested monthly budget</h2>
    <p>Based on how you actually spent in ${view.year}. These budgets would free up about <b>${fmt(save)}</b> a month (${fmt(save * 12)} a year) without touching fixed bills or giving.</p>
    <div class="scroll"><table class="stack"><thead><tr><th>Category</th><th class="num">You spent / mo</th><th class="num">Budget</th><th>Why</th></tr></thead><tbody>${rows.map(r => `<tr>
      <td>${esc(r.label)}</td><td class="num">${fmt(r.avg)}</td>
      <td class="num"><input data-bud="${r.k}" value="${Math.round(r.mine)}" inputmode="decimal" style="width:6em;text-align:right;min-height:36px;border:1px solid var(--line);border-radius:6px;background:var(--bg);padding:2px 6px"></td>
      <td class="note">${esc(h.budgets[r.k] != null ? 'Your number' : r.why)}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td class="num">${fmt(rows.reduce((a, r) => a + r.avg, 0))}</td><td class="num">${fmt(rows.reduce((a, r) => a + r.mine, 0))}</td><td></td></tr></tbody></table></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn pri" type="button" id="budToPlan">Use these budgets in my plan</button><button class="btn" type="button" id="budReset">Back to suggestions</button></div>
    <p class="status" id="budMsg" role="status"></p></div>`;
}
function habitsCard(A) {
  return `<div class="card"><h2>Spending habits</h2>${A.tips.map(t => `<div class="warn${t.level === 'ok' ? ' ok' : ''}" style="${t.level === 'info' ? 'border-left-color:var(--slate);background:none' : ''}"><b>${esc(t.t)}</b>${t.d ? `<div>${esc(t.d)}</div>` : ''}</div>`).join('')}
    ${A.rc.length ? `<h3 style="margin-top:12px">Repeat charges</h3><table class="stack"><thead><tr><th>Merchant</th><th class="num">Per month</th><th class="num">Per year</th></tr></thead><tbody>${A.rc.slice(0, 12).map(r => `<tr><td>${esc(r.name)}</td><td class="num">${fmt2(r.monthly)}</td><td class="num">${fmt(r.yearly)}</td></tr>`).join('')}</tbody></table>` : ''}</div>`;
}
function txCard(A) {
  const { live, acct } = A;
  let list = live.filter(t => String(t.d).startsWith(String(view.year)));
  if (view.filterCat) list = list.filter(t => t._cat === view.filterCat);
  if (view.filterAcct) list = list.filter(t => t.a === view.filterAcct);
  if (view.q) { const q = view.q.toLowerCase(); list = list.filter(t => t.desc.toLowerCase().includes(q)); }
  list.sort((a, b) => b.d.localeCompare(a.d));
  const per = 150, pages = Math.max(1, Math.ceil(list.length / per)); view.page = Math.min(view.page, pages - 1);
  const shown = list.slice(view.page * per, view.page * per + per);
  const catOpts = k => H.CATS.map(([c, l]) => `<option value="${c}"${c === k ? ' selected' : ''}>${esc(l)}</option>`).join('');
  return `<div class="card"><h2>Transactions</h2>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
      <label class="f" style="flex:1 1 180px">Search<input id="txQ" value="${esc(view.q)}" placeholder="merchant or description"></label>
      <label class="f">Category<select id="txCat"><option value="">All</option>${catOpts(view.filterCat)}</select></label>
      <label class="f">Account<select id="txAcct"><option value="">All</option>${A.h.accounts.map(a => `<option value="${a.id}"${a.id === view.filterAcct ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
    </div>
    <p class="note">${list.length} rows, total ${fmt2(list.reduce((a, t) => a + t.amt, 0))}. Fix any date, description or amount by typing over it. Change a category, and tick "always" to apply it to every row with that merchant.</p>
    <div class="txlist" style="max-height:560px"><table><tbody>${shown.map(t => `<tr>
      <td><input data-txe="${esc(t.id)}" data-tf="d" value="${esc(t.d)}" aria-label="Date" style="width:8.2em;min-height:36px;border:1px solid var(--line);border-radius:6px;background:var(--bg);padding:2px 6px"></td>
      <td><input data-txe="${esc(t.id)}" data-tf="desc" value="${esc(t.desc)}" aria-label="Description" style="width:100%;min-width:10em;min-height:36px;border:1px solid var(--line);border-radius:6px;background:var(--bg);padding:2px 6px"><div class="note">${esc((acct[t.a] || {}).name || '')}${t.edited ? ' · edited' : ''}</div></td>
      <td class="num"><input data-txe="${esc(t.id)}" data-tf="amt" value="${t.amt.toFixed(2)}" inputmode="decimal" aria-label="Amount" style="width:7em;text-align:right;min-height:36px;border:1px solid var(--line);border-radius:6px;background:var(--bg);padding:2px 6px"></td>
      <td><select data-txid="${esc(t.id)}" aria-label="Category">${catOpts(t._cat)}</select><label class="c" style="min-height:28px;font-size:12px"><input type="checkbox" data-always="${esc(t.id)}" style="width:16px;height:16px">always</label></td>
      <td><button class="x" type="button" data-deltx="${esc(t.id)}" aria-label="Delete row">Delete</button></td></tr>`).join('')}</tbody></table></div>
    <form id="addTx" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-top:10px">
      <label class="f">Date<input id="atD" placeholder="${view.year}-01-31"></label>
      <label class="f" style="flex:1 1 160px">Description<input id="atDesc"></label>
      <label class="f">Amount<input id="atAmt" inputmode="decimal" placeholder="-25.00 for spending"></label>
      <label class="f">Account<select id="atAcct">${A.h.accounts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>
      <button class="btn" type="submit">Add a row</button></form>
    ${pages > 1 ? `<div style="display:flex;gap:8px;align-items:center;margin-top:8px"><button class="btn" type="button" id="txPrev"${view.page ? '' : ' disabled'}>Previous</button><span class="note">Page ${view.page + 1} of ${pages}</span><button class="btn" type="button" id="txNext"${view.page < pages - 1 ? '' : ' disabled'}>Next</button></div>` : ''}
    ${A.h.rules.length ? `<details style="margin-top:10px"><summary>Your category rules (${A.h.rules.length})</summary>${A.h.rules.map((r, i) => `<div>"${esc(r.match)}" → ${esc(H.LABEL[r.cat])} <button class="x" type="button" data-delrule="${i}">Remove</button></div>`).join('')}</details>` : ''}
  </div>`;
}

// ---------- events ----------
const rerender = () => { App.save(); refresh(); };
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'hYear') { view.year = +t.value; view.page = 0; renderHistory(); }
  if (t.id === 'hImpAcct') view.importAcct = t.value;
  if (t.dataset.acct) { const a = D().accounts.find(x => x.id === t.dataset.acct); const f = t.dataset.af; a[f] = f === 'include' ? t.checked : t.value; rerender(); }
  if (t.dataset.slip2) { const s = D().slips.find(x => x.id === t.dataset.slip2); const f = t.dataset.sf; s[f] = f === 'payDate' ? toISO(t.value) || t.value : f === 'person' ? t.value : +String(t.value).replace(/[$,]/g, '') || 0; s.edited = true; rerender(); }
  if (t.dataset.txid) {
    const h = D(); const tx = h.tx.find(x => x.id === t.dataset.txid); if (!tx) return;
    const always = document.querySelector(`[data-always="${CSS.escape(t.dataset.txid)}"]`);
    if (always && always.checked) {
      const key = H.normDesc(tx.desc) || tx.desc.toLowerCase().slice(0, 20);
      const match = tx.desc.toLowerCase().includes(key) ? key : tx.desc.toLowerCase().slice(0, 20);
      h.rules = h.rules.filter(r => r.match !== match); h.rules.unshift({ match, cat: t.value });
      h.tx.forEach(x => { if (x.cat && x.desc.toLowerCase().includes(match)) delete x.cat; });
    } else tx.cat = t.value;
    rerender();
  }
  if (t.dataset.txe) {
    const tx = D().tx.find(x => x.id === t.dataset.txe); if (!tx) return;
    const f = t.dataset.tf;
    if (f === 'amt') { const v = parseFloat(String(t.value).replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1')); if (!Number.isFinite(v)) { t.style.borderColor = 'var(--claret)'; return; } tx.amt = Math.round(v * 100) / 100; }
    else if (f === 'd') { const d = toISO(t.value); if (!d) { t.style.borderColor = 'var(--claret)'; return; } tx.d = d; }
    else tx.desc = t.value.trim();
    tx.edited = true; rerender(); return;
  }
  if (t.id === 'txCat') { view.filterCat = t.value; view.page = 0; renderHistory(); }
  if (t.id === 'txAcct') { view.filterAcct = t.value; view.page = 0; renderHistory(); }
  if (t.dataset.bud) { const v = parseFloat(t.value); if (Number.isFinite(v)) D().budgets[t.dataset.bud] = v; rerender(); }
  if (t.id === 'hFile' && t.files.length) importFiles([...t.files]);
  if (t.id === 'hSlipFile' && t.files.length) importSlips([...t.files]);
});
let qTimer = null;
document.addEventListener('input', e => {
  if (e.target.id !== 'txQ') return;
  clearTimeout(qTimer); qTimer = setTimeout(() => { view.q = e.target.value; view.page = 0; renderHistory(); const el = $('#txQ'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 300);
});
document.addEventListener('submit', e => {
  if (e.target.id === 'addTx') {
    e.preventDefault();
    const d = toISO($('#atD').value), amt = parseFloat(String($('#atAmt').value).replace(/[$,]/g, '')), desc = $('#atDesc').value.trim(), a = $('#atAcct').value;
    if (!d || !Number.isFinite(amt) || !desc || !a) { $('#atAmt').style.borderColor = 'var(--claret)'; return; }
    D().tx.push({ id: `${a}|${d}|${amt.toFixed(2)}|${desc.toLowerCase().slice(0, 40)}|m${uid()}`, a, d, desc, amt, bankCat: '', edited: true }); rerender(); return;
  }
  if (e.target.id !== 'addAcct') return;
  e.preventDefault();
  const name = $('#naName').value.trim(); if (!name) return;
  const a = { id: uid(), name, type: $('#naType').value, owner: $('#naOwner').value, include: true };
  D().accounts.push(a); view.importAcct = a.id; rerender();
});
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.delacct) {
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Click again: removes its rows'; return; }
    const h = D(); h.accounts = h.accounts.filter(a => a.id !== b.dataset.delacct); h.tx = h.tx.filter(t => t.a !== b.dataset.delacct); rerender();
  }
  if (b.dataset.deltx) { const h = D(); h.tx = h.tx.filter(x => x.id !== b.dataset.deltx); rerender(); return; }
  if (b.dataset.delslip) { const h = D(); h.slips = h.slips.filter(s => s.id !== b.dataset.delslip); rerender(); }
  if (b.dataset.delrule != null) { D().rules.splice(+b.dataset.delrule, 1); rerender(); }
  if (b.id === 'txPrev') { view.page--; renderHistory(); }
  if (b.id === 'txNext') { view.page++; renderHistory(); }
  if (b.id === 'slipsToPlan') { planFromSlips(); return; }
  if (b.id === 'budReset') { D().budgets = {}; rerender(); }
  if (b.id === 'budToPlan') {
    const A = analyze();
    const rows = A.budgets.map(x => ({ ...x, budget: D().budgets[x.k] != null ? +D().budgets[x.k] : x.budget }));
    const m = H.toPlanBuckets(rows), s = App.cur();
    Object.assign(s.hh.fixed, Object.fromEntries(Object.entries(m.fixed).map(([k, v]) => [k, Math.round(v)])));
    if (m.parents) s.hh.parents = Math.round(m.parents);
    s.hh.fixedSource = `${view.year} budgets`;
    App.recompute(); if (App.rerenderInputs) App.rerenderInputs();
    $('#budMsg').textContent = `Applied to "${s.name}". Monthly costs in the Plan tab now use these budgets.`;
  }
});
document.addEventListener('dragover', e => { const z = e.target.closest && e.target.closest('#hDrop,#hSlipDrop'); if (z) { e.preventDefault(); z.classList.add('over'); } });
document.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('#hDrop,#hSlipDrop'); if (z) z.classList.remove('over'); });
document.addEventListener('drop', e => {
  const z = e.target.closest && e.target.closest('#hDrop,#hSlipDrop'); if (!z) return;
  e.preventDefault(); z.classList.remove('over');
  const files = [...e.dataTransfer.files]; if (!files.length) return;
  z.id === 'hDrop' ? importFiles(files) : importSlips(files);
});

// Newest three regular pay slips per person become that person's withholding, salary and 401(k) in the open plan
function planFromSlips() {
  const s = App.cur(), h = D(), names = [];
  const FIELDS = ['gross', 'net', 'k401', 'hsa', 'dcfsa', 'fed', 'ca', 'ss', 'med', 'sdi', 'premiums'];
  s.people.forEach((p, i) => {
    const mine = h.slips.filter(x => x.person === p.name && !x.bonus && +x.gross > 0).sort((a, b) => String(b.payDate).localeCompare(String(a.payDate)));
    if (!mine.length) return;
    const use = mine.slice(0, 3);
    const avg = Object.fromEntries(FIELDS.map(k => [k, use.reduce((a, x) => a + (+x[k] || 0), 0) / use.length]));
    let ppy = +use[0].periodsPerYear || 0;
    if (!ppy && mine.length >= 2) {
      const gaps = mine.slice(0, 6).map((x, j, arr) => j ? (Date.parse(arr[j - 1].payDate) - Date.parse(x.payDate)) / 864e5 : null).filter(g => g > 0).sort((a, b) => a - b);
      const g = gaps[gaps.length >> 1] || 0;
      ppy = g <= 8 ? 52 : g <= 14.5 ? 26 : g <= 17 ? 24 : g <= 32 ? 12 : 0;
    }
    if (!ppy) ppy = 26;
    p.payslip = { ...avg, periodsPerYear: ppy, label: `average of your latest ${use.length} pay slip${use.length > 1 ? 's' : ''}, through ${use[0].payDate}` };
    const seg = p.segments.find(x => x.type === 'w2'); if (seg) seg.salary = Math.round(avg.gross * ppy);
    p.k401Pct = Math.round(avg.k401 / avg.gross * 1000) / 10;
    if (+s.hh.benefitsPerson === i) {
      s.hh.premiumsMonthly = Math.round(avg.premiums * ppy / 12);
      if (avg.hsa) { s.hh.hdhp = true; s.hh.hsaAnnual = Math.round(avg.hsa * ppy); }
      if (avg.dcfsa) s.hh.dcfsa = Math.round(avg.dcfsa * ppy);
    }
    names.push(`${p.name} (${use.length})`);
  });
  App.recompute(); if (App.rerenderInputs) App.rerenderInputs();
  const m = $('#slipsPlanMsg'); if (m) m.textContent = names.length ? `Updated "${s.name}" from ${names.join(', ')}. Salary, 401(k) % and withholding now come from these slips.` : 'No pay slips match the names in your plan. Set "Whose" on each slip to a name from the Plan tab.';
}

// ---------- imports ----------
async function importFiles(files) {
  const h = D();
  const choice = ($('#hImpAcct') || {}).value || '__auto';
  const st = () => $('#hStatus');
  const have = new Set(h.tx.map(t => t.id));
  let added = 0, skipped = 0, flipped = false; const made = [];
  const acctFor = (info, fallbackName, textHint) => {
    if (choice !== '__auto') return h.accounts.find(a => a.id === choice);
    const key = info ? info.key : ('file|' + fallbackName.toLowerCase());
    let a = h.accounts.find(x => x.key === key);
    if (!a) {
      a = { id: uid(), key, name: info ? info.name : fallbackName.replace(/\.(csv|pdf)$/i, ''), type: H.guessType(info ? info.typeHint : textHint, info ? info.name : fallbackName), owner: 'Joint', include: true };
      h.accounts.push(a); made.push(a.name);
    }
    return a;
  };
  try {
    for (const f of files) {
      if (st()) st().textContent = `Reading ${f.name}…`;
      let rows;
      if (/\.csv$/i.test(f.name) || f.type === 'text/csv') rows = E.normalizeTx(E.parseCSV(await f.text())).map(t => ({ d: toISO(t.date), desc: t.desc, amt: t.amount, bankCat: t.cat, acct: t.acct }));
      else rows = (await Readers.readStatementPdf(f, m => { if (st()) st().textContent = m; })).tx.map(t => ({ d: toISO(t.date), desc: t.desc, amt: t.amount, bankCat: '' }));
      // group by account so card-sign checks run per account
      const groups = new Map();
      for (const r of rows) { const a = acctFor(r.acct, f.name, ''); if (!a) continue; if (!groups.has(a)) groups.set(a, []); groups.get(a).push(r); }
      for (const [a, list] of groups) {
        let rs = list;
        if (a.type === 'credit' && rs.length && rs.filter(r => r.amt > 0).length > rs.length * .6) { rs = rs.map(r => ({ ...r, amt: -r.amt })); flipped = true; }
        const seen = {};
        for (const r of rs) {
          if (!r.d) continue;
          const base = `${a.id}|${r.d}|${r.amt.toFixed(2)}|${r.desc.toLowerCase().slice(0, 40)}`;
          seen[base] = (seen[base] || 0) + 1;
          const id = base + '|' + seen[base];
          if (have.has(id)) { skipped++; continue; }
          have.add(id); h.tx.push({ id, a: a.id, d: r.d, desc: r.desc, amt: Math.round(r.amt * 100) / 100, bankCat: r.bankCat || '' }); added++;
        }
      }
    }
    App.save(); refresh();
    if (st()) st().textContent = `Added ${added} row(s)${skipped ? `, skipped ${skipped} already imported` : ''}.${made.length ? ` Found ${made.length} new account(s): ${made.join(', ')}.` : ''}${flipped ? ' Card purchases were listed as positive, so signs were flipped.' : ''}`;
  } catch (err) { if (st()) st().textContent = 'Could not read that file: ' + (err.message || 'unknown error'); }
}
async function importSlips(files) {
  const h = D(), person = ($('#hSlipPerson') || {}).value || people()[0];
  const st = () => $('#hSlipStatus');
  let ok = 0;
  for (const [i, f] of files.entries()) {
    try {
      const r = await Readers.readPayslip(f, m => { if (st()) st().textContent = `Slip ${i + 1} of ${files.length}: ${m}`; });
      const v = r.vals || {};
      const num = x => +String(x ?? '').replace(/[$,]/g, '') || 0;
      h.slips.push({ id: uid(), person, payDate: toISO(v.payDate) || '', gross: num(v.gross), net: num(v.net), k401: num(v.k401), hsa: num(v.hsa), dcfsa: num(v.dcfsa), fed: num(v.fed), ca: num(v.ca), ss: num(v.ss), med: num(v.med), sdi: num(v.sdi), premiums: num(v.premiums), periodsPerYear: num(v.periodsPerYear), bonus: !!v.bonus, file: f.name });
      ok++;
    } catch (err) { if (st()) st().textContent = `${f.name}: ${err.message || 'could not read'}`; }
  }
  App.save(); refresh();
  if (st()) st().textContent = `Read ${ok} of ${files.length}. Check pay dates and net pay in the list; those drive the paycheck check.`;
}
})();
