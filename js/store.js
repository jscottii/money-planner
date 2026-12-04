// Saving: Supabase (household sync) when configured and signed in, otherwise this browser.
(function () {
'use strict';
const LS = 'money-planner-v1';
const cfg = window.APP_CONFIG || {};
const cloudConfigured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
let sb = null, user = null, hid = null, channel = null, lastWrite = 0;

const Store = {
  cloudConfigured,
  get mode() { return user && hid ? 'cloud' : 'local'; },
  get email() { return user && user.email; },
  async init() {
    if (!cloudConfigured) return 'local';
    if (!window.supabase) throw new Error('Supabase library did not load.');
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true } });
    const { data } = await sb.auth.getSession();
    if (data.session) { user = data.session.user; await Store.joinHousehold(); return 'cloud'; }
    return 'signed-out';
  },
  async signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    user = data.user; await Store.joinHousehold();
  },
  async signUp(email, password) {
    const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) throw error;
    if (!data.session) return 'confirm-email';
    user = data.user; await Store.joinHousehold(); return 'ok';
  },
  async resetPassword(email) {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    if (error) throw error;
  },
  async signOut() { if (channel) sb.removeChannel(channel); await sb.auth.signOut(); user = null; hid = null; },
  async joinHousehold() {
    const a = await sb.rpc('accept_invites'); if (a.error) throw a.error;
    hid = a.data;
    if (!hid) { const c = await sb.rpc('create_household', { p_name: 'Our household' }); if (c.error) throw c.error; hid = c.data; }
  },
  async load() {
    if (Store.mode === 'cloud') {
      const { data, error } = await sb.from('plans').select('data,updated_at').eq('household_id', hid).maybeSingle();
      if (error) throw error;
      return data ? data.data : null;
    }
    try { const s = localStorage.getItem(LS); return s ? JSON.parse(s) : null; } catch (_) { return null; }
  },
  async save(obj) {
    if (Store.mode === 'cloud') {
      lastWrite = Date.now();
      const { error } = await sb.from('plans').upsert({ household_id: hid, data: obj, updated_at: new Date().toISOString(), updated_by: user.id });
      if (error) throw error;
      return 'Synced';
    }
    localStorage.setItem(LS, JSON.stringify(obj));
    return 'Saved on this device';
  },
  watch(onChange) {
    if (Store.mode !== 'cloud') return;
    channel = sb.channel('plan-' + hid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'plans', filter: `household_id=eq.${hid}` }, p => {
        if (p.new && p.new.updated_by !== user.id && Date.now() - lastWrite > 1500) onChange(p.new.data);
      }).subscribe();
  },
  async members() {
    if (Store.mode !== 'cloud') return { members: [], invites: [] };
    const m = await sb.from('household_members').select('email,role').eq('household_id', hid);
    const i = await sb.from('household_invites').select('email').eq('household_id', hid);
    return { members: m.data || [], invites: i.data || [] };
  },
  async invite(email) {
    const { error } = await sb.from('household_invites').insert({ household_id: hid, email: email.trim().toLowerCase() });
    if (error && !/duplicate/i.test(error.message)) throw error;
  },
  localCopy() { try { const s = localStorage.getItem(LS); return s ? JSON.parse(s) : null; } catch (_) { return null; } }
};
window.Store = Store;
})();
