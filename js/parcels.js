// PARCELS: where each box is with the courier, and the day it was delivered.
// Neither Amazon nor SellerFuse passes on a delivery date, so a person looks once
// and presses Delivered. Nothing here decides that a box has arrived with us:
// only a check-in does that.
const COURIERS = [
  { is: (t, c) => /^1Z/.test(t) || /^UPS/.test(c),                    name: 'UPS',        url: t => `https://www.ups.com/track?loc=en_GB&tracknum=${t}` },
  { is: (t, c) => /^(HERMES|EVRI)/.test(c) || /^T00[0-9A-Z]{13}$/.test(t), name: 'Evri',  url: () => 'https://www.evri.com/track-a-parcel', paste: true },
  { is: (t, c) => /^[A-Z]{2}\d{9}GB$/.test(t) || /^ROYAL/.test(c),    name: 'Royal Mail', url: t => `https://www.royalmail.com/track-your-item#/tracking-results/${t}` },
  { is: (t, c) => /^DPD/.test(c),                                     name: 'DPD',        url: t => `https://track.dpd.co.uk/search?reference=${t}` },
];
function courierOf(no, carrier) {
  const t = String(no || '').trim().toUpperCase(), c = String(carrier || '').toUpperCase(), k = COURIERS.find(x => x.is(t, c));
  return k ? { name: k.name, url: k.url(encodeURIComponent(t)), paste: !!k.paste }
    : { name: String(carrier || 'Courier').replace(/_/g, ' ').toLowerCase().replace(/^./, x => x.toUpperCase()), url: '' };
}
// Evri's page will not take a number from a link, so it is copied ready to paste.
const pasteFirst = (k, no) => k.paste ? `copyText('${esc(String(no).replace(/[^0-9A-Za-z]/g, ''))}');flashSaved('Number copied, paste it into ${k.name}');` : '';
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Every parcel that still has something on Active, one entry per tracking number.
function parcelList() {
  const m = new Map();
  DB.forEach(r => {
    if (!ACTIVE_STATUSES.includes(r.status)) return;
    const l = sfLineFor(r); if (!l) return;
    l.shipments.forEach(s => {
      const no = String(s.tracking_number || '').trim(); if (!no) return;
      const p = m.get(no) || { no, carrier: s.carrier, on: '', rows: [], lines: [], got: '' };
      if (String(s.shipped_on || '') > p.on) p.on = String(s.shipped_on).slice(0, 10);
      if (!p.rows.includes(r)) p.rows.push(r);
      if (!p.lines.includes(l)) p.lines.push(l);
      p.got = p.got || (l.delivered && l.delivered[no]) || '';
      m.set(no, p);
    });
  });
  return [...m.values()].map(p => ({ ...p, days: p.on ? daysSince(p.on) : null, who: courierOf(p.no, p.carrier) }));
}
// The bot looks delivery dates up by itself, 100 a month at most (its free allowance).
// Its row says how many it has used. No row = it is not switched on, and nothing here changes.
const LOOKUPS_A_MONTH = 100, FULL_DAYS = 6, MONTH_STARTS = 27;
// Ship24's month starts on the 27th, so the count does too.
const lookupMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() - (MONTH_STARTS - 1) * 864e5)).slice(0, 7);
let PARCEL_BOT = null;
function setParcelBot(row) {
  let m = ''; try { m = JSON.parse((row && row.last_message_id) || '{}').m || ''; } catch (e) { /* shown as nothing used */ }
  const now = row ? { used: m === lookupMonth() ? +row.processed || 0 : 0, err: String(row.last_error || '') } : null;
  if (JSON.stringify(now) === JSON.stringify(PARCEL_BOT)) return;
  PARCEL_BOT = now;
  if (CURRENT_PAGE === 'active') paintParcels(); else if (CURRENT_PAGE === 'overview') paintToday();
}
const lookupsGone = () => !!PARCEL_BOT && PARCEL_BOT.used >= LOOKUPS_A_MONTH;
const lateFrom = () => lookupsGone() ? FULL_DAYS : LATE_DAYS;      // none left: say so on day 6, not day 10
const lookupWords = () => !PARCEL_BOT ? '' : lookupsGone() ? `All ${LOOKUPS_A_MONTH} free lookups are used until the ${MONTH_STARTS}th, so Claude needs to check these`
  : /key/.test(PARCEL_BOT.err) ? 'The bot cannot look dates up: Ship24 refused the key' : `The bot fills in delivery dates. ${PARCEL_BOT.used} of ${LOOKUPS_A_MONTH} free lookups used this month`;
function copyForClaude() {
  const l = lateParcels(); if (!l.length) return;
  copyText(`Removals app: please look up these ${l.length} parcels in my Chrome and add the delivery dates to the app.\n` + l.map(p => `${p.who.name} ${p.no}, shipped ${fmtDate(p.on)}`).join('\n'));
  flashSaved('List copied. Paste it to Claude.');
}
// Late = ten days since it shipped, no delivery date, and still inside Amazon's window for a lost parcel.
const lateParcels = () => parcelList().filter(p => !p.got && p.days !== null && p.days >= lateFrom() && p.days <= NEW_DAYS).sort((a, b) => b.days - a.days);
// Soonest to run out first. The ones already too late go to the bottom.
const landedParcels = () => parcelList().filter(p => p.got).sort((a, b) => (claimLeft(a) < 0) - (claimLeft(b) < 0) || a.got.localeCompare(b.got));
// Damaged or wrong items: Amazon allows 60 days from the day the box was delivered.
const CLAIM_DAYS = 60;
const claimLeft = p => CLAIM_DAYS - daysSince(p.got);
const claimBy = p => { const d = new Date(p.got + 'T12:00:00'); d.setDate(d.getDate() + CLAIM_DAYS); return d.toISOString().slice(0, 10); };
const claimWords = p => { const n = claimLeft(p); return n < 0 ? 'Too late to claim' : n === 0 ? 'Last day to claim' : `Claim by ${fmtDate(claimBy(p))}, ${n} day${n !== 1 ? 's' : ''}`; };
const parcelName = p => `${p.rows[0].name || p.rows[0].sku || ''}`.slice(0, 60) + (p.rows.length > 1 ? ` and ${p.rows.length - 1} more` : '');

let PARCEL_OPEN = false, PARCEL_ALL = false, PARCEL_BUSY = false;
function goParcels() { PARCEL_OPEN = true; navTo('active'); const el = document.getElementById('parcel-panel'); if (el) el.scrollIntoView({ block: 'start' }); }

// Saves the date on the parcel, and on each product in it if that one has no date yet.
// date = '' takes a wrong one off again.
async function setDelivered(no, date) {
  if (PARCEL_BUSY) return;
  const p = parcelList().find(x => x.no === no); if (!p) return;
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayStr() || (p.on && date < p.on)))
    return flashSaved(`Pick a day from ${fmtDate(p.on)} to today`);
  if (!(SUPABASE_READY && window.sbClient)) return flashSaved('Not connected, so nothing was saved');
  PARCEL_BUSY = true; const was = p.got; let bad = false;
  try {
    for (const l of p.lines) {
      const all = { ...(l.delivered || {}) }; if (date) all[no] = date; else delete all[no];
      const { data, error } = await window.sbClient.from('removals_sf_lines').update({ delivered: all }).eq('id', l.id).select('id');
      if (error || !data || !data.length) { bad = true; break; }
      l.delivered = all;
    }
    if (!bad) for (const r of p.rows) {
      if (date ? r.ddeliv : String(r.ddeliv || '').slice(0, 10) !== was) continue;     // a date somebody typed is never replaced
      const up = { ddeliv: date, status_log: [...safeList(r.status_log), `${new Date().toISOString()} | ${date ? `courier delivered it ${date}` : 'delivery date taken off'} (${no}) | by ${whoLabel()}`] };
      Object.assign(r, up); await updateInSupabase(r.id, up);
    }
  } catch (e) { bad = true; } finally { PARCEL_BUSY = false; }
  if (typeof track === 'function') track('parcel_delivered', { on: !!date, failed: bad });
  renderPage(CURRENT_PAGE);
  flashSaved(bad ? 'Not saved. Try again.' : date ? `Delivered ${fmtDate(date)}` : 'Date taken off');
}
function parcelDate(no) { const i = [...document.querySelectorAll('[data-parcel]')].find(x => x.dataset.parcel === no);
  if (!i || !i.value) { if (i) i.focus(); return flashSaved('Pick the day it was delivered first'); }
  setDelivered(no, i.value); }
function openParcel(no) { const p = parcelFor(no); if (p) openCheckin(p.ids[0], p); }

function paintParcels() {
  const el = document.getElementById('parcel-panel'); if (!el) return;
  const late = lateParcels(), landed = landedParcels();
  if (!late.length && !landed.length) { el.innerHTML = ''; return; }
  const row = p => {
    const left = NEW_DAYS - p.days, q = esc(p.no).replace(/'/g, '&#39;');
    return `<div class="pc-l"><div class="pc-n"><b>${esc(p.who.name)}</b> <button class="pc-no" title="Copy tracking number" onclick="copyText('${q}');flashSaved('Tracking number copied')">${esc(p.no)}</button>
        <span>${esc(parcelName(p))}</span></div>
      <div class="pc-w">${p.got ? `Delivered ${fmtDate(p.got)}<span class="${claimLeft(p) >= 0 && claimLeft(p) <= 14 ? 'soon' : ''}">${claimWords(p)}</span>` : `Shipped ${fmtDate(p.on)}<span class="${left <= 14 ? 'soon' : ''}">${left <= 14 ? `Claim in ${left} day${left !== 1 ? 's' : ''} if lost` : `${p.days} days ago`}</span>`}</div>
      <div class="pc-b">${p.who.url ? `<a class="btn btn-sm btn-blue" href="${p.who.url}" target="_blank" rel="noopener noreferrer" onclick="${pasteFirst(p.who, p.no)}" aria-label="Track with ${esc(p.who.name)}">Track \u2197</a>` : ''}
        ${p.got ? `<button class="btn btn-sm btn-green" onclick="openParcel('${q}')">Check in</button><button class="lnkbtn" onclick="setDelivered('${q}','')">Wrong date</button>`
          : `<input type="date" data-parcel="${q}" aria-label="Day it was delivered" min="${p.on}" max="${todayStr()}"><button class="btn btn-sm" onclick="parcelDate('${q}')">Delivered</button>`}</div></div>`;
  };
  const shown = PARCEL_ALL ? late : late.slice(0, 8);
  el.innerHTML = `<details class="nw pc" ${PARCEL_OPEN ? 'open' : ''} ontoggle="PARCEL_OPEN=this.open"><summary><b>Parcels</b><span>${[late.length && `${late.length} late`, landed.length && `${landed.length} delivered, not checked in`].filter(Boolean).join(' \u00b7 ')}</span></summary>
    ${PARCEL_BOT ? `<div class="pc-bot${lookupsGone() || /key/.test(PARCEL_BOT.err) ? ' soon' : ''}">${lookupWords()}</div>` : ''}
    ${landed.length ? `<div class="nw-o"><div class="nw-oh"><div><b>Delivered, not checked in</b><span>Open the top one first. Damaged or wrong items must be claimed within ${CLAIM_DAYS} days of delivery</span></div></div>${landed.map(row).join('')}</div>` : ''}
    ${late.length ? `<div class="nw-o"><div class="nw-oh"><div><b>${lookupsGone() ? 'Claude needs to check these' : 'Late'}</b><span>Shipped ${lateFrom()} days ago or more. Give Claude the list, or press Track and put in the day it was delivered</span></div><button class="btn btn-sm btn-blue" onclick="copyForClaude()">Copy list for Claude</button></div>${shown.map(row).join('')}
      ${late.length > shown.length ? `<button class="lnkbtn" onclick="PARCEL_ALL=true;paintParcels()">Show the other ${late.length - shown.length}</button>` : ''}</div>` : ''}</details>`;
}
// One line for the Active table and the claim: a link to the courier.
function trackLinks(r) {
  const l = sfLineFor(r), list = l && l.shipments.length ? l.shipments.map(s => [s.tracking_number, s.carrier])
    : String(r.tracking || '').split(/[\s,;|]+/).filter(x => x.length >= 10).map(x => [x, '']);
  const seen = new Set();
  return list.filter(([t]) => t && !seen.has(t) && seen.add(t)).map(([t, c]) => { const k = courierOf(t, c);
    return k.url ? `<a href="${k.url}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation();${pasteFirst(k, t)}">${esc(k.name)} ${esc(String(t).slice(-4))} \u2197</a>` : ''; }).filter(Boolean).join(' ');
}
