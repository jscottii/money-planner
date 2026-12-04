{
const E = window.PlannerEngine, C = E.C;
const App = window.App = window.App || {};
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = v => (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
const fmtK = v => (v < 0 ? '−$' : '$') + (Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(Math.abs(v) >= 100000 ? 0 : 1) + 'k' : Math.round(Math.abs(v)));
const pct = v => Math.round(v * 1000) / 10 + '%';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const clone = o => JSON.parse(JSON.stringify(o));

// ---------- scenarios ----------
function presets() {
  const a = E.defaultState(); a.name = '2027 plan: 1099 then W-2';
  const b = clone(a); b.name = 'Both on W-2 all year';
  b.people[0].segments = [{ type: 'w2', from: 1, to: 12, salary: 190000 }];
  const c = clone(a); c.name = 'One of us out of work';
  c.people[0].segments = [{ type: 'none', from: 1, to: 12, ui: true, uiWeekly: 450 }];
  return [a, b, c];
}
let store = { scenarios: presets(), current: 0 };
const S = () => store.scenarios[store.current];

// ---------- persistence: Supabase household sync, or this device ----------
let saveTimer = null, saving = false, pending = false, booted = false;
function setSave(t) { $('#saveState').textContent = t; }
async function persist() {
  if (saving) { pending = true; return; }
  saving = true;
  try { setSave(await Store.save(store)); }
  catch (e) { setSave('Not saved: ' + (e.message || 'error')); try { localStorage.setItem('money-planner-v1', JSON.stringify(store)); } catch (_) {} }
  saving = false;
  if (pending) { pending = false; persist(); }
}
function queueSave() { if (!booted) return; clearTimeout(saveTimer); setSave('Saving…'); saveTimer = setTimeout(persist, 700); }
function loadObj(o) {
  if (o && Array.isArray(o.scenarios) && o.scenarios.length) { store = o; store.current = Math.min(store.current || 0, store.scenarios.length - 1); E.setTaxFigures(store.tax || {}); return true; }
  return false;
}

// ---------- tabs ----------
const TABS = ['plan', 'compare', 'future', 'review', 'import', 'guide', 'settings'];
function route() {
  const t = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'plan';
  document.querySelectorAll('[data-panel]').forEach(p => p.hidden = p.dataset.panel !== t);
  document.querySelectorAll('[data-tab]').forEach(a => { if (a.dataset.tab === t) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (t === 'compare') renderCompare();
  if (t === 'guide') renderGuide();
  if (t === 'plan') drawChart();
  if (t === 'settings') renderSettings();
  if (t === 'future' && window.renderFuture) renderFuture();
  if (t === 'review' && window.renderHistory) renderHistory();
}
window.addEventListener('hashchange', route);

// ---------- inputs ----------
const monthOpts = sel => MON.map((m, i) => `<option value="${i + 1}"${+sel === i + 1 ? ' selected' : ''}>${m}</option>`).join('');
function field(label, path, val, attrs = '') { return `<label class="f">${label}<input data-k="${path}" value="${esc(val)}" inputmode="decimal" ${attrs}></label>`; }
function check(label, path, val) { return `<label class="c"><input type="checkbox" data-k="${path}"${val ? ' checked' : ''}>${label}</label>`; }

function renderPeople() {
  const s = S();
  $('#people').innerHTML = s.people.map((p, i) => {
    const has1099 = p.segments.some(x => x.type === '1099');
    const segs = p.segments.map((g, j) => {
      const k = `people.${i}.segments.${j}`;
      let extra = '';
      if (g.type === 'w2') extra = field('Annual salary', k + '.salary', g.salary);
      else if (g.type === '1099') extra = field('Hourly rate', k + '.rate', g.rate) + field('Hours / week', k + '.hours', g.hours) + field('Business costs (total)', k + '.expenses', g.expenses || 0);
      else extra = check('Gets unemployment', k + '.ui', g.ui) + field('Weekly benefit', k + '.uiWeekly', g.uiWeekly ?? 450);
      return `<div class="seg">
        <label class="f">Work type<select data-k="${k}.type" data-struct="1">
          <option value="w2"${g.type === 'w2' ? ' selected' : ''}>W-2 salary</option>
          <option value="1099"${g.type === '1099' ? ' selected' : ''}>1099 hourly</option>
          <option value="none"${g.type === 'none' ? ' selected' : ''}>Not working</option></select></label>
        <label class="f">From<select data-k="${k}.from">${monthOpts(g.from)}</select></label>
        <label class="f">Through<select data-k="${k}.to">${monthOpts(g.to)}</select></label>
        ${extra}
        <button class="x" type="button" data-delseg="${i}.${j}" aria-label="Remove this stretch">Remove</button>
      </div>`;
    }).join('');
    return `<div class="card person">
      <h3><input data-k="people.${i}.name" value="${esc(p.name)}" aria-label="Name" style="font:inherit;font-weight:800;border:0;background:none;padding:4px 0;min-height:44px;width:100%"></h3>
      ${segs}
      <button class="btn" type="button" data-addseg="${i}">Add a stretch of months</button>
      <div class="grid2" style="margin-top:12px">
        ${field('401(k) % of W-2 pay', `people.${i}.k401Pct`, p.k401Pct)}
        ${field('Employer match %', `people.${i}.matchPct`, p.matchPct)}
        ${has1099 ? field('Solo 401(k) employee $', `people.${i}.soloEmployee`, p.soloEmployee) + field('Solo 401(k) employer % of max', `people.${i}.soloEmployerPct`, p.soloEmployerPct) : ''}
      </div>
      ${p.payslip ? `<p class="note">Withholding from pay slip (${esc(p.payslip.label || 'imported')}). <button class="x" type="button" data-clearps="${i}">Use estimate instead</button></p>` : ''}
    </div>`;
  }).join('');
}

function renderHousehold() {
  const h = S().hh;
  const src = h.fixedSource === 'sample' ? '<span class="sample">sample numbers</span>' : `<span class="note"> from ${esc(h.fixedSource)}</span>`;
  $('#household').innerHTML = `<h3>Household</h3>
    <div class="grid2">
      ${field('Children', 'hh.kids', h.kids)}
      ${field('Tithe % of gross', 'hh.tithePct', h.tithePct)}
      ${field('Parent support / mo', 'hh.parents', h.parents)}
      ${field('Cash savings now', 'hh.cashSavings', h.cashSavings)}
      ${field('Emergency fund months', 'hh.emergencyMonths', h.emergencyMonths)}
    </div>
    <h3 style="margin-top:16px">Monthly costs ${src}</h3>
    <div class="grid2">
      ${field('Rent or mortgage', 'hh.fixed.housing', h.fixed.housing)}
      ${field('Car loans', 'hh.fixed.cars', h.fixed.cars)}
      ${field('Student loans', 'hh.fixed.studentLoans', h.fixed.studentLoans)}
      ${field('Childcare', 'hh.fixed.childcare', h.fixed.childcare)}
      ${field('Insurance', 'hh.fixed.insurance', h.fixed.insurance)}
      ${field('Food', 'hh.fixed.food', h.fixed.food)}
      ${field('Everything else', 'hh.fixed.other', h.fixed.other)}
    </div>
    <h3 style="margin-top:16px">Benefits and taxes</h3>
    <div class="grid2">
      <label class="f">Health plan through<select data-k="hh.benefitsPerson">${S().people.map((p, i) => `<option value="${i}"${+h.benefitsPerson === i ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      ${field('Pre-tax premiums / mo', 'hh.premiumsMonthly', h.premiumsMonthly)}
      ${check('High-deductible plan (HSA)', 'hh.hdhp', h.hdhp)}
      ${field('HSA per year', 'hh.hsaAnnual', h.hsaAnnual)}
      ${field('Dependent care FSA / yr', 'hh.dcfsa', h.dcfsa)}
      ${field('Property tax / yr', 'hh.propertyTax', h.propertyTax)}
      ${field('Mortgage interest / yr', 'hh.mortgageInterest', h.mortgageInterest)}
      ${field('2026 total tax (for safe harbor)', 'hh.priorYearTax', h.priorYearTax)}
      ${field('Pre-tax IRA balance', 'hh.preTaxIRA', h.preTaxIRA)}
    </div>`;
}

function setPath(obj, path, val) {
  const ks = path.split('.'); let o = obj;
  for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
  o[ks[ks.length - 1]] = val;
}
function onInput(e) {
  const el = e.target; const k = el.dataset.k; if (!k) return;
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (el.type !== 'checkbox' && !/\.(name|type)$/.test(k)) { const n = parseFloat(String(v).replace(/[$,]/g, '')); v = Number.isFinite(n) ? n : 0; }
  setPath(S(), k, v);
  if (k.startsWith('hh.fixed.')) S().hh.fixedSource = 'your edits';
  if (el.dataset.struct || /\.ui$/.test(k)) { renderPeople(); renderHousehold(); }
  if (/\.name$/.test(k)) renderScenarioMenu();
  update();
}
document.addEventListener('input', e => { if (e.target.closest('#people,#household')) onInput(e); });
document.addEventListener('change', e => { if (e.target.closest('#people,#household') && (e.target.tagName === 'SELECT' || e.target.type === 'checkbox')) onInput(e); });
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.addseg != null) {
    const p = S().people[+b.dataset.addseg]; const last = p.segments[p.segments.length - 1];
    const from = last ? Math.min(12, +last.to + 1) : 1;
    p.segments.push({ type: 'w2', from, to: 12, salary: 150000 }); renderPeople(); update();
  }
  if (b.dataset.delseg) { const [i, j] = b.dataset.delseg.split('.').map(Number); S().people[i].segments.splice(j, 1); renderPeople(); update(); }
  if (b.dataset.clearps != null) { S().people[+b.dataset.clearps].payslip = null; renderPeople(); update(); }
});

// ---------- results ----------
let R = null;
const COLORS = { tax: 'var(--claret)', save: 'var(--slate)', give: 'var(--gold)', parents: 'var(--sand)', fixed: 'var(--mute)', left: 'var(--teal)' };
function update() { R = E.compute(S()); renderResults(); queueSave(); }

function renderResults() {
  const a = R.annual, s = S();
  const leftMo = a.leftover / 12;
  $('#headline').textContent = leftMo >= 0
    ? `After taxes, giving and bills, about ${fmt(leftMo)} a month is left to save in 2027`
    : `This plan runs ${fmt(-leftMo)} a month short in 2027`;
  $('#subhead').textContent = `${s.name}. Planning estimates for tax year 2027, not tax filing advice.`;
  const owedTxt = a.owed > 50 ? 'still owed at tax time' : a.owed < -50 ? 'refund at tax time' : 'about even at tax time';
  const sa = a.setAside.find(x => x);
  $('#figs').innerHTML = [
    [fmt(a.totalTax), `total tax, ${pct(a.effRate)} of ${fmt(a.gross)}`],
    [sa ? pct(sa) : '—', sa ? 'to hold back from each 1099 payment' : 'no 1099 income here'],
    [fmt(Math.abs(a.owed)), owedTxt],
    [fmt(a.tithe), 'given in tithe'],
    [fmt(a.pretax), 'into 401(k), HSA and FSA']
  ].map(([b, t]) => `<div><b>${b}</b><span>${esc(t)}</span></div>`).join('');
  $('#legend').innerHTML = [['tax', 'Taxes and set-asides'], ['save', 'Pre-tax savings'], ['give', 'Tithe'], ['parents', 'Parents'], ['fixed', 'Monthly costs'], ['left', 'Left to save']]
    .map(([k, t]) => `<span><i style="background:${COLORS[k]}"></i>${t}</span>`).join('');
  drawChart();

  // waterfall
  const rows = [
    ['Gross income', a.gross, 'left'], ['Taxes', -a.totalTax, 'tax'], ['Pre-tax savings', -a.pretax, 'save'],
    ['Tithe', -a.tithe, 'give'], ['Parents', -a.parents, 'parents'], ['Monthly costs', -a.fixed, 'fixed'],
    ['Left to save', a.leftover, 'left']
  ];
  const max = Math.max(1, a.gross);
  $('#waterfall').innerHTML = rows.map(([t, v, c]) => `<div><span>${t}</span><span class="bar" style="width:${Math.max(1, Math.abs(v) / max * 100)}%;background:${COLORS[c]}"></span><span class="num">${fmt(v)}</span></div>`).join('');

  // alerts
  const al = [];
  if (a.owed > 1000) al.push(`<div class="warn">Withholding plus 1099 set-asides fall about ${fmt(a.owed)} short. Two W-2 jobs on default "married" W-4s under-withhold. Fix: check the two-jobs box (Step 2) on both W-4s, or add about ${fmt(a.owed / Math.max(1, R.per.find(p => p.w2Months)?.w2Months || 12))} a month of extra withholding on one W-4 (line 4c).</div>`);
  if (a.leftover < 0) al.push(`<div class="warn">Spending is higher than take-home. Cut monthly costs or lower pre-tax savings until income recovers.</div>`);
  if (R.verdicts.emergency.status === 'no') al.push(`<div class="warn">${esc(R.verdicts.emergency.text)}</div>`);
  if (R.verdicts.roth.status === 'backdoor' && +s.hh.preTaxIRA > 0) al.push(`<div class="warn">Pre-tax IRA money will make backdoor Roth conversions partly taxable. Roll it into a 401(k) first.</div>`);
  if (!al.length) al.push('<div class="warn ok">No red flags in this scenario.</div>');
  const srcs = s.people.map((p, i) => `${esc(p.name)}: ${R.annual.wh[i].source === 'none' ? 'no W-2 months' : 'withholding from ' + R.annual.wh[i].source}`).join(' · ');
  $('#alerts').innerHTML = '<h3>Heads up</h3>' + al.join('') + `<p class="note">${srcs}. Import a pay slip to replace estimates.</p>`;

  // tax table
  const T = [
    ['Adjusted gross income', a.agi],
    [a.itemize ? `Itemized deduction (state taxes ${fmt(a.salt)}, giving ${fmt(a.charity)})` : 'Standard deduction (+ giving deduction)', -a.deduction],
    ['Qualified business income deduction', -a.qbi],
    ['Taxable income', a.taxable],
    ['Federal income tax (after child credit ' + fmt(a.ctc) + ')', a.fed],
    ['Self-employment tax', a.se], ['Additional Medicare tax', a.addlMed],
    ['Social Security and Medicare (W-2)', a.fica],
    ['California income tax', a.ca], ['California SDI', a.sdi]
  ];
  $('#taxTable').innerHTML = `<thead><tr><th>Item</th><th class="num">Amount</th></tr></thead><tbody>` +
    T.map(([t, v]) => `<tr><td>${t}</td><td class="num">${fmt(v)}</td></tr>`).join('') +
    `<tr class="tot"><td>Total tax</td><td class="num">${fmt(a.totalTax)}</td></tr>
     <tr><td>Next dollar is taxed at</td><td class="num">${pct(a.fedMarginal + a.caMarginal)} income tax</td></tr></tbody>`;

  // estimates
  const anyQ = a.quarterly.some(q => q.fed + q.ca > 1);
  $('#estBox').innerHTML = `<h3>Quarterly estimated payments</h3>` + (anyQ
    ? `<p class="note">Sized to the safe harbor (90% of this year's tax${+s.hh.priorYearTax ? ', or 110% of last year\'s, whichever is less' : ''}) and timed to when 1099 money comes in. California takes 30%, 40%, 0%, 30%.</p>
      <table class="stack"><thead><tr><th>Due</th><th class="num">IRS</th><th class="num">California</th></tr></thead><tbody>${a.quarterly.map(q => `<tr><td>${q.due}</td><td class="num">${fmt(q.fed)}</td><td class="num">${fmt(q.ca)}</td></tr>`).join('')}</tbody></table>`
    : '<p>No estimated payments needed; W-2 withholding covers this scenario.</p>');

  // months
  $('#monthTable').innerHTML = `<thead><tr><th>Month</th><th class="num">Gross</th><th class="num">Taxes</th><th class="num">Pre-tax</th><th class="num">Tithe</th><th class="num">Parents + costs</th><th class="num">Left</th></tr></thead><tbody>` +
    R.months.map(m => `<tr><td>${MON[m.m - 1]}</td><td class="num">${fmt(m.gross)}</td><td class="num">${fmt(m.payroll + m.withheld + m.reserve)}</td><td class="num">${fmt(m.pretax)}</td><td class="num">${fmt(m.tithe)}</td><td class="num">${fmt(m.parents + m.fixed)}</td><td class="num">${fmt(m.leftover)}</td></tr>`).join('') +
    `<tr class="tot"><td>Year</td><td class="num">${fmt(a.gross)}</td><td class="num">${fmt(R.months.reduce((x, m) => x + m.payroll + m.withheld + m.reserve, 0))}</td><td class="num">${fmt(R.months.reduce((x, m) => x + m.pretax, 0))}</td><td class="num">${fmt(a.tithe)}</td><td class="num">${fmt(a.parents + a.fixed)}</td><td class="num">${fmt(R.months.reduce((x, m) => x + m.leftover, 0))}</td></tr></tbody>`;
  if (location.hash === '#guide') renderGuide();
  if (location.hash === '#future' && window.renderFuture) renderFuture();
}

function drawChart() {
  const s = $('#chart'); if (!s || !R || s.closest('[hidden]')) return;
  const W = s.clientWidth, H = s.clientHeight; if (!W || !H) return;
  const small = W < 520, padL = small ? 6 : 52, padB = 26, padT = 24;
  const parts = m => [['tax', m.payroll + m.withheld + m.reserve], ['save', m.pretax], ['give', m.tithe], ['parents', m.parents], ['fixed', m.fixed], ['left', m.leftover]];
  const maxV = Math.max(1, ...R.months.map(m => m.gross));
  const minV = Math.min(0, ...R.months.map(m => m.leftover));
  const y = v => padT + (maxV - v) / (maxV - minV) * (H - padT - padB);
  const bw = (W - padL) / 12;
  let g = '';
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const v = minV + (maxV - minV) * i / ticks;
    g += `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>`;
    if (!small) g += `<text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${fmtK(v)}</text>`;
  }
  R.months.forEach((m, i) => {
    const x = padL + i * bw + bw * .15, w = bw * .7;
    let acc = 0;
    for (const [k, v] of parts(m)) {
      if (k === 'left' && v < 0) { g += `<rect x="${x}" y="${y(0)}" width="${w}" height="${y(v) - y(0)}" fill="${COLORS.tax}" opacity=".45"><title>${MON[i]}: short ${fmt(-v)}</title></rect>`; continue; }
      if (v <= 0) continue;
      g += `<rect x="${x}" y="${y(acc + v)}" width="${w}" height="${Math.max(0, y(acc) - y(acc + v))}" fill="${COLORS[k]}"><title>${MON[i]}: ${k} ${fmt(v)}</title></rect>`;
      acc += v;
    }
    g += `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--mute)">${small ? MON[i][0] : MON[i]}</text>`;
    if (m.se > 0 && !small) g += `<text x="${x + w / 2}" y="${y(m.gross) - 4}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--claret)">1099</text>`;
  });
  g += `<line x1="${padL}" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--ink)"/>`;
  s.innerHTML = g;
}
const ro = new ResizeObserver(() => drawChart()); ro.observe($('#chartBox'));

// ---------- scenarios UI ----------
function renderScenarioMenu() {
  $('#scenSel').innerHTML = store.scenarios.map((s, i) => `<option value="${i}"${i === store.current ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  $('#scenDel').disabled = store.scenarios.length < 2;
}
$('#scenSel').addEventListener('change', e => { store.current = +e.target.value; renderAll(); });
$('#scenDup').addEventListener('click', () => {
  const c = clone(S()); c.name = S().name + ' (copy)';
  store.scenarios.push(c); store.current = store.scenarios.length - 1; renderAll();
  const box = document.createElement('div');
  box.className = 'card'; box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:9;max-width:360px';
  box.innerHTML = `<label class="f">Name this scenario<input id="newName" value="${esc(c.name)}"></label><button class="btn pri" type="button" id="nameOk" style="margin-top:8px">Done</button>`;
  document.body.appendChild(box);
  const inp = box.querySelector('#newName'); inp.focus(); inp.select();
  const done = () => { c.name = inp.value.trim() || c.name; box.remove(); renderScenarioMenu(); renderResults(); queueSave(); };
  box.querySelector('#nameOk').addEventListener('click', done);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') done(); });
});
let delArm = false;
$('#scenDel').addEventListener('click', e => {
  if (store.scenarios.length < 2) return;
  if (!delArm) { delArm = true; e.target.textContent = 'Click again to delete'; setTimeout(() => { delArm = false; e.target.textContent = 'Delete'; }, 3000); return; }
  delArm = false; e.target.textContent = 'Delete';
  store.scenarios.splice(store.current, 1); store.current = Math.max(0, store.current - 1); renderAll();
});

function renderCompare() {
  const rs = store.scenarios.map(s => ({ s, r: E.compute(s) }));
  const rows = [
    ['Gross income', x => x.r.annual.gross], ['Total tax', x => x.r.annual.totalTax], ['Effective rate', x => x.r.annual.effRate, 'p'],
    ['Pre-tax savings', x => x.r.annual.pretax], ['Tithe', x => x.r.annual.tithe], ['Owed at tax time', x => x.r.annual.owed],
    ['Left to save (year)', x => x.r.annual.leftover], ['Left to save (month)', x => x.r.annual.leftover / 12], ['Roth route', x => x.r.verdicts.roth.status, 't']
  ];
  $('#cmpTable').innerHTML = `<thead><tr><th>2027</th>${rs.map(x => `<th class="num">${esc(x.s.name)}</th>`).join('')}</tr></thead><tbody>` +
    rows.map(([t, f, k]) => `<tr><td>${t}</td>${rs.map(x => { const v = f(x); return `<td class="num">${k === 'p' ? pct(v) : k === 't' ? esc(v) : fmt(v)}</td>`; }).join('')}</tr>`).join('') + '</tbody>';
  const svg = $('#cmpChart'); const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const vals = rs.map(x => x.r.annual.leftover / 12); const mx = Math.max(1, ...vals.map(Math.abs));
  const rowH = Math.min(46, (H - 10) / rs.length); const lab = Math.min(260, W * .42);
  svg.innerHTML = rs.map((x, i) => {
    const v = vals[i], w = Math.abs(v) / mx * (W - lab - 90);
    return `<text x="0" y="${i * rowH + rowH / 2 + 5}" font-size="14" fill="var(--ink)">${esc(x.s.name.length > 32 ? x.s.name.slice(0, 31) + '…' : x.s.name)}</text>
      <rect x="${lab}" y="${i * rowH + 6}" width="${w}" height="${rowH - 14}" fill="${v >= 0 ? 'var(--teal)' : 'var(--claret)'}"/>
      <text x="${lab + w + 8}" y="${i * rowH + rowH / 2 + 5}" font-size="14" font-weight="700" fill="var(--ink)">${fmt(v)}/mo</text>`;
  }).join('');
}

// ---------- guide ----------
const TOPICS = [
  ['roth', 'Backdoor Roth IRA', 'Roth money grows and comes out tax-free. Above the income limit you contribute to a traditional IRA with no deduction, then convert it to Roth a few days later. Do it every January for both of you. File Form 8606 each year.'],
  ['solo', 'Solo 401(k)', 'A 401(k) for self-employed income. You put in as the "employee" (shared limit with any W-2 401(k) that year) and as the "employer" (about 20% of net self-employment income). Fidelity, Schwab and E*Trade offer them free.'],
  ['estimates', 'Quarterly estimated taxes', 'No one withholds tax from 1099 pay, so the IRS and California expect payments during the year. Pay at IRS Direct Pay and FTB Web Pay, or raise withholding on a W-2 paycheck instead.'],
  ['scorp', 'S-corporation', 'An S-corp pays you a salary (with payroll tax) and the rest as distributions (without self-employment tax). It adds payroll, a separate return and California franchise tax, so it only pays off with steady, high profit.'],
  ['llc', 'LLC', 'A legal wrapper for liability. A one-person LLC is taxed exactly like working under your own name unless you elect S-corp treatment.'],
  ['qbi', 'QBI deduction', 'A deduction of up to 20% of self-employment profit. For consulting work it shrinks and disappears as household taxable income passes the limit.'],
  ['hsa', 'HSA and combining health plans', 'An HSA needs a high-deductible health plan. Compare each employer\'s family premium and deductible; one family plan is usually cheaper than two employee-only plans plus a child plan.'],
  ['dcfsa', 'Dependent care FSA', 'Pays daycare and preschool with pre-tax dollars. Elect it during open enrollment; it doesn\'t roll over, so elect only what you will spend.'],
  ['giving', 'Giving with tax sense', 'Generosity first, tax second. Giving appreciated shares instead of cash and timing big gifts in high-income years let the same gift cost you less.'],
  ['trust', 'Trusts', 'Estate tools, not income tax tools. A revocable living trust keeps your home out of probate and names who manages money for your daughter.'],
];
function renderGuide() {
  if (!R) return;
  $('#guide').innerHTML = TOPICS.map(([k, t, body]) => {
    const v = R.verdicts[k];
    const label = { yes: 'applies', no: 'not now', maybe: 'maybe', backdoor: 'use backdoor', direct: 'direct Roth', partial: 'partly' }[v.status] || v.status;
    return `<div class="card"><h3>${t}<span class="pill p-${v.status}">${label}</span></h3><p><b>For you:</b> ${esc(v.text)}</p><p class="note">${body}</p></div>`;
  }).join('');
  const a = R.annual;
  const emerg = (a.fixedMonthly + +S().hh.parents) * (+S().hh.emergencyMonths || 6);
  $('#order').innerHTML = [
    `Emergency fund: ${fmt(emerg)} in high-yield savings (${+S().hh.emergencyMonths || 6} months of costs and parent support).`,
    `401(k) up to each employer match (about ${fmt(a.match)} of free money this year).`,
    'Pay down any loan charging more than about 7%.',
    `Backdoor or direct Roth IRA: ${fmt(C.ira)} each.`,
    S().hh.hdhp ? `HSA up to ${fmt(C.hsaFamily)}, invested.` : 'HSA, if you pick a high-deductible plan.',
    `Rest of the 401(k) (${fmt(C.k401)} each) and the solo 401(k) in 1099 years.`,
    '529 for your daughter (no California deduction, but tax-free growth for school).',
    'Taxable brokerage account in broad index funds.'
  ].map(t => `<li>${esc(t)}</li>`).join('');
  if (window.renderTaxEditor) renderTaxEditor();
}

// ---------- imports ----------
function wireDrop(zone, input, handler) {
  input.addEventListener('change', () => input.files.length && handler([...input.files]));
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('over'); if (e.dataTransfer.files.length) handler([...e.dataTransfer.files]); });
}

// Bank statements
const CATS = [['housing', 'Rent or mortgage'], ['cars', 'Car loans'], ['studentLoans', 'Student loans'], ['childcare', 'Childcare'], ['insurance', 'Insurance'], ['food', 'Food'], ['other', 'Everything else'], ['giving', 'Giving'], ['parents', 'Parents'], ['income', 'Income'], ['transfer', 'Transfer (ignore)']];
let TX = [], TXO = {};
async function handleBank(files) {
  const st = $('#bankStatus'); TX = []; TXO = {}; let via = 'in your browser';
  try {
    for (const f of files) {
      st.textContent = `Reading ${f.name}…`;
      if (/\.csv$/i.test(f.name) || f.type === 'text/csv') TX.push(...E.normalizeTx(E.parseCSV(await f.text())));
      else {
        const r = await Readers.readStatementPdf(f, t => st.textContent = t);
        TX.push(...r.tx); via = r.via;
      }
    }
    st.textContent = TX.length ? `${TX.length} transactions read (${via}). Check the categories, then apply.` : 'No transactions found in those files.';
    renderBank();
  } catch (e) { st.textContent = 'Could not read that file: ' + (e.message || e.code || 'unknown error'); }
}
function renderBank() {
  if (!TX.length) { $('#bankResult').innerHTML = ''; return; }
  const sum = E.summarizeTx(TX, TXO);
  const m = sum.monthly;
  const cards = CATS.filter(([k]) => m[k]).map(([k, t]) => `<tr><td>${t}</td><td class="num">${fmt(Math.abs(m[k]))}</td></tr>`).join('');
  const shown = TX.slice(0, 300);
  $('#bankResult').innerHTML = `<h3>Monthly averages over ${sum.months} month(s)</h3><table><tbody>${cards}</tbody></table>
    <button class="btn pri" type="button" id="bankApply" style="margin:12px 0">Use these as my monthly costs</button>
    <details><summary>Check categories (${TX.length}${TX.length > 300 ? ', first 300 shown' : ''})</summary><div class="txlist"><table><tbody>${shown.map((t, i) => {
      const k = TXO[i] || E.categorize(t);
      return `<tr><td>${esc(t.date)}</td><td>${esc(t.desc)}</td><td class="num">${fmt(t.amount)}</td><td><select data-tx="${i}" aria-label="Category">${CATS.map(([c, l]) => `<option value="${c}"${c === k ? ' selected' : ''}>${l}</option>`).join('')}</select></td></tr>`;
    }).join('')}</tbody></table></div></details>`;
}
$('#bankResult').addEventListener('change', e => { const i = e.target.dataset.tx; if (i != null) { TXO[i] = e.target.value; renderBank(); } });
$('#bankResult').addEventListener('click', e => {
  if (e.target.id !== 'bankApply') return;
  const m = E.summarizeTx(TX, TXO).monthly; const h = S().hh;
  for (const k of ['housing', 'cars', 'studentLoans', 'childcare', 'insurance', 'food', 'other']) h.fixed[k] = Math.round(Math.max(0, -(m[k] || 0)));
  if (m.parents) h.parents = Math.round(Math.max(0, -m.parents));
  h.fixedSource = 'your statements';
  renderHousehold(); update(); $('#bankStatus').textContent = 'Applied. Your plan now uses these averages.';
  location.hash = '#plan';
});
wireDrop($('#bankDrop'), $('#bankFile'), handleBank);

// Pay slips: several at once, averaged per person
const PSF = [['gross', 'Gross pay'], ['k401', '401(k)'], ['premiums', 'Health premiums'], ['hsa', 'HSA'], ['dcfsa', 'Dependent care FSA'], ['fed', 'Federal tax withheld'], ['ca', 'California tax withheld'], ['ss', 'Social Security'], ['med', 'Medicare'], ['sdi', 'CA SDI'], ['net', 'Net pay'], ['periodsPerYear', 'Pay periods per year']];
let SLIPS = [];
function renderPsPeople() { $('#psPerson').innerHTML = S().people.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join(''); }
function renderPsForm() {
  if (!SLIPS.length) { $('#psForm').innerHTML = '<button class="btn" type="button" id="psManual" style="margin-top:12px">Type one in by hand</button>'; return; }
  const people = S().people;
  const counts = people.map((p, i) => SLIPS.filter(s => s.person === i && !s.skip).length);
  $('#psForm').innerHTML = SLIPS.map((s, i) => `<div class="card" style="margin-top:12px;background:var(--bg)">
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:end;justify-content:space-between">
        <div><b>${esc(s.file)}</b>${s.vals.payDate ? ` <span class="note">paid ${esc(s.vals.payDate)}</span>` : ''}<div class="note">${esc(s.status || '')}</div></div>
        <label class="f">Whose<select data-slip="${i}" data-f="person">${people.map((p, j) => `<option value="${j}"${j === s.person ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        <button class="x" type="button" data-rmslip="${i}">Remove</button>
      </div>
      <details${s.open ? ' open' : ''}><summary>Numbers for this pay period</summary>
        <div class="grid2" style="margin-top:8px">${PSF.map(([k, t]) => `<label class="f">${t}<input data-slip="${i}" data-f="${k}" value="${esc(s.vals[k] ?? '')}" inputmode="decimal"></label>`).join('')}</div>
      </details>
      ${s.text ? `<details><summary>What the reader saw (not saved)</summary><pre style="white-space:pre-wrap;font-size:12px;max-height:240px;overflow:auto">${esc(s.text)}</pre></details>` : ''}
      <label class="c"><input type="checkbox" data-slip="${i}" data-f="skip"${s.skip ? ' checked' : ''}>Bonus or unusual check (leave out of the averages)</label>
    </div>`).join('') +
    `<label class="c"><input type="checkbox" name="setSalary" checked>Also set salary, 401(k) % and benefits from these slips</label>
     <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn pri" type="submit">Use ${SLIPS.filter(s => !s.skip).length} pay slip(s)</button><button class="btn" type="button" id="psManual">Add one by hand</button><button class="btn" type="button" id="psClear">Clear list</button></div>
     <p class="note">${people.map((p, i) => `${esc(p.name)}: ${counts[i]}`).join(' · ')}. Each person's slips are averaged per pay period.</p>`;
}
async function readSlip(s, f) {
  const r = await Readers.readPayslip(f, t => { s.status = t; renderPsForm(); });
  s.via = r.via; s.text = (r.text || '').slice(0, 6000);
  return r.vals || {};
}
async function handlePs(files) {
  const st = $('#psStatus'); const person = +$('#psPerson').value;
  const added = files.map(f => ({ file: f.name, person, vals: {}, status: 'Waiting…', f }));
  SLIPS.push(...added); renderPsForm();
  let ok = 0;
  for (const [n, s] of added.entries()) {
    st.textContent = `Reading pay slip ${n + 1} of ${added.length}…`;
    s.status = 'Reading…'; renderPsForm();
    try {
      const v = await readSlip(s, s.f);
      s.vals = v; s.skip = !!v.bonus; s.status = (v.bonus ? 'Looks like a bonus check, so it is left out of the averages. ' : '') + `Read by the ${s.via}. Check against the slip.`; if (/missed/.test(s.via)) s.open = true; ok++;
    } catch (e) { s.status = (e.message || 'Could not read it.') + ' Type the numbers in.'; s.open = true; }
    delete s.f; renderPsForm();
  }
  st.textContent = `${ok} of ${added.length} read. Check the numbers, fix anything off, then press Use.`;
}
$('#psForm').addEventListener('input', e => {
  const i = e.target.dataset.slip; if (i == null) return;
  const s = SLIPS[+i], f = e.target.dataset.f;
  if (f === 'person') { s.person = +e.target.value; renderPsForm(); }
  else if (f === 'skip') { s.skip = e.target.checked; renderPsForm(); }
  else s.vals[f] = e.target.value;
});
$('#psForm').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.rmslip != null) { SLIPS.splice(+b.dataset.rmslip, 1); renderPsForm(); }
  if (b.id === 'psManual') { SLIPS.push({ file: 'Typed in', person: +$('#psPerson').value, vals: { periodsPerYear: 26 }, status: '', open: true }); renderPsForm(); }
  if (b.id === 'psClear') { SLIPS = []; renderPsForm(); $('#psStatus').textContent = ''; }
});
$('#psForm').addEventListener('submit', e => {
  e.preventDefault();
  const setSalary = new FormData(e.target).get('setSalary');
  const numv = x => { const n = parseFloat(String(x ?? '').replace(/[$,]/g, '')); return Number.isFinite(n) ? n : 0; };
  const used = SLIPS.filter(s => !s.skip);
  if (!used.length) { $('#psStatus').textContent = 'No pay slips to use yet.'; return; }
  if (used.some(s => !numv(s.vals.periodsPerYear))) { $('#psStatus').textContent = 'Each slip needs pay periods per year.'; return; }
  const names = [];
  S().people.forEach((p, i) => {
    const mine = used.filter(s => s.person === i); if (!mine.length) return;
    const avg = {};
    for (const [k] of PSF) avg[k] = mine.reduce((a, s) => a + numv(s.vals[k]), 0) / mine.length;
    const freq = {}; mine.forEach(s => { const pp = numv(s.vals.periodsPerYear); freq[pp] = (freq[pp] || 0) + 1; });
    avg.periodsPerYear = +Object.keys(freq).sort((a, b) => freq[b] - freq[a])[0];
    const dates = mine.map(s => s.vals.payDate).filter(Boolean).sort();
    p.payslip = { ...avg, count: mine.length, label: `average of ${mine.length} pay slip${mine.length > 1 ? 's' : ''}${dates.length ? ', latest ' + dates[dates.length - 1] : ''}` };
    if (setSalary && avg.gross) {
      const seg = p.segments.find(s => s.type === 'w2'); if (seg) seg.salary = Math.round(avg.gross * avg.periodsPerYear);
      p.k401Pct = Math.round(avg.k401 / avg.gross * 1000) / 10;
      if (+S().hh.benefitsPerson === i) {
        S().hh.premiumsMonthly = Math.round(avg.premiums * avg.periodsPerYear / 12);
        if (avg.hsa) { S().hh.hdhp = true; S().hh.hsaAnnual = Math.round(avg.hsa * avg.periodsPerYear); }
        if (avg.dcfsa) S().hh.dcfsa = Math.round(avg.dcfsa * avg.periodsPerYear);
      }
    }
    names.push(`${p.name} (${mine.length})`);
  });
  renderPeople(); renderHousehold(); update();
  $('#psStatus').textContent = `Applied: ${names.join(', ')}. Withholding now comes from the averaged slips.`;
});
wireDrop($('#psDrop'), $('#psFile'), handlePs);

function renderAll() { renderScenarioMenu(); renderPeople(); renderHousehold(); renderPsPeople(); renderPsForm(); R = E.compute(S()); renderResults(); route(); }
renderAll();
App.boot = async function (initial) {
  if (initial && loadObj(initial)) renderAll();
  booted = true;
  setSave(Store.mode === 'cloud' ? 'Synced' : 'Saved on this device');
  Store.watch(remote => { if (loadObj(remote)) { renderAll(); setSave('Updated from your household'); } });
  renderSettings();
  route();
};
App.replace = function (o) { if (loadObj(o)) { renderAll(); queueSave(); return true; } return false; };
App.data = () => store;
App.cur = () => S();
App.rerenderInputs = () => { renderPeople(); renderHousehold(); };
App.result = () => R;
App.save = () => queueSave();
App.recompute = () => { R = E.compute(S()); renderResults(); queueSave(); };
App.addScenario = sc => { store.scenarios.push(sc); store.current = store.scenarios.length - 1; renderAll(); queueSave(); };
}
