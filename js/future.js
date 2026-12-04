// Future tab (giving room, retirement, college, home) and the editable tax figures.
(function () {
'use strict';
const E = window.PlannerEngine, C = E.C;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = v => (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
const fmtK = v => (v < 0 ? '−$' : '$') + (Math.abs(v) >= 1e6 ? (Math.abs(v) / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1000 ? Math.round(Math.abs(v) / 1000) + 'k' : Math.round(Math.abs(v)));
const pct = v => Math.round(v * 1000) / 10 + '%';
const num = v => { const x = parseFloat(String(v).replace(/[$,%]/g, '')); return Number.isFinite(x) ? x : 0; };

const DEFAULT_FUTURE = {
  sample: true,
  ages: { you: 35, spouse: 35, retireAge: 65, kidAge: 3 },
  bal: { k401: 0, ira: 0, roth: 0, hsa: 0, brokerage: 0, c529: 0 },
  ret: { rate: 5, growth: 3, inflation: 3 },
  college: { costToday: 40000, years: 4, inflation: 5, monthly: 0 },
  home: { price: 1300000, downPct: 20, rate: 6.5, years: 30, taxPct: 1.25, insurance: 2400, hoa: 0, closingPct: 3, saved: 0 },
  give: { retirePct: 15, roth: 15000, college: 0, house: 0, emergency: 0, tryPct: 10 }
};
function F() {
  const st = App.data();
  if (!st.future) st.future = JSON.parse(JSON.stringify(DEFAULT_FUTURE));
  for (const [k, v] of Object.entries(DEFAULT_FUTURE)) if (st.future[k] == null) st.future[k] = JSON.parse(JSON.stringify(v));
  return st.future;
}
const inp = (label, path, val, note = '') => `<label class="f">${label}<input data-fk="${path}" value="${esc(val)}" inputmode="decimal">${note ? `<span class="note">${note}</span>` : ''}</label>`;

window.renderFuture = function () {
  const box = $('#futureBody'); if (!box || !App.cur) return;
  const f = F(), s = App.cur(), R = E.compute(s), a = R.annual;
  const tithePct = +s.hh.tithePct || 0;

  // ---- giving room ----
  const g = E.givingRoom(s, f.give);
  const trial = JSON.parse(JSON.stringify(s)); trial.hh.tithePct = num(f.give.tryPct);
  const tr = E.compute(trial).annual;
  const costPerDollar = 1 - g.marginal;

  // ---- retirement ----
  const years = Math.max(0, num(f.ages.retireAge) - Math.min(num(f.ages.you), num(f.ages.spouse)));
  const start = num(f.bal.k401) + num(f.bal.ira) + num(f.bal.roth) + num(f.bal.hsa) + num(f.bal.brokerage);
  const annual = a.pretax + a.match + num(f.give.roth);
  const path = E.project({ start, annual, years, rate: num(f.ret.rate) / 100, growth: num(f.ret.growth) / 100 });
  const end = path[path.length - 1];
  const real = end / Math.pow(1 + num(f.ret.inflation) / 100, years);
  const spendToday = (a.fixedMonthly + num(s.hh.parents)) * 12 + a.tithe;

  // ---- college ----
  const col = E.college({ childAge: num(f.ages.kidAge), costToday: num(f.college.costToday), years: num(f.college.years), inflation: num(f.college.inflation) / 100, rate: num(f.ret.rate) / 100, have: num(f.bal.c529), monthly: num(f.college.monthly) });

  // ---- home ----
  const h = E.home(s, f.home, { name: 'Buy a home: ' + fmtK(num(f.home.price)) });
  const monthsToSave = g.leftover > 0 ? Math.max(0, h.cashNeeded - num(f.home.saved)) / (g.leftover / 12) : Infinity;

  box.innerHTML = `
  ${f.sample ? '<p class="note"><span class="sample">sample numbers</span> Ages, balances and home price below are placeholders until you change them.</p>' : ''}
  <div class="cols">
    <div class="card"><h2>How much more you could give</h2>
      <p>You give <b>${fmt(a.tithe)}</b> a year, ${pct(g.currentPct)} of gross income. After the savings targets below, about <b>${fmt(Math.max(0, g.spare))}</b> a year is still not set aside for anything.
      ${g.spare > 0 ? `Because ${a.itemize ? 'you itemize, each $1 given saves about ' + pct(g.marginal) + ' in income tax, so' : 'of state tax savings,'} that cash could fund about <b>${fmt(g.extraGift)}</b> more in gifts, bringing giving to <b>${pct(g.possiblePct)}</b> of gross.` : 'Meeting these targets uses all of it, so extra giving would come out of savings.'}</p>
      <div class="grid2">
        ${inp('Retirement savings goal, % of gross', 'give.retirePct', f.give.retirePct)}
        ${inp('Roth IRAs per year', 'give.roth', f.give.roth)}
        ${inp('529 per month', 'give.college', f.give.college)}
        ${inp('House fund per month', 'give.house', f.give.house)}
        ${inp('Emergency fund per month', 'give.emergency', f.give.emergency)}
      </div>
      <h3 style="margin-top:16px">Try a different giving level</h3>
      <label class="f">Give % of gross<input type="range" min="0" max="30" step="1" data-fk="give.tryPct" value="${esc(f.give.tryPct)}"></label>
      <table class="stack"><thead><tr><th></th><th class="num">Now (${tithePct}%)</th><th class="num">At ${num(f.give.tryPct)}%</th></tr></thead><tbody>
        <tr><td>Given per year</td><td class="num">${fmt(a.tithe)}</td><td class="num">${fmt(tr.tithe)}</td></tr>
        <tr><td>Total tax</td><td class="num">${fmt(a.totalTax)}</td><td class="num">${fmt(tr.totalTax)}</td></tr>
        <tr><td>Left to save per month</td><td class="num">${fmt(a.leftover / 12)}</td><td class="num">${fmt(tr.leftover / 12)}</td></tr>
        <tr><td>Left after savings targets, per month</td><td class="num">${fmt((a.leftover - g.saveTargets) / 12)}</td><td class="num">${fmt((tr.leftover - g.saveTargets) / 12)}</td></tr>
      </tbody></table>
      <p class="note">Each extra dollar given costs you about ${fmt(costPerDollar * 100)} per $100 after taxes. Giving appreciated stock instead of cash lowers the cost further.</p>
    </div>

    <div class="card"><h2>Retirement</h2>
      <div class="grid2">
        ${inp('Your age', 'ages.you', f.ages.you)}${inp('Spouse age', 'ages.spouse', f.ages.spouse)}${inp('Retire at', 'ages.retireAge', f.ages.retireAge)}
        ${inp('401(k)s now', 'bal.k401', f.bal.k401)}${inp('Traditional IRAs', 'bal.ira', f.bal.ira)}${inp('Roth IRAs', 'bal.roth', f.bal.roth)}
        ${inp('HSA', 'bal.hsa', f.bal.hsa)}${inp('Brokerage', 'bal.brokerage', f.bal.brokerage)}
        ${inp('Return per year %', 'ret.rate', f.ret.rate, 'conservative: 5')}${inp('Saving grows per year %', 'ret.growth', f.ret.growth)}${inp('Inflation %', 'ret.inflation', f.ret.inflation)}
      </div>
      <p>Saving <b>${fmt(annual)}</b> a year (401(k)s, HSA, employer match and Roth IRAs), you'd have about <b>${fmtK(end)}</b> at ${num(f.ages.retireAge)}, or <b>${fmtK(real)}</b> in today's dollars. At a 4% draw that supports about <b>${fmt(real * .04)}</b> a year in today's money, before Social Security. Today you spend about ${fmt(spendToday)} a year on costs, parents and giving.</p>
      <div class="fig" style="min-height:220px" id="retBox"><svg id="retChart" role="img" aria-label="Retirement savings projection"></svg></div>
    </div>

    <div class="card"><h2>College for your daughter</h2>
      <div class="grid2">
        ${inp('Her age now', 'ages.kidAge', f.ages.kidAge)}${inp('529 balance', 'bal.c529', f.bal.c529)}${inp('Putting in per month', 'college.monthly', f.college.monthly)}
        ${inp('Cost per year today', 'college.costToday', f.college.costToday, 'UC in-state with housing is about $40k')}${inp('Years of school', 'college.years', f.college.years)}${inp('College inflation %', 'college.inflation', f.college.inflation)}
      </div>
      <p>School starts in ${col.until} years and would cost about <b>${fmtK(col.cost)}</b> in future dollars. Your 529 is on track for <b>${fmtK(col.projected)}</b>. To cover it all, save about <b>${fmt(col.needMonthly)}</b> a month. Covering half is a common goal; financial aid, grandparents' gifts and her own work can fill the rest.</p>
      <button class="btn" type="button" id="useCollege">Use ${fmt(col.needMonthly / 2)}/mo (half) in giving room targets</button>
      <p class="note">California gives no state deduction for 529s, but growth is tax-free for school. Unused money can roll into her Roth IRA (up to $35k lifetime) after 15 years.</p>
    </div>

    <div class="card"><h2>Buying a home</h2>
      <div class="grid2">
        ${inp('Price', 'home.price', f.home.price)}${inp('Down payment %', 'home.downPct', f.home.downPct)}${inp('Mortgage rate %', 'home.rate', f.home.rate)}
        ${inp('Loan years', 'home.years', f.home.years)}${inp('Property tax %', 'home.taxPct', f.home.taxPct, 'Alameda is about 1.2–1.3%')}${inp('Home insurance / yr', 'home.insurance', f.home.insurance)}
        ${inp('HOA / mo', 'home.hoa', f.home.hoa)}${inp('Closing costs %', 'home.closingPct', f.home.closingPct)}${inp('Saved for it so far', 'home.saved', f.home.saved)}
      </div>
      <table class="stack"><thead><tr><th></th><th class="num">Amount</th></tr></thead><tbody>
        <tr><td>Monthly payment (loan, tax, insurance, HOA)</td><td class="num">${fmt(h.monthly)}</td></tr>
        <tr><td>Your housing cost now</td><td class="num">${fmt(num(s.hh.fixed.housing))}</td></tr>
        <tr><td>Cash needed (down + closing)</td><td class="num">${fmt(h.cashNeeded)}</td></tr>
        <tr><td>Time to save it at today's pace</td><td class="num">${Number.isFinite(monthsToSave) ? (monthsToSave / 12).toFixed(1) + ' years' : 'not reachable now'}</td></tr>
        <tr><td>Total tax, first year owning</td><td class="num">${fmt(h.taxAfter)} (${h.taxAfter <= h.taxBefore ? 'saves ' + fmt(h.taxBefore - h.taxAfter) : 'adds ' + fmt(h.taxAfter - h.taxBefore)})</td></tr>
        <tr><td>Left to save per month after buying</td><td class="num">${fmt(h.leftoverAfter)} (now ${fmt(h.leftoverBefore)})</td></tr>
      </tbody></table>
      <button class="btn pri" type="button" id="homeScenario" style="margin-top:10px">Save as a scenario</button>
      <p class="note">Mortgage interest counts on loans up to $750k. Your state tax deduction is capped, so property tax may add little federal benefit once state income tax fills the cap.</p>
    </div>
  </div>`;
  drawRet(path, num(f.ages.retireAge) - years);
  box._h = h; box._col = col;
};

function drawRet(path, startAge) {
  const svg = $('#retChart'); if (!svg) return;
  const draw = () => {
    const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H || path.length < 2) { svg.innerHTML = ''; return; }
    const pl = W < 420 ? 8 : 48, pb = 22, pt = 10, max = Math.max(1, ...path);
    const x = i => pl + i / (path.length - 1) * (W - pl - 8), y = v => pt + (1 - v / max) * (H - pt - pb);
    let g = '';
    for (let t = 0; t <= 3; t++) { const v = max * t / 3; g += `<line x1="${pl}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>` + (pl > 10 ? `<text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${fmtK(v)}</text>` : ''); }
    g += `<path d="M${path.map((v, i) => `${x(i)},${y(v)}`).join(' L')} L${x(path.length - 1)},${y(0)} L${x(0)},${y(0)} Z" fill="var(--teal)" opacity=".18"/>`;
    g += `<polyline points="${path.map((v, i) => `${x(i)},${y(v)}`).join(' ')}" fill="none" stroke="var(--teal)" stroke-width="2.5"/>`;
    const step = Math.max(1, Math.round((path.length - 1) / 6));
    for (let i = 0; i < path.length; i += step) g += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--mute)">${startAge + i}</text>`;
    svg.innerHTML = g;
  };
  draw();
  if (!svg._ro) { svg._ro = new ResizeObserver(() => draw()); svg._ro.observe(svg.parentElement); }
}

let fTimer = null;
document.addEventListener('input', e => {
  const k = e.target.dataset.fk; if (!k) return;
  const f = F(); const [a, b] = k.split('.');
  f[a][b] = num(e.target.value); f.sample = false;
  App.save();
  clearTimeout(fTimer);
  // re-render after typing pauses so the cursor isn't lost mid-number
  fTimer = setTimeout(() => { const id = document.activeElement && document.activeElement.dataset.fk; renderFuture(); if (id) { const el = document.querySelector(`[data-fk="${id}"]`); if (el) { el.focus(); if (el.type !== 'range') { const l = el.value.length; el.setSelectionRange(l, l); } } } }, e.target.type === 'range' ? 0 : 600);
});
document.addEventListener('click', e => {
  if (e.target.id === 'homeScenario') { const h = $('#futureBody')._h; if (h) { App.addScenario(h.scenario); location.hash = '#plan'; } }
  if (e.target.id === 'useCollege') { const c = $('#futureBody')._col; if (c) { F().give.college = Math.round(c.needMonthly / 2); App.save(); renderFuture(); } }
});

// ---------- editable tax figures (Guide tab) ----------
const SCALARS = [['fedStd', 'Federal standard deduction'], ['k401', '401(k) employee limit'], ['ira', 'IRA limit'], ['rothLo', 'Roth phase-out starts (MFJ)'], ['rothHi', 'Roth phase-out ends (MFJ)'], ['ssBase', 'Social Security wage base'], ['hsaFamily', 'HSA family limit'], ['dcfsa', 'Dependent care FSA'], ['saltCap', 'SALT cap'], ['saltPhase', 'SALT cap shrinks above'], ['qbiThreshold', 'QBI phase-out starts (MFJ)'], ['ctc', 'Child tax credit'], ['caStd', 'CA standard deduction'], ['caPersonalCredit', 'CA personal credit (each)'], ['caDependentCredit', 'CA dependent credit'], ['caSdi', 'CA SDI rate (0.013 = 1.3%)']];
const bracketText = br => br.map(([t, r]) => `${+(r * 100).toFixed(2)}% ${t === Infinity ? 'and up' : t}`).join('\n');
function parseBrackets(txt) {
  const rows = txt.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/([\d.]+)\s*%?\s+(and up|[\d,]+)/i); if (!m) return null;
    return [/and up/i.test(m[2]) ? null : +m[2].replace(/,/g, ''), +m[1] / 100];
  });
  return rows.every(Boolean) && rows.length ? rows : null;
}
window.renderTaxEditor = function () {
  const t = $('#constTable'); if (!t) return;
  const over = App.data().tax || {};
  t.innerHTML = `<tbody>${SCALARS.map(([k, l]) => `<tr><td>${l}${k in over ? ' <span class="pill p-maybe">edited</span>' : ''}</td><td><input data-tax="${k}" value="${esc(C[k])}" inputmode="decimal" style="width:100%;min-height:40px;border:1.5px solid var(--line);border-radius:8px;background:var(--bg);padding:4px 8px"></td></tr>`).join('')}
    <tr><td>Federal brackets (MFJ)<br><span class="note">rate, then income up to</span></td><td><textarea data-taxb="fedBrackets" rows="7" style="width:100%;border:1.5px solid var(--line);border-radius:8px;background:var(--bg);padding:6px 8px;font:inherit">${esc(bracketText(C.fedBrackets))}</textarea></td></tr>
    <tr><td>California brackets (MFJ)${'caBrackets' in over ? '' : '<br><span class="note">2026 schedule</span>'}</td><td><textarea data-taxb="caBrackets" rows="9" style="width:100%;border:1.5px solid var(--line);border-radius:8px;background:var(--bg);padding:6px 8px;font:inherit">${esc(bracketText(C.caBrackets))}</textarea></td></tr>
    </tbody>`;
  const r = $('#taxReset'); if (r) r.hidden = !Object.keys(over).length;
};
let tTimer = null;
document.addEventListener('input', e => {
  const k = e.target.dataset.tax, kb = e.target.dataset.taxb; if (!k && !kb) return;
  const st = App.data(); st.tax = st.tax || {};
  if (k) { const v = num(e.target.value); if (!Number.isFinite(v)) return; st.tax[k] = v; }
  else { const br = parseBrackets(e.target.value); e.target.style.borderColor = br ? '' : 'var(--claret)'; if (!br) return; st.tax[kb] = br; }
  E.setTaxFigures(st.tax);
  clearTimeout(tTimer); tTimer = setTimeout(() => App.recompute(), 400);
});
document.addEventListener('click', e => {
  if (e.target.id !== 'taxReset') return;
  App.data().tax = {}; E.setTaxFigures({}); App.recompute(); renderTaxEditor();
});
})();
