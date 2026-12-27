// SIGNING IN. The tables stay open until Jack locks them in Supabase. Before that
// signing in is offered; after it, nobody gets in without it. The app never sees
// or keeps a password: it goes straight to Supabase and only the session is kept.
let AUTH_EMAIL = '', AUTH_STRANGER = false, LOGINS_READY = false;
const AUTH_NAME = { jack: 'Jack', sarah: 'Sarah' };
const shutOut = e => !!e && (String(e.code) === '42501' || /permission denied|row-level security/i.test(e.message || ''));

// The accounts are jack@bdl.local and sarah@bdl.local, the same ones the other BDL apps use. The name is enough.
const loginEmail = v => { const t = String(v || '').trim().toLowerCase(); return t.includes('@') ? t : t + '@bdl.local'; };
async function whoIsSignedIn() {
  const sb = window.sbClient; if (!sb || !sb.auth) return;
  let session = null; try { session = (await sb.auth.getSession()).data.session; } catch (e) {}
  AUTH_EMAIL = session && session.user ? session.user.email || '' : '';
  AUTH_WHO = ''; AUTH_STRANGER = false;
  try {
    const { data, error } = await sb.from('removals_people').select('who').limit(1);
    LOGINS_READY = !error || shutOut(error);       // refused = the list is there. Not found = logins are not set up yet
    if (!session) return;
    const who = !error && data && data[0] ? data[0].who : '';
    if (AUTH_NAME[who]) { AUTH_WHO = who; try { localStorage.setItem('rmv_auth_who', who); } catch (e) {} }
    else if (!error) AUTH_STRANGER = true;
    else if (!shutOut(error)) { try { AUTH_WHO = AUTH_NAME[localStorage.getItem('rmv_auth_who')] ? localStorage.getItem('rmv_auth_who') : ''; } catch (e) {} }
  } catch (e) {}
}

// Called when Supabase refuses something. A slow connection is not a sign-out.
async function lockedOut() {
  if (document.getElementById('signin')) return;
  const was = AUTH_WHO; await whoIsSignedIn();
  if (AUTH_WHO) { if (!was) updateWhoChip(); return; }
  askSignIn(true);
}
function askSignIn(must) {
  let el = document.getElementById('signin'); if (el) el.remove();
  el = document.createElement('div'); el.id = 'signin'; el.className = 'si'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'si-h');
  el.innerHTML = AUTH_STRANGER
    ? `<div class="si-b"><h2 id="si-h">This account can\u2019t open Removals</h2><p>You are signed in as ${esc(AUTH_EMAIL)}. Ask Jack to add you, or use another account.</p><button class="btn btn-primary" id="si-out">Use another account</button></div>`
    : `<form class="si-b" id="si-f"><h2 id="si-h">Sign in to Removals</h2><p>${must && DB.length ? 'You have been signed out. Anything not saved yet is kept on this computer.' : 'You only need to do this once on each computer.'}</p>
      <label for="si-e">Name</label><input id="si-e" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="jack or sarah" required>
      <label for="si-p">Password</label><input id="si-p" type="password" autocomplete="current-password" required>
      <div class="si-x" id="si-x" role="alert"></div>
      <button class="btn btn-primary" id="si-go" type="submit">Sign in</button>${must ? '' : '<button class="lnkbtn" type="button" id="si-no">Not now</button>'}</form>`;
  document.body.appendChild(el);
  el.addEventListener('keydown', e => e.stopPropagation());
  const $ = i => document.getElementById(i);
  if ($('si-out')) { $('si-out').onclick = async () => { await dropSession(); AUTH_STRANGER = false; askSignIn(true); }; return; }
  if ($('si-no')) $('si-no').onclick = () => el.remove();
  $('si-e').focus();
  $('si-f').onsubmit = async e => {
    e.preventDefault(); const go = $('si-go'), x = $('si-x'); go.disabled = true; go.textContent = 'Signing in\u2026'; x.textContent = '';
    let error = null; try { ({ error } = await window.sbClient.auth.signInWithPassword({ email: loginEmail($('si-e').value), password: $('si-p').value })); } catch (err) { error = err; }
    $('si-p').value = '';
    if (error) {
      go.disabled = false; go.textContent = 'Sign in'; $('si-p').focus();
      x.textContent = /invalid login/i.test(error.message || '') ? 'That name and password don\u2019t match. Try again.' : /confirm/i.test(error.message || '') ? 'This account isn\u2019t confirmed yet. Ask Jack.' : 'Couldn\u2019t sign in. Check your connection and try again.';
      return;
    }
    await whoIsSignedIn();
    if (AUTH_STRANGER) return askSignIn(true);
    el.remove(); paintSignIn();
    if (!DB.length) return location.reload();        // the app never got its first load
    updateWhoChip(); await retryUnsaved(); await pullFromSupabase(); renderPage(CURRENT_PAGE); flashSaved(`Signed in as ${whoLabel()}`);
  };
}
async function dropSession() {        // this computer only
  try { await window.sbClient.auth.signOut({ scope: 'local' }); } catch (e) {}
  AUTH_WHO = ''; AUTH_EMAIL = ''; try { localStorage.removeItem('rmv_auth_who'); } catch (e) {}
}
function signedInMenu() {
  if (UNSAVED_COUNT) return appDialog('Something has not saved yet. Wait until it says Synced, then sign out.', { tone: 'need', title: 'Not yet', ok: 'OK' });
  appDialog(`${AUTH_EMAIL}`, { tone: 'ask', title: `Signed in as ${AUTH_NAME[AUTH_WHO]}`, ok: 'Sign out', cancel: 'Stay signed in',
    onClose: async yes => { if (yes) { await dropSession(); location.reload(); } } });
}
// Offered, not forced, until the tables are locked.
function paintSignIn() {
  const old = document.getElementById('signin-bar'); if (old) old.remove();
  if (!LOGINS_READY || AUTH_WHO) return;
  const c = document.querySelector('.content'); if (!c) return;
  c.insertAdjacentHTML('afterbegin', `<div class="si-bar" id="signin-bar"><span><b>Logins are ready.</b> ${AUTH_STRANGER ? 'This account isn\u2019t on the list.' : 'Sign in once on this computer.'}</span><button class="btn btn-sm btn-primary" onclick="askSignIn()">Sign in</button></div>`);
}
