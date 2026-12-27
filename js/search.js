// SEARCH: one set of rules for Active, Reimbursements and History.
// Words in any order, a scanned slip that has the removal ID or tracking number
// somewhere inside it, and a plain answer when the item is on another page.
const plainText = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const squashText = s => plainText(s).replace(/[^a-z0-9]/g, '');

const sfTracking = r => { const l = sfLineFor(r); return l ? lineTracking(l) : ''; };
function searchText(r) {
  const cases = Array.isArray(r.cases) ? r.cases.map(c => c && c.id) : [];
  return plainText([r.name, r.asin, r.fnsku, r.sku, r.msku, r.oid, r.tracking, sfTracking(r), r.shipid, r.reason, r.lpn,
    SL[r.status], r.mscnotes, r.unit_note, r.damage, r.reimbid, ...cases, ...codeAliases(r.rmv_code)]
    .filter(Boolean).join(' '));
}
// Numbers long enough that finding one inside a scan cannot be a coincidence.
function searchIds(r) {
  return [r.oid, r.fnsku, r.asin, r.lpn, r.shipid, ...`${r.tracking || ''} ${sfTracking(r)}`.split(/[\s,;|]+/)]
    .map(squashText).filter(x => x.length >= 8);
}
function matchesSearch(r, q) {
  const p = plainText(q).trim();
  if (!p) return true;
  // A whole evidence code means that claim only: "gg6" must not bring up GG60 to GG69.
  const code = normEvidenceCode(q);
  if (code && DB.some(x => x.rmv_code === code)) return r.rmv_code === code;
  if (scannedLpn(q)) { const x = returnByLpn(q); return !!x && (returnsFor(r).includes(x) || (!!lpnLast4(r.lpn) && lpnLast4(r.lpn) === lpnLast4(x.lpn) && x.sku === r.sku)); }
  const hay = searchText(r);
  if (hay.includes(p)) return true;
  const tight = squashText(hay);
  if (p.split(/\s+/).every(w => hay.includes(w) || (squashText(w).length >= 4 && tight.includes(squashText(w))))) return true;
  const scan = squashText(q);
  return scan.length >= 8 && searchIds(r).some(id => scan.includes(id));
}

const SEARCH_PAGES = [
  { page:'active', name:'Active',         box:'search-active', has: r => ACTIVE_STATUSES.includes(r.status) },
  { page:'reimb',  name:'Reimbursements', box:'search-reimb',  has: r => REIMB_STATUSES.includes(r.status) },
  { page:'hist',   name:'History',        box:'search-hist',   has: r => HIST_STATUSES.includes(r.status) },
];
function goSearch(page, q) {
  const p = SEARCH_PAGES.find(x => x.page === page); if (!p) return;
  if (page === 'hist')   { HIST_FILTER = 'all'; HIST_MONTH = ''; }
  if (page === 'reimb')  REIMB_FILTER = 'all';
  if (page === 'active') ACTIVE_FILTER = 'all';
  const el = document.getElementById(p.box); if (el) el.value = q;
  navTo(page);
  if (page === 'active') filterActiveTable();
  if (page === 'reimb')  filterReimbCards();
}
// The line under each search box: how many here, and where else it is.
function searchNote(page, q, shown, total) {
  const el = document.getElementById('search-note-' + page); if (!el) return;
  if (!q) { el.innerHTML = ''; return; }
  const others = SEARCH_PAGES.filter(p => p.page !== page)
    .map(p => ({ p, n: DB.filter(r => p.has(r) && matchesSearch(r, q)).length })).filter(x => x.n);
  el.innerHTML = `<span>${shown ? `${shown} of ${total} here` : 'Nothing on this page'}</span>`
    + others.map(({ p, n }) => `<button class="sn-go" data-p="${p.page}">${n} in ${p.name} \u2192</button>`).join('')
    + (!shown && !others.length ? `<span class="sn-none">${!scannedLpn(q) ? 'Not found anywhere. Check the number, or add it as a new removal.' : returnByLpn(q) ? 'Amazon knows this label, but no removal here matches it. Scan the FNSKU instead.' : 'This LPN is not in the returns file. Load a newer one in Settings, or scan the FNSKU.'}</span>` : '');
  el.querySelectorAll('.sn-go').forEach(b => { b.onclick = () => goSearch(b.dataset.p, q); });
}

function filterActiveTable() {
  const el = document.getElementById('search-active'); if (!el) return;
  const q = el.value.trim();
  const rows = [...document.querySelectorAll('#tbl-body tr[data-id]')];
  let shown = 0;
  rows.forEach(row => {
    const r = DB.find(x => x.id === row.dataset.id);
    const ok = !!r && matchesSearch(r, q);
    row.style.display = ok ? '' : 'none';
    if (ok) shown++;
  });
  searchNote('active', q, shown, rows.length);
}
function filterReimbCards() {
  const el = document.getElementById('search-reimb'); if (!el) return;
  const q = el.value.trim();
  const cards = [...document.querySelectorAll('#reimb-cards > div')];
  let shown = 0, total = 0;
  cards.forEach(card => {
    const r = card.dataset.id && DB.find(x => x.id === card.dataset.id);
    const ok = !q || (r ? matchesSearch(r, q) : plainText(card.textContent).includes(plainText(q)));
    card.style.display = ok ? '' : 'none';
    if (r) { total++; if (ok) shown++; }
  });
  const old = document.getElementById('reimb-search-note'); if (old) old.textContent = '';
  searchNote('reimb', q, shown, total);
}

// ── The scan box is always ready ─────────────────────────────────────────────
// A scanner types very fast and presses Enter. The cursor waits in the box, each
// scan replaces the last one, and Enter with one match opens its check-in.
const usesTouch = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
const boxOpen = () => !!document.querySelector('.overlay:not(.h), .dlg-back, .dlg');
function readyToScan(clear) {
  if (CURRENT_PAGE !== 'active' || usesTouch() || boxOpen()) return;   // on a phone this would throw the keyboard up
  const el = document.getElementById('search-active'); if (!el) return;
  if (clear && el.value) { el.value = ''; filterActiveTable(); }
  el.focus({ preventScroll: true }); el.select();
}
document.addEventListener('keydown', e => {
  const box = document.getElementById('search-active');
  if (!box || CURRENT_PAGE !== 'active' || boxOpen()) return;
  const a = document.activeElement;
  if (a === box) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = box.value.trim(); if (!q) return;
    const hits = DB.filter(r => ACTIVE_STATUSES.includes(r.status) && matchesSearch(r, q));
    const orders = new Set(hits.map(r => r.oid || r.id));
    box.select();                                   // the next scan replaces this one
    const parcel = parcelFor(q);
    if (parcel) { openCheckin(parcel.ids[0], parcel); return; }
    if (hits.length && orders.size === 1) { CIB_SCAN = scannedLpn(q); openCheckin(hits[0].id); }
    return;
  }
  // A scan with nothing selected still lands in the box, first letter included.
  if (a && a !== document.body && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(a.tagName)) return;
  if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) { box.value = ''; box.focus({ preventScroll: true }); }
}, true);
