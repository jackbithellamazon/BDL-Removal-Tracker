// SAFE SAVE: two people on the same claim, and a tab closed before it saved.
// _base is the row as the cloud last gave it. Comparing against it shows who
// changed what, so nobody's log line, case or MSC attempt is written over.
const LIST_FIELDS = { status_log: x => String(x), cases: x => x && (x.id || x.date) ? `${x.id || ''}|${x.id ? '' : x.date || ''}` : JSON.stringify(x),
  msc_attempts: x => x && x.num != null ? `n${x.num}` : JSON.stringify(x) };
const baseOf = r => JSON.stringify(cleanForSave(r));
const baseField = (r, k) => { try { return r && r._base ? JSON.parse(r._base)[k] : undefined; } catch (e) { return undefined; } };
const sameValue = (a, b) => { const n = v => v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return n(a) === n(b); };

// ours = this screen, theirs = the cloud now, base = what both started from.
function mergeList(field, base, ours, theirs) {
  const key = LIST_FIELDS[field], J = JSON.stringify;
  if (field === 'status_log') {                 // a log only ever grows
    const count = {}; theirs.forEach(x => { count[x] = (count[x] || 0) + 1; });
    return [...theirs, ...ours.filter(x => !(count[x]-- > 0))];
  }
  const keys = l => { const seen = {}; return l.map(x => { const k = key(x); seen[k] = (seen[k] || 0) + 1; return `${k}#${seen[k]}`; }); };
  const kb = keys(base), kt = keys(theirs), ko = keys(ours);
  const B = new Map(kb.map((k, i) => [k, J(base[i])])), T = new Map(kt.map((k, i) => [k, theirs[i]])), O = new Set(ko), out = [];
  ours.forEach((x, i) => {
    const k = ko[i], mine = J(x) !== B.get(k);
    if (!mine && !T.has(k)) return;             // they took it off and we never touched it
    if (!T.has(k) || mine) {
      // Two different new entries with the same number are two entries, not one.
      if (T.has(k) && !B.has(k) && J(T.get(k)) !== J(x)) out.push(T.get(k));
      out.push(x);
    } else out.push(T.get(k));                  // only they changed it
  });
  theirs.forEach((x, i) => { if (!O.has(kt[i]) && !B.has(kt[i])) out.push(x); });     // theirs, new
  if (field === 'msc_attempts' && new Set(out.map(x => x && x.num)).size !== out.length) return out.map((x, i) => ({ ...x, num: i + 1 }));
  return out;
}
// Before a save that carries a list, read the cloud's copy and join the two.
async function joinLists(id, send) {
  const fields = Object.keys(LIST_FIELDS).filter(k => k in send), rec = DB.find(x => x.id === id);
  if (!fields.length || !rec || !rec._base) return { send };
  const now = await rowOnServer(id, ['id', ...fields].join(','));
  if (now === null) return { error: { message: 'no connection' } };
  if (!now) return { send };
  const out = { ...send };
  fields.forEach(k => {
    const ours = safeList(send[k]), theirs = safeList(now[k]), base = safeList(baseField(rec, k));
    if (JSON.stringify(theirs) === JSON.stringify(base)) return;
    out[k] = mergeList(k, base, ours, theirs);
    if (JSON.stringify(safeList(rec[k])) === JSON.stringify(ours)) rec[k] = out[k];
  });
  return { send: out };
}
function noteSaved(rec, sent) {                 // the cloud now holds these
  if (!rec || !rec._base) return;
  try { rec._base = JSON.stringify({ ...JSON.parse(rec._base), ...cleanForSave(sent) }); } catch (e) {}
}

// ── Work that had not saved when the tab closed ──────────────────────────────
const WAITING_KEY = 'rmv_waiting_v1';
let WAITING_WAS = null, WAITING_READY = false;
function keepWaiting() {
  if (!WAITING_READY) return;                   // not until the last visit's has been read back
  const list = DB.filter(r => r && (r._neverSaved || (r._pendingUpdate && Object.keys(r._pendingUpdate).length))).map(r => r._neverSaved
    ? { id: r.id, name: r.name, row: cleanForSave(r) }
    : { id: r.id, name: r.name, up: cleanForSave(r._pendingUpdate), was: Object.fromEntries(Object.keys(r._pendingUpdate).map(k => [k, baseField(r, k)])) });
  const s = list.length ? JSON.stringify(list) : '';
  if (s === WAITING_WAS) return; WAITING_WAS = s;
  try { s ? localStorage.setItem(WAITING_KEY, s) : localStorage.removeItem(WAITING_KEY); } catch (e) {}
}
async function replayWaiting() {
  let list = []; try { list = safeList(localStorage.getItem(WAITING_KEY)); } catch (e) {}
  WAITING_READY = true;
  const clash = [];
  list.forEach(w => {
    const r = DB.find(x => x.id === w.id);
    if (w.row) {
      if (!r) DB.unshift({ ...w.row, cases: safeList(w.row.cases), msc_attempts: safeList(w.row.msc_attempts), status_log: safeList(w.row.status_log), _neverSaved: true, _unsaved: true });
      return;
    }
    if (!r) { clash.push(`${w.name}: it is no longer in the app`); return; }
    const up = {}, base = JSON.parse(r._base || '{}');
    Object.keys(w.up || {}).forEach(k => {
      if (LIST_FIELDS[k]) { up[k] = mergeList(k, safeList(w.was[k]), safeList(w.up[k]), safeList(r[k])); return; }
      if (sameValue(r[k], w.up[k])) return;                          // it did land
      if (sameValue(base[k], w.was[k])) up[k] = w.up[k];
      else clash.push(`${w.name}: ${k === 'status' ? 'status' : k} was going to be "${shortVal(w.up[k])}" but it has since been changed to "${shortVal(r[k])}"`);
    });
    const real = Object.keys(up).filter(k => !LIST_FIELDS[k] || JSON.stringify(up[k]) !== JSON.stringify(safeList(r[k])));
    if (!real.length) return;
    const send = Object.fromEntries(real.map(k => [k, up[k]]));
    Object.assign(r, send, { _pendingUpdate: send, _pendSeq: Object.fromEntries(real.map(k => [k, 0])), _unsaved: true });
  });
  countUnsaved(); keepWaiting();
  if (UNSAVED_COUNT) await retryUnsaved();
  if (clash.length) appDialog(`This had not saved when the app was last closed, and somebody has changed it since. The newer one has been kept.\n\n${clash.slice(0, 8).join('\n')}`, { tone: 'warn', title: 'Please check these' });
}
