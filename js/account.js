// Sign-in, household sharing, AI key settings and backups. Starts the app.
(function () {
'use strict';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function showAuth(msg) {
  $('#auth').hidden = false;
  $('#authMsg').textContent = msg || '';
  setTimeout(() => $('#authEmail').focus(), 50);
}
function hideAuth() { $('#auth').hidden = true; }

async function start() {
  let mode;
  try { mode = await Store.init(); }
  catch (e) { $('#saveState').textContent = 'Offline: saving on this device'; mode = 'local'; }
  if (mode === 'signed-out') { showAuth(); return; }
  await afterLogin();
}
async function afterLogin() {
  hideAuth();
  let data = null;
  try { data = await Store.load(); } catch (e) { $('#saveState').textContent = 'Could not load: ' + e.message; }
  // First cloud sign-in: bring over anything already saved on this device
  if (!data && Store.mode === 'cloud') data = Store.localCopy();
  App.boot(data);
  if (Store.mode === 'cloud') { try { await Store.save(App.data()); } catch (_) {} }
}

async function authAction(kind) {
  const email = $('#authEmail').value.trim(), pw = $('#authPw').value;
  const msg = $('#authMsg');
  if (!email) { msg.textContent = 'Enter your email.'; return; }
  try {
    if (kind === 'reset') { await Store.resetPassword(email); msg.textContent = 'Check your email for a reset link.'; return; }
    if (pw.length < 8) { msg.textContent = 'Use a password of at least 8 characters.'; return; }
    msg.textContent = kind === 'in' ? 'Signing in…' : 'Creating your account…';
    if (kind === 'in') await Store.signIn(email, pw);
    else { const r = await Store.signUp(email, pw); if (r === 'confirm-email') { msg.textContent = 'Check your email to confirm, then sign in here.'; return; } }
    await afterLogin();
  } catch (e) { msg.textContent = e.message || 'Something went wrong.'; }
}

window.renderSettings = async function () {
  const box = $('#settingsBody'); if (!box) return;
  const ai = Readers.aiSettings();
  const cloud = Store.mode === 'cloud';
  box.innerHTML = `
    <div class="card"><h2>Account</h2>
      ${cloud ? `<p>Signed in as <b>${esc(Store.email)}</b>. Your plan syncs to everyone in your household.</p><button class="btn" type="button" id="signOut">Sign out</button>`
        : Store.cloudConfigured ? `<p>Using this device only. Sign in to sync with your household.</p><button class="btn pri" type="button" id="signIn">Sign in</button>`
        : `<p>Saving on this device only. Add your Supabase keys to <code>js/config.js</code> to turn on sign-in and sync.</p>`}
    </div>
    ${cloud ? `<div class="card"><h2>Household</h2><div id="members" class="note">Loading…</div>
      <form id="inviteForm" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-top:10px">
        <label class="f" style="flex:1 1 220px">Invite by email<input id="inviteEmail" type="email" autocomplete="off" placeholder="name@example.com"></label>
        <button class="btn pri" type="submit">Invite</button></form>
      <p class="note">They create an account with that email and join your household automatically. Then both of you see and edit the same plan.</p></div>` : ''}
    <div class="card"><h2>Reading pay slips and statements</h2>
      <p>By default everything is read in your browser for free: PDFs by text, photos by on-device OCR. Nothing is uploaded.</p>
      <p class="note">Optional: add your own Anthropic API key to read layouts the free reader misses. Costs roughly a cent per document, billed to your key. The key stays in this browser only and is never synced. Files you send that way go to Anthropic.</p>
      <div class="grid2">
        <label class="f">Anthropic API key<input id="aiKey" type="password" autocomplete="off" value="${esc(ai.key || '')}" placeholder="sk-ant-…"></label>
        <label class="f">Model<input id="aiModel" value="${esc(ai.model || 'claude-haiku-5-5')}"></label>
        <label class="c"><input type="checkbox" id="aiOn"${ai.on !== false ? ' checked' : ''}>Use it when the free reader misses lines</label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" type="button" id="aiSave">Save</button><button class="btn" type="button" id="aiTest">Test key</button><button class="btn" type="button" id="aiClear">Remove key</button></div>
      <p class="status" id="aiMsg" role="status"></p>
    </div>
    <div class="card"><h2>Backup</h2>
      <p class="note">Download everything (all scenarios and imported totals) as a file, or restore from one.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" type="button" id="bkDown">Download backup</button>
      <label class="btn" style="display:inline-flex;align-items:center">Restore from file<input type="file" id="bkUp" accept=".json,application/json" hidden></label></div>
      <p class="status" id="bkMsg" role="status"></p>
    </div>
    <p class="note">Version ${esc((window.APP_CONFIG || {}).version || '')}</p>`;
  if (cloud) {
    try {
      const { members, invites } = await Store.members();
      $('#members').innerHTML = members.map(m => `<div>${esc(m.email || 'member')}${m.role === 'owner' ? ' (created it)' : ''}</div>`).join('') +
        invites.map(i => `<div>${esc(i.email)} <span class="note">invited, not joined yet</span></div>`).join('');
    } catch (e) { $('#members').textContent = 'Could not load members.'; }
  }
};

document.addEventListener('click', async e => {
  const id = e.target.id;
  if (id === 'authIn') authAction('in');
  if (id === 'authUp') authAction('up');
  if (id === 'authReset') authAction('reset');
  if (id === 'authLocal') { hideAuth(); App.boot(Store.localCopy()); }
  if (id === 'signIn') showAuth();
  if (id === 'signOut') { await Store.signOut(); location.reload(); }
  if (id === 'aiSave' || id === 'aiClear') {
    const s = id === 'aiClear' ? {} : { key: $('#aiKey').value.trim(), model: $('#aiModel').value.trim() || 'claude-haiku-5-5', on: $('#aiOn').checked };
    Readers.saveAiSettings(s); $('#aiMsg').textContent = id === 'aiClear' ? 'Key removed from this browser.' : 'Saved in this browser.';
    if (id === 'aiClear') renderSettings();
  }
  if (id === 'aiTest') {
    Readers.saveAiSettings({ key: $('#aiKey').value.trim(), model: $('#aiModel').value.trim() || 'claude-haiku-5-5', on: $('#aiOn').checked });
    $('#aiMsg').textContent = 'Testing…';
    try { await Readers.askAI('Reply with JSON only: {"ok":true}'); $('#aiMsg').textContent = 'Key works.'; }
    catch (err) { $('#aiMsg').textContent = err.message; }
  }
  if (id === 'bkDown') {
    const blob = new Blob([JSON.stringify(App.data(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    const d = new Date(); a.download = `money-planner-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'bkUp' || !e.target.files.length) return;
  try { const o = JSON.parse(await e.target.files[0].text()); $('#bkMsg').textContent = App.replace(o) ? 'Restored.' : 'That file is not a planner backup.'; }
  catch (_) { $('#bkMsg').textContent = 'Could not read that file.'; }
});
document.addEventListener('submit', async e => {
  if (e.target.id === 'authForm') { e.preventDefault(); authAction('in'); }
  if (e.target.id === 'inviteForm') {
    e.preventDefault();
    const em = $('#inviteEmail').value.trim(); if (!/.+@.+\..+/.test(em)) return;
    try { await Store.invite(em); renderSettings(); } catch (err) { $('#members').textContent = err.message; }
  }
});

start();
})();
