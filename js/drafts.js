// DRAFTS: what the app wrote first, beside what Sarah really sent. It only shows
// the difference. It never changes how the app writes: that is a decision for people.
const draftLines = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);
function draftDiff(e) {
  const a = draftLines(e.draft), b = draftLines(e.message), A = new Set(a), B = new Set(b);
  return { cut: a.filter(x => !B.has(x)), added: b.filter(x => !A.has(x)), b };
}
function draftDiffHtml(e) {
  const d = draftDiff(e);
  return `<div class="cl-msg">${esc(e.message)}</div><div class="dd"><b>Changed from the first draft</b>
    ${d.cut.map(x => `<div class="dd-c">Taken out: ${esc(x)}</div>`).join('')}${d.added.map(x => `<div class="dd-a">Put in: ${esc(x)}</div>`).join('')}
    ${!d.cut.length && !d.added.length ? '<div>Only the order or spacing.</div>' : ''}</div>`;
}
// Numbers and codes differ every time, so they are ignored when counting repeats.
const draftShape = x => x.replace(/[A-Z0-9+\/]{7,}/gi, m => /\d/.test(m) ? '#' : m).replace(/\u00a3?\d+([.,]\d+)*/g, '#');
function draftHabits() {
  const n = {};
  (CASE_LOG || []).filter(e => e && e.draft).forEach(e => {
    const d = draftDiff(e);
    new Set([...d.cut.map(x => 'cut|' + draftShape(x)), ...d.added.map(x => 'add|' + draftShape(x))]).forEach(k => { n[k] = (n[k] || 0) + 1; });
  });
  return Object.entries(n).filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, c]) => ({ added: k.startsWith('add|'), t: k.slice(4), c }));
}
function paintDraftHabits() {
  const el = document.getElementById('caselog-habits'); if (!el) return;
  const all = (CASE_LOG || []).filter(e => e && (e.copied || e.caseId) && !e.noText), ed = all.filter(e => e.draft), h = draftHabits();
  el.innerHTML = ed.length ? `<div class="dd"><b>${ed.length} case${ed.length !== 1 ? 's were' : ' was'} reworded before sending</b>
    ${h.length ? h.map(x => `<div class="${x.added ? 'dd-a' : 'dd-c'}">${x.c} times ${x.added ? 'put in' : 'taken out'}: ${esc(x.t.slice(0, 160))}</div>`).join('') : '<div>Nothing has been changed the same way twice yet.</div>'}</div>` : '';
}

// ── An invoice used before for the same product ─────────────────────────────
function invoiceBefore(r) {
  if (!r || r.invoice_link) return null;
  const has = DB.filter(x => x.id !== r.id && x.invoice_link);
  const same = has.find(x => x.sku && x.sku === r.sku); if (same) return { r: same, sure: true };
  const asin = has.filter(x => x.asin && x.asin === r.asin).sort((a, b) => String(b.dsub || '').localeCompare(String(a.dsub || '')))[0];
  return asin ? { r: asin, sure: false } : null;
}
function invoiceHint(r) {
  const b = invoiceBefore(r); if (!b) return '';
  return `<div class="inv-h">${b.sure ? 'You already have an invoice for this SKU.' : 'There is an invoice for this product, but from a different purchase. Open it and check the date and price.'}
    <a class="lnkbtn" href="${esc(b.r.invoice_link)}" target="_blank" rel="noopener">Open it</a> <button class="lnkbtn" onclick="useInvoice('${r.id}')">Use it here</button></div>`;
}
async function useInvoice(id) {
  const r = DB.find(x => x.id === id), b = invoiceBefore(r); if (!b) return;
  r.invoice_link = b.r.invoice_link;
  if (await updateInSupabase(id, { invoice_link: r.invoice_link })) flashSaved('Invoice added to this claim');
  openDetail(id);
}
