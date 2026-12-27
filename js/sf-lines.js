// REMOVAL LINES from SellerFuse: courier, tracking, ship date and cancelled units.
// Read only. The table is filled by the SellerFuse check; until it exists this
// file does nothing and the app works as before.
let SF_LINES = [], SF_LINES_AT = null;
const lineKey = (oid, sku) => `${String(oid || '').trim()}|${String(sku || '').trim()}`;
async function loadSfLines() {
  if (!(SUPABASE_READY && window.sbClient)) return;
  try {
    const all = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await window.sbClient.from('removals_sf_lines').select('*').order('id').range(from, from + 999);
      if (error) return;
      all.push(...(data || [])); if (!data || data.length < 1000) break;
    }
    SF_LINES = all.map(x => ({ ...x, shipments: safeList(x.shipments), delivered: x.delivered && typeof x.delivered === 'object' ? x.delivered : {} }));
    SF_LINES_AT = all.map(x => x.updated_at).filter(Boolean).sort().pop() || null;
  } catch (e) { return; }
  await fillTracking();
  if (!document.querySelector('.overlay:not(.h), .dlg-back') && CURRENT_PAGE !== 'reimb') renderPage(CURRENT_PAGE);
}
// One of ours to one of theirs, or nothing. Two lines that look the same on one
// order cannot be told apart, so they are left for a person. The product code
// is used when the SKU on our side was typed wrong.
let SF_INDEX = { of: null, m: new Map() };
function sfLineFor(r) {
  if (!r || !r.oid || !SF_LINES.length) return null;
  if (SF_INDEX.of !== SF_LINES) {
    const m = new Map(), put = (k, l) => m.set(k, m.has(k) && m.get(k) !== l ? null : l);
    SF_LINES.forEach(l => { put('s' + lineKey(l.removal_order_id, l.sku), l); if (l.fnsku) put('f' + lineKey(l.removal_order_id, l.fnsku), l); });
    SF_INDEX = { of: SF_LINES, m };
  }
  const by = (k, v) => v ? SF_INDEX.m.get(k + lineKey(r.oid, v)) : undefined, s = by('s', r.sku);
  return (s === undefined ? by('f', r.fnsku) : s) || null;
}
const shippedOn = r => { const l = sfLineFor(r); return l ? l.shipments.map(s => s.shipped_on).filter(Boolean).sort().pop() || null : null; };
// Blank tracking is filled in. Anything already there is never touched.
async function fillTracking() {
  for (const r of DB.filter(x => ACTIVE_STATUSES.includes(x.status) && !String(x.tracking || '').trim() && !x._pendingUpdate)) {
    const l = sfLineFor(r), t = l ? [...new Set(l.shipments.map(s => String(s.tracking_number || '').trim()).filter(Boolean))].join(', ') : '';
    if (!t) continue;
    try {
      // Only if it is still blank on the cloud at that moment.
      const q = window.sbClient.from('removals').update({ tracking: t }).eq('id', r.id);
      const { data, error } = await (r.tracking == null ? q.is('tracking', null) : q.eq('tracking', r.tracking)).select('id');
      if (!error && data && data.length) { r.tracking = t; r._savedAt = Date.now(); }
    } catch (e) { /* tried again next time */ }
  }
}
function sfLineHtml(r) {
  const l = sfLineFor(r); if (!l) return '';
  const s = l.shipments[0], can = +l.units_cancelled || 0, on = shippedOn(r);
  return [on ? `Shipped ${fmtDate(on)}${s && s.carrier ? `, ${esc(String(s.carrier).replace(/_/g, ' ').toLowerCase())}` : ''}` : l.status === 'Pending' ? 'Not shipped yet' : '',
    can ? `Amazon cancelled ${can} of ${+l.units_requested || '?'}` : ''].filter(Boolean).map(t => `<div class="ar-sf${/cancelled/.test(t) ? ' warn' : ''}">${t}</div>`).join('');
}
// Ten days after it shipped and still not checked in.
const LATE_DAYS = 10;
function lateBoxes() {
  return DB.filter(r => { if (!ACTIVE_STATUSES.includes(r.status)) return false; const on = shippedOn(r); return on && daysSince(on) >= LATE_DAYS && daysSince(on) <= NEW_DAYS; });
}
