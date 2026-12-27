// OVERVIEW PAGE --
// "17 Aug, 21:44" — Jack's format for the Last actioned stamp.
function fmtDateTime(d) {
  if (!d) return '--';
  const t = new Date(d);
  if (isNaN(t)) return '--';
  const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const pad = n => String(n).padStart(2,'0');
  const today = new Date();
  const sameDay = t.toDateString() === today.toDateString();
  const stamp = `${pad(t.getHours())}:${pad(t.getMinutes())}`;
  return sameDay ? `today, ${stamp}` : `${t.getDate()} ${MON[t.getMonth()]}, ${stamp}`;
}

function fmtDate(d) {
  if (!d) return '--';
  try { const [y,m,day] = d.split('-'); return `${day}/${m}/${y}`; } catch(e) { return d; }
}
// `${withAlpha(col,'1a')}` builds a tint by gluing a hex alpha onto a colour. That only works when
// col is a literal hex -- if it's a var(--x) token the declaration is invalid and the
// browser silently computes it to transparent, so the tint just vanishes. This makes
// both forms work, and lets var() tints follow the light/dark theme.
function withAlpha(col, a) {
  if (col == null || col === '') return 'transparent';
  col = String(col).trim();
  if (col[0] === '#') return col + a;                       // literal hex -> unchanged
  const pct = Math.round((parseInt(a, 16) / 255) * 100);
  return `color-mix(in srgb, ${col} ${pct}%, transparent)`;  // var() / named -> real alpha
}

// Invoices live in Google Drive and are pasted as links, never uploaded. Turn a
// normal Drive view link into its direct-download form so the button just works.
function driveDownloadUrl(link) {
  if (!link) return '';
  const s = String(link);
  const m = s.match(/\/file\/d\/([A-Za-z0-9_-]+)/) || s.match(/[?&]id=([A-Za-z0-9_-]+)/);
  return m ? `https://drive.google.com/uc?export=download&id=${m[1]}` : s;
}

function fmtMoney(n) {
  // negative amounts read as -£501.48, never £-501.48
  const v = Number(n||0);
  const body = Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (v < 0 ? '-£' : '£') + body;
}
// Derive COG (buy cost) from the SKU. SKU format:
// [Channel]_[BuyCost]_[DATE-4digits]_[SellPrice]_[Source]_[Qty]
// parts[1] = the buy cost = COG. Returns a number, or null if the SKU can't be parsed.
// The cost is always the second segment, and it is always the cost of ONE unit,
// inc VAT — which is exactly what COG should hold. Everything after it varies:
// the date runs to 4 or 5 digits or is missing entirely, the source segment is
// sometimes absent, and some SKUs end _Ret. None of that changes where the cost
// lives, so nothing beyond segment 2 is inspected.
//
// The match is deliberately a full numeric one rather than parseFloat, which
// would read "18V" as 18 and invent a cost out of a voltage.
function cogFromSku(sku) {
  if (!sku) return null;
  const parts = String(sku).split('_');
  if (parts.length < 2) return null;              // legacy SKUs (3I-950A-E48W) carry no cost
  if (!/^\d+(\.\d+)?$/.test(parts[1])) return null;
  const buy = parseFloat(parts[1]);
  return (isFinite(buy) && buy > 0) ? buy : null;
}
// Effective COG for display: use the stored value if set, otherwise fall back to the SKU.
// A unit count below 1 is always wrong, and a negative one silently subtracts
// from every total on every page. One record was stored with qord:-1.
function qtyOf(r) {
  const n = Math.round(Number((r && r.qord) || 1));
  return (!isFinite(n) || n < 1) ? 1 : n;
}
// Run once after every load. A cost already typed in always wins — this only
// fills the blanks, and only where the SKU actually carries a figure.
function fillCogFromSku() {
  let filled = 0;
  DB.forEach(r => {
    if (Number(r.cog || 0) > 0) return;
    const v = cogFromSku(r.sku);
    if (v != null) { r.cog = v; filled++; }
  });
  if (filled) console.log(`✓ COG read from the SKU on ${filled} record${filled!==1?'s':''}`);
  return filled;
}
function cogVal(r) {
  const stored = Number(r.cog || 0);
  if (stored > 0) return stored;
  const fromSku = cogFromSku(r.sku);
  return fromSku != null ? fromSku : 0;
}
// Colour-coded reason tag. Reasons are free text, so categorise by keyword.
function reasonClass(reason){
  const r = (reason||'').toLowerCase();
  if(!r) return 'rt-gray';
  if(r.includes('defect')) return 'rt-red';
  if(r.includes('customer')&&r.includes('damag')) return 'rt-orange';
  if(r.includes('distributor')) return 'rt-amber';
  if(r.includes('damag')) return 'rt-red';
  if(r.includes('amazon')||r.includes('auto')) return 'rt-blue';
  if(r.includes('gated')||r.includes('policy')||r.includes('restrict')) return 'rt-purple';
  if(r.includes('assess')||r.includes('unknown')) return 'rt-gray';
  return 'rt-gray';
}
function reasonPill(reason){
  if(!reason) return '';
  const label = (typeof REASON_LABELS!=='undefined' && REASON_LABELS[reason]) ? REASON_LABELS[reason] : reason;
  return `<span class="rtag ${reasonClass(reason)}">${label}</span>`;
}

// ── WHERE WE ARE UP TO ────────────────────────────────────────────────────────
// A plain-English read of the whole board. "45 in Active" and "60 in Reimbursements"
// are meaningless on their own — 60 could be 60 brand-new claims or 59 about to pay
// out. This says which, in sentences, so the sidebar counts can be trusted.

