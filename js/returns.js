// WHAT THE CUSTOMER SENT BACK: Amazon's returns report, matched to our removals.
// Each unit a customer returns has its own LPN label, and the same label is still on
// it when it reaches us. So a scan of that label finds the product, and the reason
// the customer gave is on screen before the box is opened.
// No order numbers and no customer comments are ever saved here.
let RETURNS = [], RETURNS_AT = null, RETURNS_READY = false;
const LPN_RE = /LPN[A-Z0-9]{8,14}/;
const RETURN_WHY = { DEFECTIVE:'faulty', NOT_COMPATIBLE:'doesn\u2019t fit or work with theirs', UNWANTED_ITEM:'didn\u2019t want it', ORDERED_WRONG_ITEM:'ordered the wrong one', QUALITY_UNACCEPTABLE:'poor quality',
  UNDELIVERABLE_UNKNOWN:'never reached the customer', UNDELIVERABLE_REFUSED:'customer refused it', NO_REASON_GIVEN:'no reason given', DAMAGED_BY_CARRIER:'damaged by the courier', NOT_AS_DESCRIBED:'not as described',
  FOUND_BETTER_PRICE:'found it cheaper', DAMAGED_BY_FC:'damaged at Amazon', SWITCHEROO:'a different item was sent back', MISSING_PARTS:'parts missing', MISSED_ESTIMATED_DELIVERY:'came too late', NEVER_ARRIVED:'never arrived', RECALL:'recalled' };
const whyText = c => RETURN_WHY[c] || String(c || '').replace(/_/g, ' ').toLowerCase();
const lpnLast4 = v => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 4 ? d.slice(-4) : ''; };

async function loadReturns() {
  if (!(SUPABASE_READY && window.sbClient)) return;
  try {
    const all = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await window.sbClient.from('removals_returns').select('*').order('lpn').range(from, from + 999);
      if (error) return;                       // not set up yet: the app works as before
      all.push(...(data || [])); if (!data || data.length < 1000) break;
    }
    RETURNS = all; RETURNS_READY = true;
    RETURNS_AT = all.map(x => x.updated_at).filter(Boolean).sort().pop() || null;
  } catch (e) { return; }
}
// The returns that could be inside this removal: same SKU, sent back before the removal
// was asked for, and after the last time the same SKU was removed.
function returnsFor(r) {
  if (!RETURNS.length || !r || !r.sku || !r.dsub) return [];
  const to = String(r.dsub).slice(0, 10), sku = String(r.sku).trim();
  const start = new Date(to + 'T12:00:00'); start.setDate(start.getDate() - 120);
  let from = start.toISOString().slice(0, 10);
  const line = sfLineFor(r);
  SF_LINES.forEach(l => { const d = String(l.requested_on || '').slice(0, 10); if (l !== line && l.condition === 'Unsellable' && l.sku === sku && d < to && d > from) from = d; });
  DB.forEach(x => { const d = String(x.dsub || '').slice(0, 10); if (x.oid !== r.oid && String(x.sku || '').trim() === sku && d < to && d > from) from = d; });
  return RETURNS.filter(x => x.sku === sku && x.condition !== 'SELLABLE' && String(x.returned_on) > from && String(x.returned_on).slice(0, 10) <= to);
}
const scannedLpn = q => { const m = squashText(q).toUpperCase().match(LPN_RE); return m ? m[0] : ''; };
const returnByLpn = q => { const s = scannedLpn(q); return s ? RETURNS.find(x => s.startsWith(x.lpn) || x.lpn === s) || null : null; };
// Only when there is exactly one it could be. Still a hint: a person checks the label.
function likelyReturn(r) { const a = returnsFor(r); return a.length === 1 && Math.max(qtyOf(r), +r.orig_qty || 0) === 1 ? a[0] : null; }

function returnHint(r) {
  const a = returnsFor(r); if (!a.length) return '';
  const n = {}; a.forEach(x => { n[x.reason] = (n[x.reason] || 0) + 1; });
  const why = Object.entries(n).sort((x, y) => y[1] - x[1]).map(([k, v]) => a.length > 1 ? `${v} ${whyText(k)}` : whyText(k)).slice(0, 4).join(', ');
  const swap = a.some(x => x.reason === 'SWITCHEROO');
  const one = likelyReturn(r);
  return `<div class="cib-why${swap ? ' warn' : ''}">Why it came back: <b>${esc(why)}</b>${one ? `. Label should end ${lpnLast4(one.lpn)}` : ''}${swap ? '. Check it is the right product' : ''}</div>`;
}
function lpnHint(r) {
  if (!r || r.lpn) return '';
  const x = likelyReturn(r); if (!x) return '';
  const k = lpnLast4(x.lpn);
  return `<div class="lpn-h">Amazon has a label ending <b>${k}</b>. Check it on the photo. <button type="button" class="lnkbtn" onclick="useLpn('${r.id}','${k}')">It matches, use it</button></div>`;
}
function useLpn(id, k) {
  const r = DB.find(x => x.id === id); if (!r || !/^\d{4}$/.test(k)) return;
  upd(id, 'lpn', k);
  document.querySelectorAll(`.lpn-h`).forEach(e => e.remove());
  const cg = document.getElementById('cg-lpn4'), rid = document.getElementById('cg-removal');
  if (cg && !cg.value && (!rid || rid.value === id)) { cg.value = k; cg.dispatchEvent(new Event('input', { bubbles: true })); }
  document.querySelectorAll(`[data-lpn="${id}"]`).forEach(i => { i.value = k; });
  flashSaved('LPN saved');
}

// ── Loading Amazon's file ────────────────────────────────────────────────────
function csvRows(text) {
  const out = []; let row = [], cell = '', q = false; text = String(text).replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); out.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter(r => r.some(x => x.trim()));
}
// Answers { rows } or { why }. Everything private in the file is dropped here, before anything is sent.
function readReturns(text) {
  const R = csvRows(text), h = (R.shift() || []).map(x => x.trim().toLowerCase()), at = k => h.indexOf(k);
  const need = ['return-date', 'sku', 'fnsku', 'reason', 'license-plate-number', 'detailed-disposition'].filter(k => at(k) < 0);
  if (need.length) return { why: 'That isn\u2019t Amazon\u2019s FBA customer returns report. Pick the file you downloaded from Seller Central, Returns.' };
  const m = new Map(), now = new Date().toISOString(); let bad = 0;
  R.forEach(r => {
    const g = k => String(r[at(k)] == null ? '' : r[at(k)]).trim(), lpn = g('license-plate-number').toUpperCase(), day = g('return-date').slice(0, 10);
    if (!LPN_RE.test(lpn) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) { bad++; return; }
    m.set(lpn, { lpn, returned_on: day, sku: g('sku'), fnsku: g('fnsku'), asin: at('asin') < 0 ? '' : g('asin'), reason: g('reason'), condition: g('detailed-disposition'), updated_at: now });
  });
  return { rows: [...m.values()], bad };
}
async function importReturns(input) {
  const f = input.files && input.files[0]; input.value = ''; if (!f) return;
  const say = (t, tone, title) => appDialog(t, { tone, title, ok: 'OK' });
  let got; try { got = readReturns(await f.text()); } catch (e) { got = { why: 'That file could not be read.' }; }
  if (got.why) return say(got.why, 'warn', 'Wrong file');
  if (!got.rows.length) return say('There are no returns in that file.', 'warn', 'Nothing to load');
  if (!RETURNS_READY) return say('The returns table is not in Supabase yet.', 'warn', 'Not set up yet');
  for (let i = 0; i < got.rows.length; i += 200) {
    let error; try { ({ error } = await window.sbClient.from('removals_returns').upsert(got.rows.slice(i, i + 200), { onConflict: 'lpn' })); } catch (e) { error = e; }
    if (error) { await loadReturns(); return say(`${i} of ${got.rows.length} saved. Pick the same file again to finish: nothing is doubled.`, 'warn', 'It stopped part way'); }
  }
  await loadReturns(); renderPage(CURRENT_PAGE);
  if (typeof track === 'function') track('returns_loaded', { n: got.rows.length });
  flashSaved(`${got.rows.length} return${got.rows.length !== 1 ? 's' : ''} loaded`);
}
function returnsSetting() {
  if (!RETURNS_READY) return '';
  const last = RETURNS.map(x => String(x.returned_on).slice(0, 10)).sort().pop();
  return `<div class="set-row"><div><div class="set-rowt">Amazon returns file</div><div class="set-rows">${RETURNS.length ? `${RETURNS.length} returns, newest ${fmtDate(last)}. ` : 'Nothing loaded yet. '}Lets you scan an LPN label and shows why the customer sent it back. Once a week is enough. Order numbers and comments are not kept.</div></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap"><a class="btn btn-sm" href="https://sellercentral.amazon.co.uk/reportcentral/CUSTOMER_RETURNS/1" target="_blank" rel="noopener noreferrer">Get the file \u2197</a>
      <button class="btn btn-sm btn-primary" onclick="document.getElementById('ret-file').click()">Load the file</button><input type="file" id="ret-file" accept=".csv,.txt,.tsv" style="display:none" aria-label="Amazon returns file" onchange="importReturns(this)"></div></div>`;
}
