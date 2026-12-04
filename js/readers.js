// Readers for pay slips and bank statements.
// Free path: pdf.js text (and Tesseract OCR for photos) + pattern rules. Optional path: your own Anthropic API key.
(function (root) {
'use strict';

const MONEY = /-?\(?\$?\s?\d{1,3}(?:,\d{3})*(?:\.\d{2})\)?|-?\(?\$?\s?\d+\.\d{2}\)?/g;
function toNum(s) {
  if (s == null) return NaN;
  const neg = /^\s*-|\(.*\)|-\s*$/.test(s);
  const v = parseFloat(String(s).replace(/[^0-9.]/g, ''));
  return Number.isFinite(v) ? (neg ? -v : v) : NaN;
}
// First amount after the label on the same line is the current period on almost every stub (YTD comes after).
function amountsAfter(line, re) {
  const m = line.match(re); if (!m) return [];
  const rest = line.slice(m.index + m[0].length);
  // drop hours x rate pairs like "80.00 52.88" only when followed by a larger amount: keep it simple, take all
  return (rest.match(MONEY) || []).map(toNum).filter(Number.isFinite);
}

const PAY_FIELDS = {
  gross: [/total\s+gross(?:\s+pay)?/i, /gross\s+(?:pay|earnings|wages)/i, /total\s+earnings/i, /\bgross\b/i],
  net: [/net\s+(?:pay|check|amount)/i, /take[\s-]?home/i, /direct\s+deposit\s+total/i],
  fed: [/fed(?:eral)?\.?\s*(?:income\s*|inc\.?\s*)?(?:tax|w\/?h|withholding|wh)\b/i, /federal\s+withholding/i, /\bfitw?\b/i, /\bfed\s*it\b/i, /\bfwt\b/i],
  ca: [/(?:\bca\b|calif\w*)\s*(?:state\s*)?(?:income\s*|inc\.?\s*)?(?:tax|w\/?h|withholding|pit|it)\b/i, /state\s*(?:income\s*)?tax\s*[-–:]?\s*ca\b/i, /\bstate\s*(?:income\s*)?(?:tax|withholding)\b/i, /\bsitw?\b/i, /\bswt\b/i],
  ss: [/social\s*security|\boasdi\b|soc\.?\s*sec|fica[\s-]*(?:ss|oasdi)|\bss\s*tax\b/i],
  med: [/medicare|fica[\s-]*med|\bmed\s*ee\b|\bmwt\b/i],
  sdi: [/\b(?:ca\s*)?(?:sdi|vpdi)\b|state\s*disab|ca\s*disability/i],
  k401: [/401\s*\(?k\)?(?!\s*roth)(?:\s*pre[\s-]?tax)?/i, /pre[\s-]?tax\s*(?:401|retire)/i, /\b401k\s*ee\b/i],
  hsa: [/\bhsa\b|health\s*savings/i],
  dcfsa: [/dependent\s*care|\bdcap\b|\bdc\s*fsa\b|\bdcfsa\b/i],
};
const PREMIUM = /\b(medical|dental|vision|med\s*pretax|health\s*ins)/i;

function parsePayslip(text) {
  const lines = text.split(/\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const vals = {}; const found = [];
  for (const [k, pats] of Object.entries(PAY_FIELDS)) {
    outer: for (const re of pats) {
      for (const line of lines) {
        if (k === 'k401' && /roth/i.test(line)) continue;
        if (k === 'gross' && /ytd\s*gross|year.to.date/i.test(line) && !/current/i.test(line)) continue;
        if (k === 'med' && PREMIUM.test(line) && !/medicare/i.test(line)) continue;
        if (k === 'ca' && /sdi|disab|unemploy|\bui\b|ett/i.test(line)) continue;
        if (k === 'fed' && /medicare|social|oasdi|unemploy|futa/i.test(line)) continue;
        const nums = amountsAfter(line, re).filter(v => Math.abs(v) >= 0.01);
        if (nums.length) {
          // gross lines often carry hours and rate first: prefer the first value > 100 when there are 3+ numbers
          let v = nums[0];
          if (k === 'gross' && nums.length >= 3) v = nums.find(x => Math.abs(x) > 100) ?? v;
          vals[k] = Math.abs(v); found.push(k); break outer;
        }
      }
    }
  }
  let prem = 0;
  for (const line of lines) {
    if (!PREMIUM.test(line) || /medicare/i.test(line)) continue;
    const nums = amountsAfter(line, PREMIUM); if (nums.length) prem += Math.abs(nums[0]);
  }
  if (prem) { vals.premiums = Math.round(prem * 100) / 100; found.push('premiums'); }

  const t = text.toLowerCase();
  let ppy = /bi[\s-]?weekly|every\s*2\s*weeks/.test(t) ? 26 : /semi[\s-]?monthly/.test(t) ? 24 : /\bweekly\b/.test(t) ? 52 : /\bmonthly\b/.test(t) ? 12 : 0;
  const dates = [...text.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/g)].map(m => new Date(+(m[3].length === 2 ? '20' + m[3] : m[3]), +m[1] - 1, +m[2]));
  if (!ppy && dates.length >= 2) {
    const days = Math.abs(dates[1] - dates[0]) / 864e5 + 1;
    ppy = days <= 8 ? 52 : days <= 14 ? 26 : days <= 17 ? 24 : days <= 32 ? 12 : 0;
  }
  if (ppy) { vals.periodsPerYear = ppy; found.push('periodsPerYear'); }
  const pd = text.match(/(?:pay|check|advice)\s*date[:\s]*(\d{1,2}\/\d{1,2}\/\d{2,4})/i);
  if (pd) { const [m, d, y] = pd[1].split('/'); vals.payDate = `${y.length === 2 ? '20' + y : y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`; }
  if (/bonus|commission|off[\s-]?cycle/i.test(text) && vals.gross && !/regular/i.test(text)) vals.bonus = true;
  return { vals, found };
}

// Statement lines like "01/03 PG&E WEB ONLINE 120.50 4,512.33" or "01/05/2027 Payroll ACME 7,000.00"
function parseStatement(text, year) {
  const yr = year || new Date().getFullYear();
  const out = []; let sign = 0;
  for (const raw of text.split(/\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim(); if (!line) continue;
    if (/^(deposits?|credits?|additions|money in)\b/i.test(line)) { sign = 1; continue; }
    if (/^(withdrawals?|debits?|checks? paid|payments?|purchases?|subtractions|money out|electronic withdrawals|atm)/i.test(line)) { sign = -1; continue; }
    const m = line.match(/^(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s+(.+?)\s+(-?\(?\$?[\d,]+\.\d{2}\)?)(?:\s+(-?\$?[\d,]+\.\d{2}))?$/);
    if (!m) continue;
    let amt = toNum(m[3]);
    if (!Number.isFinite(amt) || /balance|total/i.test(m[2])) continue;
    if (amt > 0 && sign === -1) amt = -amt;
    if (amt > 0 && sign === 0 && !/deposit|payroll|credit|refund|transfer from|interest/i.test(m[2])) amt = -amt;
    const parts = m[1].split('/');
    const y = parts[2] ? (parts[2].length === 2 ? '20' + parts[2] : parts[2]) : yr;
    out.push({ date: `${y}-${parts[0].padStart(2, '0')}-${parts[1].padStart(2, '0')}`, desc: m[2], amount: amt, cat: '' });
  }
  return out;
}

// ---------- browser-only helpers ----------
const loaded = {};
function loadScript(src) {
  if (!loaded[src]) loaded[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); });
  return loaded[src];
}
async function pdfjs() {
  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  return window.pdfjsLib;
}
async function pdfText(file) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  let text = '';
  for (let i = 1; i <= Math.min(doc.numPages, 20); i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    let lastY = null;
    for (const it of c.items) { const y = it.transform[5]; text += (lastY !== null && Math.abs(y - lastY) > 2 ? '\n' : ' ') + it.str; lastY = y; }
    text += '\n';
  }
  return { text, doc };
}
async function pdfImage(doc) {
  const pg = await doc.getPage(1); const vp = pg.getViewport({ scale: 2 });
  const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
  await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
  return new Promise(r => cv.toBlob(r, 'image/png'));
}
async function ocr(image, onProgress) {
  await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
  const r = await window.Tesseract.recognize(image, 'eng', { logger: m => onProgress && m.status === 'recognizing text' && onProgress(Math.round(m.progress * 100)) });
  return r.data.text;
}

// ---------- optional AI (your own Anthropic key, kept only in this browser) ----------
const AI_KEY = 'mp-ai-settings';
function aiSettings() { try { return JSON.parse(localStorage.getItem(AI_KEY)) || {}; } catch (_) { return {}; } }
function saveAiSettings(s) { try { localStorage.setItem(AI_KEY, JSON.stringify(s)); } catch (_) {} }
function aiEnabled() { const s = aiSettings(); return !!(s.key && s.on !== false); }
const blobToB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(b); });
async function askAI(prompt, images) {
  const s = aiSettings(); if (!s.key) throw new Error('No API key set.');
  const content = [];
  for (const img of images || []) content.push({ type: 'image', source: { type: 'base64', media_type: img.type || 'image/png', data: await blobToB64(img) } });
  content.push({ type: 'text', text: prompt });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': s.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: s.model || 'claude-haiku-5-5', max_tokens: 4000, messages: [{ role: 'user', content }] })
  });
  if (!res.ok) throw new Error(`AI request failed (${res.status}). Check the key in Settings.`);
  const j = await res.json();
  const txt = (j.content || []).map(c => c.text || '').join('');
  const m = txt.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI reply had no data.');
  return JSON.parse(m[0]);
}

const PAY_PROMPT = 'Read this US pay stub and return JSON only with numbers for the CURRENT pay period (not year-to-date): {"gross":0,"k401":0,"premiums":0,"hsa":0,"dcfsa":0,"fed":0,"ca":0,"ss":0,"med":0,"sdi":0,"net":0,"periodsPerYear":26,"payDate":"YYYY-MM-DD","bonus":false}. "premiums" is pre-tax medical, dental and vision combined. periodsPerYear: weekly 52, biweekly 26, semimonthly 24, monthly 12. Set "bonus" true for a bonus or off-cycle check. Use 0 when a line is missing. No names, addresses or account numbers.';
const STMT_PROMPT = 'Below is the text of a bank or credit card statement. List every transaction as JSON: {"transactions":[{"date":"YYYY-MM-DD","desc":"description","amount":number}]}. Money out negative, money in positive. Skip balances, totals and account numbers. JSON only.';

// Read a pay slip file: free first, AI if the free reader missed key fields (or if forced)
async function readPayslip(file, status = () => {}) {
  let text = '', images = null;
  if (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)) {
    status('Reading the PDF…');
    const r = await pdfText(file); text = r.text;
    if (text.replace(/\s/g, '').length < 80) { images = [await pdfImage(r.doc)]; }
  } else images = [file];
  if (images && !text) { status('Reading the photo (free OCR, about 10–20 seconds)…'); text = await ocr(images[0], p => status(`Reading the photo… ${p}%`)); }
  const free = parsePayslip(text);
  const key = ['gross', 'fed', 'ss', 'med'];
  const missing = key.filter(k => !free.found.includes(k));
  if (missing.length && aiEnabled()) {
    status('Free reader missed some lines; asking your AI key…');
    const v = await askAI(PAY_PROMPT + (text ? `\n\nPay stub text:\n${text.slice(0, 30000)}` : ''), images && (!text || text.length < 200) ? images : null);
    return { vals: v, via: 'AI (your key)', text };
  }
  return { vals: free.vals, via: missing.length ? `free reader (missed: ${missing.join(', ')})` : 'free reader', missing, text };
}
async function readStatementPdf(file, status = () => {}) {
  status(`Reading ${file.name}…`);
  const { text } = await pdfText(file);
  const yr = (text.match(/20\d{2}/) || [])[0];
  const tx = parseStatement(text, yr && +yr);
  if (tx.length < 5 && aiEnabled()) {
    status(`Asking your AI key to read ${file.name}…`);
    const out = await askAI(`${STMT_PROMPT}\n\n${text.slice(0, 60000)}`);
    return { tx: (out.transactions || []).filter(t => Number.isFinite(+t.amount)).map(t => ({ date: String(t.date || ''), desc: String(t.desc || ''), amount: +t.amount, cat: '' })), via: 'AI (your key)' };
  }
  return { tx, via: 'free reader' };
}

const api = { parsePayslip, parseStatement, readPayslip, readStatementPdf, aiSettings, saveAiSettings, aiEnabled, askAI };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Readers = api;
})(typeof window !== 'undefined' ? window : this);
