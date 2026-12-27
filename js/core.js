// DATA --
// ── Version & changelog ───────────────────────────────────────────────
// Bumps 0.1 per shipped build (2.2 → 2.3 → 2.4 …).
const APP_VERSION = '12.0';

let DB = [];
// Fields that live only in-memory (or aren't columns in the Supabase table) —
// never sent through the generic save/update paths so writes can't fail on them.
// `already_reimbursed` IS a real column now (added to Supabase), so it must save
// normally. unit_note/orig_qty are display-only and would break the insert.
const LOCAL_ONLY_FIELDS = new Set(['_localWriteAt', '_unsaved', '_pendingUpdate', '_pendSeq', '_neverSaved', '_savedAt', '_base']);
// The real column list, learned from the first row Supabase returns. Until it is
// known we fall back to FALLBACK_LOCAL_ONLY so a missing column can't break a write.
// Add the column in Supabase and it starts saving on the next load -- no code change.
let SCHEMA_COLS = null;
const FALLBACK_LOCAL_ONLY = new Set(['unit_note','orig_qty']);
function isSavableField(key) {
  if (LOCAL_ONLY_FIELDS.has(key)) return false;
  if (SCHEMA_COLS) return SCHEMA_COLS.has(key);
  return !FALLBACK_LOCAL_ONLY.has(key);
}
let CURRENT_PAGE = 'active';
let ACTIVE_FILTER = 'all';
let ACTIVE_SORT_DESC = false; // false = oldest first (default)
let REIMB_FILTER = 'all';

// SYNC STATE --
let SYNC_STATE = 'connecting'; // connecting | ok | pending | error
let SYNC_LAST_OK = null;
let SYNC_POLL_INTERVAL = null;
let SYNC_AGO_TIMER = null;   // one chain only — this used to spawn a new one per sync
let SYNC_PENDING_COUNT = 0;

function setSyncState(state, detail) {
  SYNC_STATE = state;
  const dot = document.getElementById('sync-dot');
  const label = document.getElementById('sync-label');
  const timeEl = document.getElementById('sync-time');
  const spin = document.getElementById('sync-spin');
  if (!dot) return;
  
  spin.classList.remove('sync-spinning');
  spin.style.display = 'none';
  
  if (state === 'ok' && UNSAVED_COUNT > 0) {
    // Everything else synced, but something here has never reached the cloud.
    dot.style.background = 'var(--c-amber)';
    dot.style.boxShadow = '0 0 6px color-mix(in srgb,var(--c-amber) 55%,transparent)';
    label.style.color = 'var(--c-amber)';
    label.textContent = `${UNSAVED_COUNT} not saved`;
    timeEl.textContent = 'only in this browser \u00b7 click to retry now';
  } else if (state === 'ok') {
    SYNC_LAST_OK = new Date();
    dot.style.background = 'var(--c-green)';
    dot.style.boxShadow = '0 0 6px #3dd68c88';
    label.style.color = 'var(--c-green)';
    label.textContent = 'Synced';
    timeEl.textContent = 'Just now · click to refresh';
    // Start fading the "just now" to a time
    if (SYNC_AGO_TIMER) clearTimeout(SYNC_AGO_TIMER);
    SYNC_AGO_TIMER = setTimeout(() => updateSyncTimeAgo(), 30000);
  } else if (state === 'pending') {
    dot.style.background = 'var(--c-amber)';
    dot.style.boxShadow = '0 0 6px #f5a62388';
    label.style.color = 'var(--c-amber)';
    label.textContent = detail || 'Saving...';
    timeEl.textContent = 'Write in progress';
    spin.style.display = 'block';
    spin.classList.add('sync-spinning');
  } else if (state === 'error') {
    dot.style.background = 'var(--red)';
    dot.style.boxShadow = '0 0 6px color-mix(in srgb, var(--red) 53%, transparent)';
    label.style.color = 'var(--red)';
    label.textContent = UNSAVED_COUNT ? `${UNSAVED_COUNT} not saved yet` : 'Sync error';
    timeEl.textContent = (detail || 'Failed') + ' · click to retry';
  } else if (state === 'connecting') {
    dot.style.background = 'var(--text3)';
    dot.style.boxShadow = 'none';
    label.style.color = 'var(--text2)';
    label.textContent = 'Connecting...';
    timeEl.textContent = '';
    spin.style.display = 'block';
    spin.classList.add('sync-spinning');
  } else if (state === 'offline') {
    dot.style.background = 'var(--red)';
    dot.style.boxShadow = 'none';
    label.style.color = 'var(--text3)';
    label.textContent = 'Offline \u2014 not saving';
    timeEl.textContent = 'nothing is being saved \u00b7 do not close this tab';
  }
}

function updateSyncTimeAgo() {
  if (!SYNC_LAST_OK || SYNC_STATE !== 'ok') return;
  const mins = Math.floor((new Date() - SYNC_LAST_OK) / 60000);
  const timeEl = document.getElementById('sync-time');
  if (!timeEl) return;
  if (mins < 1) timeEl.textContent = 'Just now · click to refresh';
  else if (mins === 1) timeEl.textContent = '1 min ago · click to refresh';
  else timeEl.textContent = `${mins} mins ago · click to refresh`;
  setTimeout(() => updateSyncTimeAgo(), 60000);
}

// Re-sends everything that never reached the cloud. Runs by itself before every
// 30-second check, and when the sync bar is clicked.
let RETRYING = false;
async function retryUnsaved() {
  if (RETRYING || !SUPABASE_READY || !window.sbClient) return { fixed: 0, stuck: 0 };
  RETRYING = true;
  let fixed = 0;
  try {
    for (const rec of DB.filter(x => x && x._unsaved)) {
      const ok = rec._neverSaved ? await saveToSupabase(rec, { quiet: true })
                                 : await updateInSupabase(rec.id, {}, { quiet: true });
      if (ok) fixed++;
    }
  } finally { RETRYING = false; }
  countUnsaved();
  if (fixed) flashSaved(`${fixed} saved that had not reached the cloud`);
  return { fixed, stuck: UNSAVED_COUNT };
}
function countUnsaved() {
  UNSAVED_COUNT = DB.filter(x => x && x._unsaved).length;
  if (typeof keepWaiting === 'function') keepWaiting();
  return UNSAVED_COUNT;
}

async function manualSync() {
  if (!SUPABASE_READY || !window.sbClient) return;
  setSyncState('pending', 'Syncing...');
  const { stuck } = await retryUnsaved();
  if (stuck) showError(`${stuck} still could not be saved \u2014 kept on this screen and tried again every 30 seconds. Do not close this tab.`);
  await pullFromSupabase();
  updateBadges();
}

function safeList(v) {
  if (Array.isArray(v)) return v;
  if (typeof v !== 'string') return [];
  try { const j = JSON.parse(v || '[]'); return Array.isArray(j) ? j : []; } catch (e) { return []; }
}
async function pullFromSupabase() {
  if (!window.sbClient) return;
  const askedAt = Date.now();
  try {
    const { data, error } = await window.sbClient
      .from('removals')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      setSyncState('error', error.message.slice(0, 30));
      if (shutOut(error)) lockedOut();
      return;
    }
    // A list that was full a moment ago and is now empty means no access, not no removals.
    if (data && !data.length && DB.some(r => !r._neverSaved)) { setSyncState('error', 'nothing came back'); await whoIsSignedIn(); if (AUTH_STRANGER) askSignIn(true); return; }
    // First row tells us exactly which columns exist.
    if (data && data.length && !SCHEMA_COLS) SCHEMA_COLS = new Set(Object.keys(data[0]));

    // One row with a bad list in it used to stop the whole refresh.
    const fresh = (data || []).map(r => ({
      ...r,
      cases: safeList(r.cases),
      msc_attempts: safeList(r.msc_attempts),
      status_log: safeList(r.status_log)
    }));
    fresh.forEach(r => { r._base = baseOf(r); });

    // Protect any records written locally in the last 15 seconds —
    // Supabase may return stale data for these (write hasn't propagated yet)
    const now = Date.now();
    const SAFE_WINDOW_MS = 15000;
    const merged = fresh.map(freshRecord => {
      const localRecord = DB.find(x => x.id === freshRecord.id);
      if (!localRecord) return freshRecord;
      // Work that has not reached the cloud is laid over the server's copy, for as
      // long as it takes. It used to be protected for 15 seconds and then replaced
      // with the old data. Everything else on the row still updates normally, so
      // the bot's photos and the other person's changes keep arriving.
      if (localRecord._pendingUpdate) {
        return { ...freshRecord, ...localRecord._pendingUpdate,
          _pendingUpdate: localRecord._pendingUpdate, _pendSeq: localRecord._pendSeq, _base: localRecord._base || freshRecord._base,
          _unsaved: localRecord._unsaved, _localWriteAt: localRecord._localWriteAt };
      }
      // Saved while this refresh was already on its way: the answer is older than the save.
      if ((localRecord._savedAt || 0) >= askedAt) return localRecord;
      // If local record was written recently, keep local version
      const localWriteTime = localRecord._localWriteAt || 0;
      if ((now - localWriteTime) < SAFE_WINDOW_MS) {
        return localRecord; // protect from stale overwrite
      }
      return freshRecord;
    });
    // Records the server has never seen. Either the write is still in flight, or
    // it failed — and a failed one must stay on screen rather than evaporate.
    const serverIds = new Set(fresh.map(f => f.id));
    const orphans = DB.filter(x => x && !serverIds.has(x.id) &&
      (x._unsaved || (x._savedAt || 0) >= askedAt || (now - (x._localWriteAt || 0)) < SAFE_WINDOW_MS));
    DB = merged.concat(orphans);
    // An insert whose answer got lost can still have landed.
    DB.forEach(x => { if (x._neverSaved && serverIds.has(x.id)) delete x._neverSaved; });
    countUnsaved();
    if (typeof finishPendingCheckin === 'function') finishPendingCheckin(serverIds);

    // The SKU already carries the cost of one unit. Reading it only where a
    // display happened to call cogVal() left the figure showing in one place and
    // blank in the next — the card said "COG at risk £149.99" while the Cost of
    // goods box next to it sat empty. Filling it in once here means every page,
    // input, total and export agrees, because they are all reading the same field.
    fillCogFromSku();
    // Evidence lands all day (the bot posts hourly) — a claim whose photos have
    // arrived and whose MSC is already answered moves itself on, instead of
    // waiting for Sarah to notice. Only ran at boot before, so during the day
    // these sat still until someone reloaded.
    if (repairMscFirstClaims() && CURRENT_PAGE === 'overview') renderPage('overview');

    // "Synced" only when it is true.
    if (UNSAVED_COUNT) setSyncState('error', 'trying again by itself');
    else setSyncState('ok');
    // Only re-render if no modal is currently open
    const anyModalOpen = document.querySelector('.overlay:not(.h)');
    if (!anyModalOpen) renderPage(CURRENT_PAGE);
  } catch(e) {
    setSyncState('error', e.message.slice(0, 30));
  }
}

// How many records exist here but not in Supabase. Read by the sync chip so a
// failed save is visible for as long as it is unsaved, not for one toast.
let UNSAVED_COUNT = 0;

let LAST_USER_INPUT = 0;
document.addEventListener('input', () => { LAST_USER_INPUT = Date.now(); });
document.addEventListener('keydown', () => { LAST_USER_INPUT = Date.now(); });

function startSyncPolling() {
  if (SYNC_POLL_INTERVAL) clearInterval(SYNC_POLL_INTERVAL);
  SYNC_POLL_INTERVAL = setInterval(async () => {
    if (SYNC_STATE === 'pending') return;
    // Don't poll if user typed anything in the last 10 seconds
    if (Date.now() - LAST_USER_INPUT < 10000) return;
    // Don't poll while a DATA field is focused — a re-render would eat the value
    // being typed. But the two SEARCH boxes are where the cursor naturally
    // rests, and blocking on those froze the app completely: Jack sat watching
    // a claim the bot had already updated and only a hard refresh showed it,
    // because his cursor was in the search box the whole time. Search value and
    // focus are put back after the render, so nothing is lost.
    const active = document.activeElement;
    const isSearch = active && (active.id === 'search-reimb' || active.id === 'search-active');
    if (!isSearch && active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) return;
    const refocus = isSearch ? active.id : null;
    if (countUnsaved()) await retryUnsaved();
    if (typeof flushCaseLog === 'function') await flushCaseLog();
    await pullFromSupabase();
    // These two used to run ONCE, in the boot sequence. So the queue froze at
    // whatever it said when the page was opened — the bot could park a message
    // every hour all day and Sarah would never see it without a reload — and
    // BOT_STATUS.last_seen froze too, while botState() kept recomputing its age
    // against the clock. On a tab left open the strip went amber at 3h15 and
    // then "offline for 9 hours" on a bot that was running perfectly. Exactly
    // the cry-wolf failure the thresholds were written to avoid.
    await pollBotStatus();
    await pollUnmatched();
    if (CURRENT_PAGE === 'reimb') renderReimb();
    if (refocus) {
      const el = document.getElementById(refocus);
      if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    }
  }, 30000);
}

// SUPABASE --
const SUPABASE_URL = 'https://ffbdazepqrsyurhouxif.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZmYmRhemVwcXJzeXVyaG91eGlmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ4OTM5MjIsImV4cCI6MjA5MDQ2OTkyMn0.BAuodLUDGzO9A7IfoRRn0HZ1MgWOXNPeYKPDBNaNWeg';
let SUPABASE_READY = false;

async function initSupabase() {
  try {
    // Wait for supabase library to load
    let attempts = 0;
    while (!window.supabase || !window.supabase.createClient) {
      await new Promise(r => setTimeout(r, 100));
      attempts++;
      if (attempts > 50) throw new Error('Supabase library failed to load');
    }
    
    // Create the client using the correct export
    const { createClient } = window.supabase;
    window.sbClient = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'bdl-removals-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    console.log('✓ Supabase initialized', window.sbClient);
    SUPABASE_READY = true;
    return true;
  } catch (e) {
    console.error('Failed to init Supabase:', e);
    console.error('window.supabase:', window.supabase);
    showError('Supabase init failed: ' + e.message);
    return false;
  }
}

// SUPABASE HELPERS --
// Both of these answer true or false now. Nothing on screen should say "saved",
// and no evidence code should be shown, until the answer is true.
function cleanForSave(obj) {
  const out = {};
  for (const [key, val] of Object.entries(obj)) {
    if (!isSavableField(key)) continue; // in-memory / not-a-column fields, never sent to Supabase
    if (key === 'cases') out[key] = Array.isArray(val) ? val : safeList(val);
    else if (key === 'msc_attempts') out[key] = Array.isArray(val) ? JSON.stringify(val) : (val || '[]');
    else out[key] = Array.isArray(val) ? JSON.stringify(val) : val;
  }
  return out;
}
// Is this row in the cloud? true / false / null when we could not ask.
async function rowOnServer(id, cols) {
  try {
    const { data, error } = await window.sbClient.from('removals').select(cols || 'id').eq('id', id);
    if (error) return null;
    return data && data.length ? data[0] : false;
  } catch (e) { return null; }
}
// The insert on its own: no screen, no flags. A second go at a row that did land
// the first time counts as saved, never as a duplicate.
async function insertRemoval(removal) {
  let error;
  try { ({ error } = await window.sbClient.from('removals').insert([cleanForSave(removal)])); }
  catch (e) { error = e; }
  if (!error) return { ok: true };
  const why = String((error.message || '') + ' ' + (error.details || ''));
  if (/rmv_code/i.test(why) && /duplicate|unique|23505/i.test(why + (error.code || '')))
    return { ok: false, codeTaken: true, error };
  if (await rowOnServer(removal.id)) return { ok: true, already: true };
  return { ok: false, error };
}

async function saveToSupabase(removal, opts) {
  if (!window.sbClient) return false;
  const quiet = opts && opts.quiet;
  setSyncState('pending', 'Saving new...');
  // Stamp so poll doesn't overwrite before confirmed
  const local = DB.find(x => x.id === removal.id);
  if (local) local._localWriteAt = Date.now();
  const sent = JSON.stringify(cleanForSave(removal));

  const res = await insertRemoval(removal);
  const rec = DB.find(x => x.id === removal.id);
  if (res.ok) {
    if (rec) {
      const now = cleanForSave(rec);
      const changed = JSON.stringify(now) !== sent;
      delete rec._localWriteAt; delete rec._unsaved; delete rec._neverSaved;
      delete rec._pendingUpdate; delete rec._pendSeq; rec._savedAt = Date.now();
      // Edited while it was still waiting to be saved: send the newer version too.
      if (changed || res.already) { delete now.id; delete now.created_at; return updateInSupabase(rec.id, now, opts); }
    }
    countUnsaved();
    setSyncState(UNSAVED_COUNT ? 'error' : 'ok', 'trying again by itself');
    return true;
  }
  console.error('Save error:', res.error);
  if (rec) { rec._unsaved = true; rec._neverSaved = true; }   // keeps it alive and re-sent
  countUnsaved();
  setSyncState('error', 'trying again by itself');
  if (!quiet) showError('Not saved yet: ' + (res.error.message || 'no connection') + ' \u2014 kept here and tried again every 30 seconds. Do not close this tab.');
  updateBadges();
  return false;
}

let SAVE_SEQ = 0;
async function updateInSupabase(id, updates, opts) {
  if (!window.sbClient) return false;
  const quiet = opts && opts.quiet;
  const before = DB.find(x => x.id === id);
  // A row the cloud has never seen cannot be updated: Supabase answers "fine" and
  // changes nothing. Send the whole row instead.
  if (before && before._neverSaved) return saveToSupabase(before, opts);
  setSyncState('pending', 'Saving...');

  // Written down BEFORE it is sent, so a slow or failed save cannot be painted
  // over by the 30-second refresh. Anything still waiting from an earlier failure
  // goes with it.
  const seq = ++SAVE_SEQ;
  let send = updates;
  if (before) {
    before._localWriteAt = Date.now();
    before._pendingUpdate = Object.assign({}, before._pendingUpdate || {}, updates);
    before._pendSeq = Object.assign({}, before._pendSeq || {});
    Object.keys(updates).forEach(k => { before._pendSeq[k] = seq; });
    send = before._pendingUpdate;
  }
  const sentSeq = before ? Object.assign({}, before._pendSeq) : {};
  if (!Object.keys(send).length) { if (before) delete before._unsaved; countUnsaved(); return true; }

  keepWaiting();                 // on this computer too, in case the tab closes before it lands
  let error = null;
  try {
    const joined = await joinLists(id, send);
    if (joined.error) error = joined.error;
    else {
      send = joined.send;
      ({ error } = await window.sbClient.from('removals').update(cleanForSave(send)).eq('id', id));
    }
  } catch (e) { error = e; }

  const rec = DB.find(x => x.id === id);
  if (error) {
    console.error('Update error:', error);
    if (shutOut(error)) lockedOut();
    if (rec) rec._unsaved = true;
    countUnsaved();
    setSyncState('error', 'trying again by itself');
    if (!quiet) showError('Not saved yet: ' + (error.message || 'no connection') + ' \u2014 kept here and tried again every 30 seconds. Do not close this tab.');
    updateBadges();
    return false;
  }
  if (rec) {
    rec._savedAt = Date.now(); noteSaved(rec, send);
    // Only clear what this save actually carried: a newer edit made while it was
    // in flight is still waiting for its own.
    const pend = rec._pendingUpdate || {}, ps = rec._pendSeq || {};
    Object.keys(sentSeq).forEach(k => { if (ps[k] === sentSeq[k]) { delete pend[k]; delete ps[k]; } });
    if (!Object.keys(pend).length) {
      delete rec._pendingUpdate; delete rec._pendSeq; delete rec._unsaved; delete rec._localWriteAt;
    }
  }
  countUnsaved();
  setSyncState(UNSAVED_COUNT ? 'error' : 'ok', 'trying again by itself');
  return true;
}
// Drop a change that was rolled back on screen, so it is not sent later.
function forgetPending(rec) {
  if (!rec) return;
  delete rec._pendingUpdate; delete rec._pendSeq; delete rec._unsaved; delete rec._localWriteAt;
  countUnsaved();
}
window.addEventListener('beforeunload', e => {
  if (!countUnsaved()) return;
  e.preventDefault(); e.returnValue = '';
});

async function deleteFromSupabase(id) {
  if (!window.sbClient) return;
  try {
    const { error } = await window.sbClient.from('removals').delete().eq('id', id);
    if (error) {
      console.error('Delete error:', error);
      showError('Failed to delete: ' + error.message);
    } else {
      console.log('✓ Deleted removal:', id);
    }
  } catch (e) {
    console.error('Supabase delete error:', e);
    showError('Delete error: ' + e.message);
  }
}

function showError(msg) {
  const el = document.createElement('div');
  el.className = 'copy-flash';
  el.textContent = '❌ ' + msg;
  el.style.background = 'var(--red-bg)';
  el.style.color = 'var(--red)';
  document.body.appendChild(el);
  setTimeout(()=>el.remove(), 3000);
}

// Success/info toast (bottom-right). Also fixes callers elsewhere that referenced showToast.
function showToast(msg) {
  const el = document.createElement('div');
  el.className = 'copy-flash';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(()=>el.remove(), 2200);
}

const STATUS_LIST = [
  // Pre-arrival
  {v:'transit',       l:'In transit',              cls:'ss-transit'},
  {v:'arrived',       l:'Arrived at BDL',          cls:'ss-arrived'},
  // Workflow: check Discord → MSC pipeline
  {v:'checkdiscord',  l:'Check Discord',           cls:'ss-checkdiscord'},
  {v:'mscsubmit',     l:'MSC submitted',           cls:'ss-mscsubmit'},
  {v:'mscreview',     l:'MSC under review',        cls:'ss-mscreview'},
  {v:'mscneedsdoc',   l:'Needs document',          cls:'ss-mscneedsdoc'},
  // MSC outcomes
  {v:'mscapproved',   l:'MSC approved',            cls:'ss-mscapproved'},
  {v:'mscreduced',    l:'Reduced MSC approved',    cls:'ss-mscreduced'},
  {v:'mscdenied',     l:'MSC denied',              cls:'ss-mscdenied'},
  // Post-MSC
  {v:'caseopen',      l:'Case opened',             cls:'ss-caseopen'},
  {v:'reimbpending',  l:'Reimbursement pending',   cls:'ss-reimbpending'},
  // Sarah, 4 Sep: picked "Waiting on Jack" from this dropdown and the claim
  // vanished off every page — it was a FILTER key with no status behind it.
  // It is a real state of a real claim, so it is a real status now.
  {v:'needsjack',     l:'Waiting on Jack',         cls:'ss-needsjack'},
  {v:'escalated',     l:'Escalated to Jack',       cls:'ss-escalated'},
  {v:'mdsent',        l:'Awaiting MD response',    cls:'ss-mdsent'},
  // Closed / historic
  {v:'reimbursed',    l:'Reimbursed',              cls:'ss-reimbursed'},
  {v:'alreadyreimbursed', l:'Already reimbursed',  cls:'ss-reimbursed'},
  {v:'sentnew',       l:'Sent back as New',        cls:'ss-sentout'},
  {v:'sentused',      l:'Sent back as Used',       cls:'ss-sentout'},
  {v:'na',            l:'N/A — not claimable',     cls:'ss-writeoff'},
  {v:'cancelled',     l:'Cancelled by Amazon',     cls:'ss-writeoff'},
  {v:'sentout',       l:'Sent back out',           cls:'ss-sentout'},
  {v:'writeoff',      l:'Written off',             cls:'ss-writeoff'},
];
const SL = Object.fromEntries(STATUS_LIST.map(s=>[s.v,s.l]));
const SC = Object.fromEntries(STATUS_LIST.map(s=>[s.v,s.cls]));

const ACTIVE_STATUSES = ['transit','arrived'];
const REIMB_STATUSES  = ['checkdiscord','mscsubmit','mscreview','mscapproved','mscreduced','mscdenied','mscneedsdoc','needsjack','escalated','mdsent','caseopen','reimbpending'];
const HIST_STATUSES   = ['reimbursed','alreadyreimbursed','na','sentnew','sentused','sentout','writeoff','cancelled'];

let PDF_IMAGES = []; // {dataUrl, name}
let CASE_LOG = []; // {id, ts, removalId, removalName, removalOid, issues:[{label,note}], message}

// SETTINGS — device-local (localStorage), not synced to Supabase. Wired into
// deadline maths, MSC wait logic and reimbursement-verify timing.
const SETTINGS_DEFAULTS = {
  internalDeadlineDays: 55,   // internal buffer deadline (before Amazon's hard cutoff)
  hardDeadlineDays: 60,       // Amazon's hard 60-day claim cutoff
  mscWaitDays: 30,            // required wait between MSC resubmissions
  reimbVerifyDays: 5,
  compareDays: 7,          // the window "Since last week" compares against
  caseOpenMaxDays: 4,        // Amazon cases go stale fast — chase at 4 days of silence (Jack, 17 Aug 2026)
  caseSnoozeDays: 3,         // how long the "give it a few more days" button defers a chase
  escalatedMaxDays: 14,   // how long something may sit with Jack before it's overdue
  mdResponseMaxDays: 14,  // how long to wait on the MD before chasing         // days to wait for a reimbursement to appear before chasing
  marketplace: 'sellercentral.amazon.co.uk',
};
let SETTINGS = {...SETTINGS_DEFAULTS};
function loadSettings() {
  try {
    const raw = localStorage.getItem('bdl_settings');
    if (raw) SETTINGS = {...SETTINGS_DEFAULTS, ...JSON.parse(raw)};
  } catch(e) { SETTINGS = {...SETTINGS_DEFAULTS}; }
}
function saveSettings() {
  try { localStorage.setItem('bdl_settings', JSON.stringify(SETTINGS)); } catch(e) {}
}
loadSettings();

function seed() {
  DB = [];
}

// HELPERS --
// DEADLINE LOGIC — 55-day internal deadline (5-day buffer before Amazon's 60-day hard cutoff)
// Priority: ddeliv (actual delivery) → darr (check-in date) → dsub (submitted)
// LEAVE THIS ALONE. Jack, 2026-08-15: "go back to how it was — I don't wanna
// change that bit, it was working fine."
//
// I briefly re-anchored it to the removal date and it moved 58 of the 89 open
// deadlines at once, taking the Nikon COOLPIX (£795.96) and the LG SPT8-S from
// live to expired. It is reverted. Claims with no check-in date still fall back
// through to dsub on their own, which is why the two in-transit Duravits already
// read as expired — that is the existing behaviour, not a bug.
//
// checking_date = when Jack physically checked in = start of the clock.
// Falls back to ddeliv (actual delivery), then darr, then dsub.
function deadlineBase(r) {
  return r.checking_date || r.ddeliv || r.darr || r.dsub || null;
}
// ── MSC 30-day resubmission rule ──────────────────────────────────────────────
// Amazon makes us wait before an MSC can be updated after a rejection. That wait
// is a SYSTEM rule (SETTINGS.mscWaitDays), never something set per case. Everything
// below — the countdown, the eligible date and the action-centre task — is derived
// from the rejection date, so nobody has to remember it.
// Returns null when the record isn't in a wait.
// Statuses that have moved PAST the MSC stage — a case is open, money is pending,
// or it's with Jack. Re-submitting an MSC is not the next step for any of them.
const MSC_STAGE_DONE = ['mscapproved','mscreduced','caseopen','reimbpending','escalated','mdsent'];
// Hold a quiet case back for a few more days. Stored on the latest case object
// inside the existing `cases` JSON column, so this needs no new database column.
// Snooze works on ANYTHING that is waiting now, not just open cases (Jack:
// "if there's a Snooze option available, let me press Snooze"). Unlimited
// re-snoozes by design — some cases genuinely run for weeks.
function snoozeClaim(id) {
  const r = DB.find(x=>x.id===id); if(!r) return;
  const days = SETTINGS.caseSnoozeDays || 3;
  const n = new Date();
  const until = new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate() + days)).toISOString().slice(0,10);
  if (!r.status_log) r.status_log = [];
  // Jack, 3 Sep: "add on when sarah is snoozing it." Who put it down matters as
  // much as when — a claim Sarah parked and one Jack parked are different facts.
  r.status_log.push(`${new Date().toISOString()} | snoozed until ${until} | by ${whoLabel()}`);
  if (SUPABASE_READY && window.sbClient) updateInSupabase(id, { status_log:r.status_log });
  renderPage(CURRENT_PAGE); updateBadges();
  flashSaved(`Snoozed \u2014 back on ${fmtDate(until)}, and it works its own priority out again`);
}
function unsnoozeClaim(id) {
  const r = DB.find(x=>x.id===id); if(!r) return;
  if (!r.status_log) r.status_log = [];
  r.status_log.push(`${new Date().toISOString()} | snooze cleared`);
  // There are two snooze mechanisms — this one, and the older per-case
  // snoozed_until inside the cases JSON. Clearing only one left the claim
  // stuck in watch-only, which is the opposite of what the button promises.
  const _up = { status_log:r.status_log };
  if (Array.isArray(r.cases) && r.cases.length && r.cases[r.cases.length-1].snoozed_until) {
    r.cases[r.cases.length-1].snoozed_until = '';
    _up.cases = r.cases;
  }
  if (SUPABASE_READY && window.sbClient) updateInSupabase(id, _up);
  renderPage(CURRENT_PAGE); updateBadges();
  flashSaved('Back in the queue');
}

function snoozeCase(id) {
  const r = DB.find(x=>x.id===id); if(!r) return;
  const days = SETTINGS.caseSnoozeDays || 3;
  const n = new Date();
  const until = new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate() + days)).toISOString().slice(0,10);
  if (!Array.isArray(r.cases) || !r.cases.length) r.cases = [{ id:'', opened:new Date().toISOString().slice(0,10) }];
  r.cases[r.cases.length-1].snoozed_until = until;
  if (!r.status_log) r.status_log = [];
  r.status_log.push(`${new Date().toISOString()} | case chase snoozed to ${until} | by ${whoLabel()}`);
  if (SUPABASE_READY && window.sbClient) updateInSupabase(id, { cases:r.cases, status_log:r.status_log });
  renderOverview(); renderReimb(); updateBadges();
  if (typeof showToast==='function') showToast(`\u23f1 Snoozed \u2014 back in ${days} days (${fmtDate(until)})`);
}
function caseSnoozedUntil(r) {
  const c = Array.isArray(r.cases) && r.cases.length ? r.cases[r.cases.length-1] : null;
  return c && c.snoozed_until ? c.snoozed_until : null;
}

function mscWaitState(r) {
  if (!r || HIST_STATUSES.includes(r.status)) return null;
  if (MSC_STAGE_DONE.includes(r.status)) return null;
  const attempts = r.msc_attempts || [];
  const last = attempts[attempts.length - 1];
  if (!last) return null;
  // Only the LATEST attempt matters. If it was approved / reduced / still in review,
  // the claim has moved past the rejection and there is no wait to serve.
  if (last.outcome !== 'denied' && last.outcome !== 'error') return null;
  // A denial for "value falls outside policy guidelines" does NOT lock the item.
  // Amazon allows another go immediately \u2014 only "Number of attempts exceeded"
  // starts the 30-day wait. Treating every denial as a lock parked claims that
  // could have been resubmitted the same minute.
  if (last.denial_reason && last.denial_reason !== 'attempts') return null;
  const lastRejected = last;

  // Prefer the explicit rejection date; fall back to the attempt date.
  const rejected = lastRejected.denial_date || lastRejected.date;
  if (!rejected) return null;

  const wait = SETTINGS.mscWaitDays || 30;
  // Calendar maths in UTC. Mixing local setHours() with toISOString() lands a day
  // early once the clocks go forward, which would show the wrong eligible date.
  const [Y, M, D] = rejected.slice(0,10).split('-').map(Number);
  if (!Y || !M || !D) return null;
  const eligibleMs = Date.UTC(Y, M - 1, D + wait);
  const n = new Date();
  const todayMs = Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
  const days = Math.round((eligibleMs - todayMs) / 86400000);

  return {
    rejectedOn: rejected,
    eligibleOn: new Date(eligibleMs).toISOString().slice(0,10),
    waitDays:   wait,
    daysLeft:   days,               // >0 still waiting, <=0 eligible
    ready:      days <= 0,
    overdueBy:  days < 0 ? -days : 0,
    attemptNo:  attempts.length,
    nextNo:     attempts.length + 1,
    lastValue:  lastRejected.cog || null,
    windowClosed: claimExpired(r),   // eligible to update, but the 60-day claim window has shut
  };
}

function deadline60(r) {
  if (HIST_STATUSES.includes(r.status)) return null;
  const base = deadlineBase(r); if (!base) return null;
  const d = new Date(base); d.setDate(d.getDate()+(SETTINGS.internalDeadlineDays||55));
  return Math.ceil((d - new Date()) / 86400000);
}
function claimExpired(r) {
  // True if past Amazon's hard 60-day deadline
  if (HIST_STATUSES.includes(r.status)) return false;
  const base = deadlineBase(r); if (!base) return false;
  const d = new Date(base); d.setDate(d.getDate()+(SETTINGS.hardDeadlineDays||60));
  return new Date() > d;
}
function claimDaysLeft(r) {
  // Returns days left on the internal deadline, null if no base date
  if (HIST_STATUSES.includes(r.status)) return null;
  const base = deadlineBase(r); if (!base) return null;
  const d = new Date(base); d.setDate(d.getDate()+(SETTINGS.internalDeadlineDays||55));
  return Math.ceil((d - new Date()) / 86400000);
}
function claimRiskBadge(r) {
  // Returns HTML badge showing claim deadline risk, or empty string
  if (HIST_STATUSES.includes(r.status)) return '';
  if (claimExpired(r)) return `<span style="display:inline-flex;align-items:center;gap:4px;background:color-mix(in srgb, var(--red) 20%, transparent);border:1px solid var(--red);color:var(--red);border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">⚠ CLAIM EXPIRED</span>`;
  const _s = deadlineState(r);
  if (_s) {
    if (_s.state === 'green') return '';
    const _c = _s.state === 'amber' ? 'var(--amber)' : 'var(--red)';
    const _bg = _s.state === 'amber' ? '#f5a62333' : 'color-mix(in srgb, var(--red) 20%, transparent)';
    const _ico = _s.state === 'lastchance' ? '\u26a0 ' : _s.state === 'red' ? '\ud83d\udd34 ' : '\u26a0 ';
    return `<span title="${_s.buffer > 0 ? _s.buffer + ' days of your buffer left' : 'your buffer has gone'} \u00b7 Amazon\u2019s window shuts in ${_s.amazon} days"
      style="display:inline-flex;align-items:center;gap:4px;background:${_bg};border:1px solid ${_c};color:${_c};border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">${_ico}${_s.headline}</span>`;
  }
  const days = claimDaysLeft(r);
  if (days === null) return '';
  if (days < 0 && !claimExpired(r))   return `<span style="display:inline-flex;align-items:center;gap:4px;background:color-mix(in srgb, var(--red) 20%, transparent);border:1px solid var(--red);color:var(--red);border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">⚠ Past your buffer</span>`;
  if (days <= 7)  return `<span style="display:inline-flex;align-items:center;gap:4px;background:color-mix(in srgb, var(--red) 20%, transparent);border:1px solid var(--red);color:var(--red);border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">🔴 ${days}d to claim</span>`;
  if (days <= 15) return `<span style="display:inline-flex;align-items:center;gap:4px;background:#f5a62333;border:1px solid var(--amber);color:var(--amber);border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">⚠ ${days}d to claim</span>`;
  if (days <= 30) return `<span style="display:inline-flex;align-items:center;gap:4px;background:#f5a62322;border:1px solid color-mix(in srgb, var(--amber) 53%, transparent);color:var(--amber);border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">${days}d to claim</span>`;
  return ''; // >30 days — safe, no badge needed
}

function deadlineCell(r) {
  if (claimExpired(r)) return `<span class="dl-pill">⚠ Expired</span>`;
  const d = deadline60(r);
  if (d === null) return '<span style="color:var(--text3)">--</span>';
  if (d < 0) return `<span class="dl-pill">${Math.abs(d)}d over</span>`;
  const total = SETTINGS.internalDeadlineDays || 55;
  const pct = Math.max(4, Math.min(100, Math.round(((total - d) / total) * 100)));
  const tone = d <= 10 ? 'red' : d <= 20 ? 'amber' : 'green';
  return `<div class="dl-cell dl-${tone}" title="${d} days left on the ${total}-day claim window">
    <div class="dl-top"><span class="dl-num">${d}</span><span class="dl-unit">days left</span></div>
    <div class="dl-meter"><span style="width:${pct}%"></span></div>
  </div>`;
}

function statusSel(r, onchange) {
  const opts = STATUS_LIST.map(s => `<option value="${s.v}"${r.status===s.v?' selected':''}>${s.l}</option>`).join('');
  const cls = SC[r.status] || '';
  return `<select class="status-sel ${cls}" onchange="${onchange}" onclick="event.stopPropagation()">${opts}</select>`;
}

// Brief inline confirmation next to a field that just saved — changes were
// silent before, so it was impossible to tell whether an edit had stuck.
function flashSaved(el){
  if(!el || !el.parentElement) return;
  const old = el.parentElement.querySelector('.rc-saved');
  if(old) old.remove();
  const tag = document.createElement('span');
  tag.className = 'rc-saved';
  tag.textContent = '\u2713 Saved';
  el.parentElement.appendChild(tag);
  setTimeout(()=>tag.classList.add('go'), 900);
  setTimeout(()=>tag.remove(), 1400);
}

let _syncViewsTimer = null;
// One place that re-renders whatever is on screen. Debounced, so a burst of edits
// (or a whole form) costs one render, not one per field.
function syncViews() {
  clearTimeout(_syncViewsTimer);
  _syncViewsTimer = setTimeout(() => {
    try { updateBadges(); } catch(e) {}
    // NEVER re-render out from under someone who is typing. onchange fires on
    // blur, i.e. once she has already moved into the next field — re-rendering
    // then destroys that field and silently eats everything she types into it.
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !a.readOnly && !a.disabled) {
      const again = () => {
        a.removeEventListener('blur', again);
        setTimeout(() => { try { renderPage(CURRENT_PAGE); } catch(e) {} }, 60);
      };
      a.addEventListener('blur', again, { once: true });
      return;
    }
    try { renderPage(CURRENT_PAGE); } catch(e) {}
  }, 140);
}
// Fields worth a line in the activity trail. Entering a COG or pasting an
// evidence link is real work that used to leave no trace anywhere, so a shift
// spent doing it looked like a shift where nothing happened.
const TRACKED_EDITS = {
  cog:'COG', ramt:'reimbursed amount', reimbid:'reimbursement ID', qord:'units',
  discord_photos_link:'Discord evidence', invoice_link:'supplier invoice',
  reupdate:'next MSC date', dmsc_checked:'MSC rejection date',
  msc_check_status:'MSC eligibility', damage:'damage note', unit_note:'unit note',
  mscnotes:'notes', lpn:'LPN', checking_date:'check-in date',
};
const MAX_LOG = 60;   // keep the trail useful without letting it grow forever
function logActivity(r, text) {
  if (!r) return null;
  if (!Array.isArray(r.status_log)) r.status_log = [];
  r.status_log.push(`${new Date().toISOString()} | edit \u00b7 ${text}`);
  if (r.status_log.length > MAX_LOG) r.status_log = r.status_log.slice(-MAX_LOG);
  return r.status_log;
}
function shortVal(v) {
  const t = String(v == null ? '' : v).trim();
  if (!t) return 'blank';
  if (/^https?:/i.test(t)) return 'link';
  return t.length > 60 ? t.slice(0,60)+'\u2026' : t;
}

function upd(id, key, val) {
  const r = DB.find(x=>x.id===id);
  if (r) {
    const before = r[key];
    r[key] = val;
    const payload = { [key]: val };
    if (TRACKED_EDITS[key] && String(before ?? '') !== String(val ?? '')) {
      const log = logActivity(r, `${TRACKED_EDITS[key]} ${shortVal(before)} \u2192 ${shortVal(val)}`);
      if (log) payload.status_log = log;
    }
    // Save to Supabase async
    if (SUPABASE_READY && window.sbClient) {
      updateInSupabase(id, payload);
    }
    syncViews();   // keep every other view in step with this edit
  }
}

function counts() {
  const c = {all:0};
  STATUS_LIST.forEach(s => { c[s.v] = DB.filter(r=>r.status===s.v).length; c.all++; });
  c.all = DB.length;
  return c;
}

