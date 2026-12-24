// ── Usage tracking — Jack's two-week workflow audit ─────────────────────────
// Product analytics, not surveillance: WHAT gets used, in what order, and what
// gets opened and abandoned — so automation is built from measurements instead
// of guesses. Rows buffer in localStorage immediately and sync to Supabase when
// the removals_usage_log table exists; until then nothing errors, nothing is
// lost (up to the local cap), and the app behaves identically.
const USAGE_KEY = 'rmv_usage_v1';
const USAGE_DEV = (() => { try {
  let d = localStorage.getItem('rmv_device');
  if (!d) { d = 'dev-' + Math.random().toString(36).slice(2,10); localStorage.setItem('rmv_device', d); }
  return d; } catch(e){ return 'dev-unknown'; } })();
let USAGE_PEND = [];
function track(ev, meta) {
  try {
    // Who, on every entry. It sits inside meta because the table has no 'who' column.
    let who = '', login = ''; try { who = whoAmI(); login = loginWho(); } catch(e) {}
    const row = { ts: new Date().toISOString(), dev: USAGE_DEV, ev: String(ev), meta: Object.assign({}, meta || {}, { who, login }) };
    USAGE_PEND.push(row);
    const buf = JSON.parse(localStorage.getItem(USAGE_KEY) || '[]');
    buf.push(row); while (buf.length > 5000) buf.shift();
    localStorage.setItem(USAGE_KEY, JSON.stringify(buf));
  } catch(e) { /* tracking must never break the app */ }
}
async function flushUsage() {
  if (!USAGE_PEND.length || !window.sbClient) return;
  const batch = USAGE_PEND.splice(0, USAGE_PEND.length);
  try {
    const { error } = await window.sbClient.from('removals_usage_log').insert(batch);
    if (error) USAGE_PEND.unshift(...batch);   // table not there yet — keep for later
  } catch(e) { USAGE_PEND.unshift(...batch); }
}
setInterval(flushUsage, 45000);
// Wrap the actions worth counting. Wrapping beats editing twelve functions, and
// a wrapper that fails leaves the original untouched.

// The timer alone loses the last clicks before a tab closes. Send them on the way out.
function flushUsageOnExit() {
  if (!USAGE_PEND.length) return;
  const batch = USAGE_PEND.splice(0, USAGE_PEND.length);
  try {
    fetch(SUPABASE_URL + '/rest/v1/removals_usage_log', { method: 'POST', keepalive: true,
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(batch) }).catch(() => {});
  } catch(e) {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushUsageOnExit(); });
window.addEventListener('pagehide', flushUsageOnExit);

// v11.4: every button, and how long each box takes to fill in.
// WHAT IS TYPED IS NEVER RECORDED: only which box, how long it took and how many characters.
document.addEventListener('click', e => { try {
  const b = e.target.closest('[onclick]'); if (!b) return;
  const m = b.getAttribute('onclick').replace(/event\.\w+\(\);?/g, '').match(/([A-Za-z_]\w*)\s*\(/);
  if (m && m[1] !== 'navTo') track('tap', { fn: m[1], p: CURRENT_PAGE });
} catch(x) {} }, true);
let TYPING = null;
function boxName(el) {
  return el.id || ((el.getAttribute('onchange') || '').match(/'(\w+)',\s*this\.value/) || [])[1] || 'unnamed box';
}
document.addEventListener('focusin', e => { const t = e.target;
  TYPING = t && t.matches && t.matches('input:not([type=password]):not([type=checkbox]):not([type=radio]),textarea') ? { t, at: Date.now(), was: t.value } : null; });
document.addEventListener('focusout', e => { try {
  if (TYPING && TYPING.t === e.target && e.target.value !== TYPING.was)
    track('typed', { box: boxName(e.target), secs: Math.round((Date.now() - TYPING.at) / 1000), chars: e.target.value.length, p: CURRENT_PAGE });
  TYPING = null;
} catch(x) {} });
// A search that finds nothing is a gap in the app. Its words are not kept, only what kind of thing it was.
let SEARCH_T = null;
document.addEventListener('input', e => { const t = e.target;
  const list = t && { 'search-active': '#tbl-body tr', 'search-reimb': '#reimb-cards > div' }[t.id]; if (!list) return;
  clearTimeout(SEARCH_T); SEARCH_T = setTimeout(() => { try {
    const q = t.value.trim(); if (q.length < 3) return;
    const found = [...document.querySelectorAll(list)].filter(r => r.style.display !== 'none').length;
    track('search', { box: t.id, found, kind: /\s/.test(q) ? 'words' : /\d/.test(q) ? 'a code or number' : 'one word' });
  } catch(x) {} }, 1200);
});
// Pop-ups opened and then left without finishing, and how long a check-in or an add takes.
const POP = {};
function popOpen(k) { POP[k] = { at: Date.now(), done: 0 }; }
function popDone(k, ev, meta) { const p = POP[k]; if (!p) return; delete POP[k];
  track(ev, Object.assign({ secs: Math.round((Date.now() - p.at) / 1000) }, meta || {})); }

