// Shared helpers for every page.
const CFG = window.ISLAND_CONFIG || {};
const CONFIGURED = CFG.SUPABASE_URL && !CFG.SUPABASE_URL.includes('YOUR-PROJECT');
const sb = CONFIGURED ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY) : null;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const siteUrl = p => new URL(p, location.href).href;
function nameOf(user) {
  const m = (user && user.user_metadata) || {};
  return m.name || m.full_name || m.user_name || (user && user.email ? user.email.split('@')[0] : 'Guest');
}
function toast(msg, bad) {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.className = bad ? 'show bad' : 'show';
  clearTimeout(toast.h); toast.h = setTimeout(() => t.className = '', 3500);
}
function errMsg(e) { return (e && (e.message || e.error_description)) || String(e); }
