// NEW FROM AMAZON: what SellerFuse says has shipped and the app does not hold yet,
// and what Amazon cancelled. Nothing is added or moved until somebody presses it.
// Not shipped = not shown. Sellable stock = left out.
const NEW_DAYS = 74;                     // Amazon: a lost parcel can be claimed up to 74 days after it shipped
let NEW_OPEN = false, NEW_BUSY = false;
const NEW_OFF = new Set();               // unticked lines, this visit only
const lastShip = l => (l.shipments || []).map(s => s.shipped_on).filter(Boolean).sort().pop() || '';
const shippedUnits = l => l.units_shipped != null ? +l.units_shipped || 0 : (l.shipments || []).reduce((t, s) => t + (+s.units || 0), 0);
const lineTracking = l => [...new Set((l.shipments || []).map(s => String(s.tracking_number || '').trim()).filter(Boolean))].join(', ');

// Every line that belongs in the app and is not there, newest first.
function newLines() {
  if (!SF_LINES.length) return [];
  const have = new Set();
  DB.forEach(r => { have.add(lineKey(r.oid, r.sku)); if (r.fnsku) have.add('f' + lineKey(r.oid, r.fnsku)); });
  return SF_LINES.filter(l => l.type === 'Return' && l.condition === 'Unsellable' && !l.left_out_at && shippedUnits(l) > 0
    && lastShip(l) && daysSince(lastShip(l)) <= NEW_DAYS
    && !have.has(lineKey(l.removal_order_id, l.sku)) && !have.has('f' + lineKey(l.removal_order_id, l.fnsku)))
    .sort((a, b) => lastShip(b).localeCompare(lastShip(a)) || a.removal_order_id.localeCompare(b.removal_order_id));
}
function newOrders() {
  const m = new Map();
  newLines().forEach(l => { if (!m.has(l.removal_order_id)) m.set(l.removal_order_id, []); m.get(l.removal_order_id).push(l); });
  return [...m].map(([oid, lines]) => ({ oid, lines }));
}
// The same product already on Active with no real order ID is probably this one.
function newTwin(l) {
  const real = new Set(SF_LINES.map(x => String(x.removal_order_id)));
  return DB.find(r => ACTIVE_STATUSES.includes(r.status) && r.fnsku && r.fnsku === l.fnsku && !real.has(String(r.oid || '').trim())
    && (!r.oid || r.oid === r.asin)) || null;
}
// The same line always gets the same id, so two computers can never add it twice.
function newIdFor(l) {
  const s = 'removal-line|' + lineKey(l.removal_order_id, l.sku); let out = '';
  for (let k = 0; k < 4; k++) {
    let h = (0x811c9dc5 ^ (k * 0x9e3779b1)) >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13;
    out += (h >>> 0).toString(16).padStart(8, '0');
  }
  return `${out.slice(0, 8)}-${out.slice(8, 12)}-4${out.slice(13, 16)}-8${out.slice(17, 20)}-${out.slice(20, 32)}`;
}
function newRow(l) {
  const amazon = !/^\d{6}/.test(l.removal_order_id);
  return {
    id: newIdFor(l), name: l.product || l.sku, asin: l.asin || '', fnsku: l.fnsku || '', sku: l.sku || '', oid: l.removal_order_id,
    dsub: String(l.requested_on || '').slice(0, 10), qord: shippedUnits(l), src: amazon ? 'amazon' : 'seller',
    reason: amazon ? 'Amazon Initiated' : 'Unsellable', msc_check_status: '', dmsc_checked: '', already_reimbursed: false, status: 'transit',
    msku: '', ean: '', shipid: '', tracking: lineTracking(l), amid: '', qdis: 0, qcan: 0, qpen: 1, cog: cogFromSku(l.sku) || 0, lpn: '',
    disp: 'Unsellable', cond: 'Damaged', darr: '', ddeliv: '', dreim: '', checking_date: '', cases: [], reimbid: '', ramt: 0, mscnotes: '',
    damage: '', reupdate: '', discord_photos_link: '', invoice_link: '', invoice_notes: '', msc_attempts: [],
    status_log: [`${new Date().toISOString()} | Added from SellerFuse: ${shippedUnits(l)} shipped ${lastShip(l)} | by ${whoLabel()}`],
  };
}
async function addNewOrder(oid) {
  if (NEW_BUSY) return;
  if (!(SUPABASE_READY && window.sbClient)) { flashSaved('Not connected, so nothing was added'); return; }
  const lines = newLines().filter(l => l.removal_order_id === oid && !NEW_OFF.has(l.id) && !newTwin(l)); if (!lines.length) return;
  NEW_BUSY = true; paintNew();
  let added = 0, already = 0, fail = '';
  try {
    for (const l of lines) {
      const row = newRow(l), there = await rowOnServer(row.id);
      if (there === null) { fail = 'no connection'; break; }
      if (there) { already++; continue; }            // the other computer got there first: never write over it
      const res = await insertRemoval(row);
      if (!res.ok) { fail = (res.error && res.error.message) || 'no connection'; break; }
      if (res.already) { already++; continue; }
      row._savedAt = Date.now(); if (!DB.some(x => x.id === row.id)) DB.unshift(row); added++;
    }
  } finally { NEW_BUSY = false; }
  if (already) await pullFromSupabase();
  if (typeof track === 'function') track('add_from_sf', { added, already, failed: !!fail });
  renderPage(CURRENT_PAGE); updateBadges();
  if (fail) appDialog(`${added} added, ${lines.length - added - already} not added (${fail}).\n\nThe ones not added are still on the list. Press Add again.`, { tone: 'warn', title: 'Not all of them saved' });
  else flashSaved(`${added} product${added !== 1 ? 's' : ''} added to Active${already ? `, ${already} already there` : ''}`);
}
function newTick(id, on) { on ? NEW_OFF.delete(id) : NEW_OFF.add(id); paintNew(); }
async function newLeaveOut(id) {
  const l = SF_LINES.find(x => x.id === id); if (!l) return;
  const out = l.left_out_at ? null : new Date().toISOString();
  const { data, error } = await window.sbClient.from('removals_sf_lines').update({ left_out_at: out, left_out_by: out ? whoLabel() : null }).eq('id', id).select('id');
  if (error || !data || !data.length) { flashSaved('Not saved. Try again.'); return; }
  l.left_out_at = out; paintNew(); updateBadges(); flashSaved(out ? 'Left out' : 'Back on the list');
}
// The row is already here under a blank or wrong order ID: put the real one on it.
async function newFixTwin(id) {
  const l = SF_LINES.find(x => x.id === id), r = l && newTwin(l); if (!r) return;
  const was = `${r.oid || 'blank'}`; if (!Array.isArray(r.status_log)) r.status_log = safeList(r.status_log);
  const up = { oid: l.removal_order_id, sku: l.sku, status_log: [...r.status_log, `${new Date().toISOString()} | order ID ${was} \u2192 ${l.removal_order_id} from SellerFuse | by ${whoLabel()}`] };
  const old = { oid: r.oid, sku: r.sku, status_log: r.status_log };
  Object.assign(r, up);
  if (!(await updateInSupabase(r.id, up))) { Object.assign(r, old); flashSaved('Not saved. Try again.'); }
  renderPage(CURRENT_PAGE);
}

// ── What Amazon cancelled ────────────────────────────────────────────────────
// Only when the order is finished with: nothing shipped and nothing still in process.
function cancelledRows() {
  return DB.filter(r => { if (!ACTIVE_STATUSES.includes(r.status)) return false; const l = sfLineFor(r);
    return l && !shippedUnits(l) && !(+l.units_in_process) && +l.units_cancelled > 0 && +l.units_cancelled >= +l.units_requested; });
}
// Part cancelled: the row asks for more than Amazon sent. A row that has been split is left alone.
function shortRows() {
  return DB.filter(r => { if (!ACTIVE_STATUSES.includes(r.status) || r.orig_qty) return false; const l = sfLineFor(r);
    return l && !(+l.units_in_process) && +l.units_cancelled > 0 && shippedUnits(l) > 0 && qtyOf(r) > shippedUnits(l)
      && DB.filter(x => lineKey(x.oid, x.sku) === lineKey(r.oid, r.sku)).length === 1; });
}
async function moveCancelled(ids) {
  if (NEW_BUSY) return; NEW_BUSY = true; paintNew(); let n = 0;
  try {
    for (const r of cancelledRows().filter(x => ids.includes(x.id))) {
      const l = sfLineFor(r), old = { status: r.status, status_changed_at: r.status_changed_at, status_log: safeList(r.status_log) }, at = new Date().toISOString();
      const up = { status: 'cancelled', status_changed_at: at, status_log: [...old.status_log, `${at} | ${r.status} \u2192 cancelled (Amazon cancelled ${+l.units_cancelled} of ${+l.units_requested}) | by ${whoLabel()}`] };
      Object.assign(r, up);
      if (await updateInSupabase(r.id, up)) n++; else { Object.assign(r, old); break; }
    }
  } finally { NEW_BUSY = false; }
  renderPage(CURRENT_PAGE); updateBadges();
  flashSaved(n === ids.length ? `${n} moved to History as cancelled` : `${n} of ${ids.length} moved. Try the rest again.`);
}
async function fixShort(id) {
  const r = shortRows().find(x => x.id === id); if (!r) return;
  const l = sfLineFor(r), n = shippedUnits(l), old = { qord: r.qord, status_log: safeList(r.status_log) };
  const up = { qord: n, status_log: [...old.status_log, `${new Date().toISOString()} | quantity ${old.qord} \u2192 ${n} (Amazon cancelled ${+l.units_cancelled}) | by ${whoLabel()}`] };
  Object.assign(r, up);
  const ok = await updateInSupabase(id, up); if (!ok) Object.assign(r, old);
  renderPage(CURRENT_PAGE); flashSaved(ok ? `Changed to ${n}` : 'Not saved. Try again.');
}

// Amazon shipped more than the app holds. It may only be good units nobody logged, so it is
// shown to be looked at and is never called missing.
function fewerLines() {
  const have = new Map();
  DB.forEach(r => { const l = sfLineFor(r); if (l) have.set(l.id, (have.get(l.id) || 0) + qtyOf(r)); });
  return SF_LINES.filter(l => l.type === 'Return' && l.condition === 'Unsellable' && !l.left_out_at && have.has(l.id) && lastShip(l) && daysSince(lastShip(l)) <= NEW_DAYS && have.get(l.id) < shippedUnits(l))
    .map(l => ({ l, app: have.get(l.id), sent: shippedUnits(l) }));
}

// ── The panel at the top of Active ───────────────────────────────────────────
function goNewRemovals() { NEW_OPEN = true; navTo('active'); const el = document.getElementById('sfnew-panel'); if (el) el.scrollIntoView({ block: 'start' }); }
function paintNew() {
  const el = document.getElementById('sfnew-panel'); if (!el) return;
  const orders = newOrders(), gone = cancelledRows(), short = shortRows(), few = fewerLines();
  if (!orders.length && !gone.length && !short.length && !few.length) { el.innerHTML = ''; return; }
  const n = orders.reduce((t, o) => t + o.lines.length, 0), dis = NEW_BUSY ? 'disabled' : '';
  const head = [n && `${n} shipped and not in the app`, gone.length && `${gone.length} cancelled by Amazon`, short.length && `${short.length} part cancelled`, few.length && `${few.length} to check`].filter(Boolean).join(' \u00b7 ');
  const order = o => {
    const on = o.lines.filter(l => !NEW_OFF.has(l.id) && !newTwin(l)), units = on.reduce((t, l) => t + shippedUnits(l), 0);
    return `<div class="nw-o"><div class="nw-oh"><div><b>${esc(o.oid)}</b><span>Shipped ${fmtDate(lastShip(o.lines[0]))}</span></div>
      <button class="btn btn-sm btn-primary" ${on.length ? dis : 'disabled'} onclick="addNewOrder('${esc(o.oid)}')">${NEW_BUSY ? 'Adding\u2026' : `Add ${on.length} product${on.length !== 1 ? 's' : ''}, ${units} unit${units !== 1 ? 's' : ''}`}</button></div>
      ${o.lines.map(l => { const t = newTwin(l), c = cogFromSku(l.sku); return `<div class="nw-l">
        ${t ? '<span class="nw-tw">?</span>' : `<input type="checkbox" id="nw-${esc(l.id)}" ${NEW_OFF.has(l.id) ? '' : 'checked'} onchange="newTick('${esc(l.id)}',this.checked)">`}
        <label class="nw-n" for="nw-${esc(l.id)}">${esc(l.product || l.sku)}<span>${esc([l.fnsku, l.sku].filter(Boolean).join(' \u00b7 '))}</span>${t ? `<em>Already on Active with ${t.oid ? 'the wrong' : 'no'} order ID</em>` : ''}</label>
        <span class="nw-q">${shippedUnits(l)} \u00d7 ${c ? fmtMoney(c) : 'no cost'}</span>
        ${t ? `<button class="btn btn-sm" onclick="newFixTwin('${esc(l.id)}')">Put it right</button>` : `<button class="lnkbtn" onclick="newLeaveOut('${esc(l.id)}')">Leave out</button>`}</div>`; }).join('')}</div>`;
  };
  el.innerHTML = `<details class="nw" ${NEW_OPEN ? 'open' : ''} ontoggle="NEW_OPEN=this.open"><summary><b>From Amazon</b><span>${head}</span></summary>
    ${orders.map(order).join('')}
    ${gone.length ? `<div class="nw-o"><div class="nw-oh"><div><b>Cancelled by Amazon</b><span>Never shipped, so nothing is coming</span></div>
      <button class="btn btn-sm btn-primary" ${dis} onclick="moveCancelled(cancelledRows().map(r=>r.id))">Move ${gone.length === 1 ? 'it' : `all ${gone.length}`} to History</button></div>
      ${gone.map(r => `<div class="nw-l"><span class="nw-n">${esc(r.name || '')}<span>${esc(r.oid || '')}</span></span><span class="nw-q">${qtyOf(r)} unit${qtyOf(r) !== 1 ? 's' : ''}</span><button class="lnkbtn" onclick="moveCancelled(['${r.id}'])">Move this one</button></div>`).join('')}</div>` : ''}
    ${short.length ? `<div class="nw-o"><div class="nw-oh"><div><b>Part cancelled</b><span>Amazon sent fewer than the app expects</span></div></div>
      ${short.map(r => { const l = sfLineFor(r), k = shippedUnits(l); return `<div class="nw-l"><span class="nw-n">${esc(r.name || '')}<span>${esc(r.oid || '')}</span></span><span class="nw-q">${qtyOf(r)} on the app, ${k} sent</span><button class="btn btn-sm" onclick="fixShort('${r.id}')">Change to ${k}</button></div>`; }).join('')}</div>` : ''}
    ${few.length ? `<div class="nw-o"><div class="nw-oh"><div><b>Fewer on the app than Amazon sent</b><span>Fine if the rest were good units</span></div></div>
      ${few.map(({ l, app, sent }) => `<div class="nw-l"><span class="nw-n">${esc(l.product || l.sku)}<span>${esc(l.removal_order_id)}</span></span><span class="nw-q">${app} on the app, ${sent} sent</span><button class="lnkbtn" onclick="newLeaveOut('${esc(l.id)}')">That\u2019s right</button></div>`).join('')}</div>` : ''}
    ${SF_LINES_AT ? `<div class="nw-f">SellerFuse checked ${fmtDate(String(SF_LINES_AT).slice(0, 10))}</div>` : ''}</details>`;
}

// ── One parcel ───────────────────────────────────────────────────────────────
// A courier label scanned in opens only what is inside that parcel.
// SellerFuse lists a parcel once even when Amazon lists the same product in it several times,
// so its count can be too low. The line total is right. If they disagree and the line went out
// in more than one parcel, nobody knows the split, so no number is given.
function parcelUnits(l, p) {
  const all = shippedUnits(l), t = x => squashText(x.tracking_number), sum = xs => xs.reduce((n, x) => n + (+x.units || 0), 0);
  if (new Set(l.shipments.map(t)).size === 1) return all;
  return sum(l.shipments) === all ? sum(l.shipments.filter(x => t(x) === t(p))) : null;
}
function parcelFor(q) {
  const s = squashText(q); if (s.length < 10) return null;
  const units = {}; let no = '';
  SF_LINES.forEach(l => l.shipments.forEach(p => { const t = squashText(p.tracking_number);
    if (t.length < 10 || !s.includes(t)) return;
    DB.filter(r => ACTIVE_STATUSES.includes(r.status) && sfLineFor(r) === l).forEach(r => { units[r.id] = parcelUnits(l, p); no = p.tracking_number; }); }));
  const ids = Object.keys(units);
  return ids.length ? { no, units, ids } : null;
}
