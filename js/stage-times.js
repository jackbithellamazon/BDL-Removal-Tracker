// ── Where the board was N days ago ───────────────────────────────────────────
// Every status change is already written to status_log with a timestamp
// ("2026-08-11T12:54:22.453Z | caseopen → reimbpending"), 513 of them going back
// to May. So last week's board can be rebuilt exactly rather than guessed at, and
// no snapshot has to be taken and stored first — it works on the history we have.
const ALL_STATUSES = [...ACTIVE_STATUSES, ...REIMB_STATUSES, ...HIST_STATUSES];
function _logTransitions(r) {
  return (r.status_log||[]).map(String)
    .map(e => e.match(/^(\S+)\s*\|\s*(\S*)\s*→\s*(\S+)/))
    .filter(Boolean)
    .map(m => ({ t:new Date(m[1]), from:m[2]||'', to:m[3] }))
    // status_log also carries edit entries now; only real status moves count here
    .filter(x => !isNaN(x.t) && ALL_STATUSES.includes(x.to))
    .sort((a,b) => a.t - b.t);
}
function createdAt(r) {
  const first = (r.status_log||[])[0];
  if (first && /Added to system/.test(first)) {
    const t = new Date(String(first).split(' —')[0]);
    if (!isNaN(t)) return t;
  }
  return r.dsub ? new Date(r.dsub) : null;
}
// The status this record held at `when`, or null if it did not exist yet.
function statusAt(r, when) {
  const made = createdAt(r);
  if (made && made > when) return null;
  const tr = _logTransitions(r);
  const before = tr.filter(x => x.t <= when);
  if (before.length) return before[before.length-1].to;
  if (tr.length) return tr[0].from || 'transit';  // whatever preceded the first move
  return r.status;                                 // never moved, so it was this all along
}
function daysAgoDate(n) {
  const t = new Date(); t.setHours(23,59,59,999); t.setDate(t.getDate()-n); return t;
}

function setCompareDays(n) {
  SETTINGS.compareDays = n;
  saveSettings();
  const body = document.getElementById('wwa-modal-body');
  if (body) body.innerHTML = whereWeAreUpTo();
}


// ── How long each stage ACTUALLY takes ───────────────────────────────────────
// The "days to clear" figures were invented constants. Every status change is
// timestamped in status_log, so the real median time spent in each status can be
// measured instead — and where too few claims have been through a stage to trust
// it, the estimate is kept. Cached because it walks every record.
let _stageTimeCache = null;
function measuredStageDays() {
  if (_stageTimeCache) return _stageTimeCache;
  const buckets = {};
  DB.forEach(r => {
    const tr = _logTransitions(r);
    for (let i = 0; i < tr.length - 1; i++) {
      const d = Math.round((tr[i+1].t - tr[i].t) / 86400000);
      if (d < 0 || d > 200) continue;            // clock skew / imports
      (buckets[tr[i].to] = buckets[tr[i].to] || []).push(d);
    }
  });
  const out = {};
  Object.keys(buckets).forEach(k => {
    const a = buckets[k].sort((x,y) => x-y);
    out[k] = { n:a.length, median:a[Math.floor(a.length/2)] };
  });
  return (_stageTimeCache = out);
}
// Days from a status to the money landing, following the real route through the
// pipeline. MIN_SAMPLE keeps a thin stage from swinging the whole forecast.
const MIN_SAMPLE = 5;
function daysToMoney(status) {
  const M = measuredStageDays();
  const t = (k, fallback) => (M[k] && M[k].n >= MIN_SAMPLE) ? Math.max(0, M[k].median) : fallback;
  const payOut  = t('reimbpending', 3);
  const caseUp  = t('caseopen', 6) + payOut;
  const result  = Math.max(1, t('mscapproved', 2)) + caseUp;
  const inMsc   = t('mscreview', 5) + result;
  const notYet  = t('checkdiscord', 3) + inMsc;
  const wait    = t('mscdenied', SETTINGS.mscWaitDays || 30) + inMsc;
  const doc     = t('mscneedsdoc', 8) + result;
  const jack    = t('escalated', 14) + result;
  return { checkdiscord:notYet, mscsubmit:inMsc, mscreview:inMsc,
    mscapproved:result, mscreduced:result, mscneedsdoc:doc, mscdenied:wait,
    caseopen:caseUp, reimbpending:payOut, escalated:jack, mdsent:jack }[status] ?? 20;
}
function stageSampleNote() {
  const M = measuredStageDays();
  const n = Object.values(M).reduce((a,x)=>a+x.n, 0);
  const thin = ['checkdiscord','mscreview','caseopen','reimbpending'].filter(k=>!M[k] || M[k].n < MIN_SAMPLE);
  return { n, thin };
}

