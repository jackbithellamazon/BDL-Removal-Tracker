// PAYMENTS: what SellerFuse says Amazon has paid, checked against our claims.
// It only reads the shared payment list (sfre_sf_feed) and never writes to it.
// Nothing here closes a claim by itself: Sarah approves one line at a time.
let SF_PAY = [], SF_RUN = null, SF_PAY_STATE = 'loading';
let PAY_ASIDE = new Set(), PAY_BUSY = false;
const pence = v => v === null || v === undefined || v === '' || isNaN(+v) ? null : Math.round(+v * 100);
const pounds = p => fmtMoney(p / 100);
const daysSince = d => { const t = new Date(d); return isNaN(t) ? null : Math.floor((Date.now() - t) / 864e5); };

async function readFeed(kind) {
  const all = [];
  for (let from = 0; from < 50000; from += 1000) {        // the cloud hands over 1,000 at a time
    const { data, error } = await window.sbClient.from('sfre_sf_feed').select('id,kind,data,run_at').eq('kind', kind).order('id').range(from, from + 999);
    if (error) throw error;
    all.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return all.map(x => ({ id: x.id, run_at: x.run_at, ...(typeof x.data === 'string' ? JSON.parse(x.data) : x.data || {}) }));
}
async function loadPayments() {
  if (!(SUPABASE_READY && window.sbClient)) return;
  try {
    const [pay, runs] = [await readFeed('reimb'), await readFeed('run')];
    const seen = new Set();
    SF_PAY = pay.filter(d => !seen.has(d.id) && seen.add(d.id));
    SF_RUN = runs.filter(x => x.ok).sort((a, b) => String(a.run_at).localeCompare(String(b.run_at))).pop() || null;
    SF_PAY_STATE = 'ok';
  } catch (e) { console.warn('Payments could not be read:', e && e.message); SF_PAY_STATE = 'error'; }
  if (!document.querySelector('.overlay:not(.h), .dlg-back')) { paintPayments(); if (typeof paintToday === 'function') paintToday(); }
}
// It runs three times a week, so four days old means a run was missed.
const payFresh = () => !!(SF_RUN && daysSince(SF_RUN.run_at) !== null && daysSince(SF_RUN.run_at) <= 4);
function payAge() {
  if (SF_PAY_STATE === 'loading') return 'Reading payments\u2026';
  if (SF_PAY_STATE === 'error') return 'Payments could not be read just now. That does not mean nothing was paid.';
  if (!SF_RUN) return 'No payment check has run yet.';
  return `SellerFuse payments up to ${fmtDate(SF_RUN.to)}${payFresh() ? '' : '. This is old: a payment missing here may still have landed'}`;
}

// ── Matching ────────────────────────────────────────────────────────────────
const caseIds = r => (r.cases || []).map(c => String(c && c.id || '').trim()).filter(Boolean);
const idsIn = v => String(v || '').split(/[\s,;\/]+/).map(x => x.trim()).filter(x => x.length >= 6);
const sameThing = (r, d) => !!((d.sku && (d.sku === r.sku || d.sku === r.msku)) || (d.asin && d.asin === r.asin));
const logHas = (r, t) => (r.status_log || []).some(l => String(l).includes(t));
// The payment lines that belong to a claim: same case or same reimbursement ID, and the same product.
function linesFor(r) {
  const cs = caseIds(r), ids = idsIn(r.reimbid);
  return SF_PAY.filter(d => d.kind !== 'clawback' && sameThing(r, d) && !logHas(r, `not this claim's payment (${d.id})`)
    && (cs.includes(String(d.amazon_case_id || '').trim()) || ids.includes(String(d.reimbursement_id))));
}
// What Amazon agreed at the MSC. Older entries do not say whether the figure was
// for one unit or all of them, so both are offered and neither is assumed.
function agreedFor(r) {
  const ok = [...(r.msc_attempts || [])].reverse().find(a => a && /^approved/.test(a.outcome || ''));
  const amt = ok ? pence(ok.approved_amt) || pence(ok.cog) : null;
  if (!amt || amt <= 0) return { any: [], text: 'nothing recorded' };
  const q = qtyOf(r);
  if (q === 1 && (!ok.units || +ok.units === 1)) return { any: [amt], text: pounds(amt) };
  if (+ok.units === q) return { any: [amt], text: `${pounds(amt)} for ${q}` };
  if (+ok.units) return { any: [], text: `${pounds(amt)} for ${ok.units}, but this claim is ${q}` };
  return { any: [amt * q], text: `${pounds(amt)}, not said if each or for all ${q}` };
}
function payClaimants(rowId, exceptId) {      // closed claims already using this payment line
  return DB.filter(x => x.id !== exceptId && x.status === 'reimbursed' && linesFor(x).some(d => d.id === rowId));
}
// ready = everything lines up. look = a person has to read it. null = nothing to show.
function reviewPayment(r) {
  const lines = linesFor(r); if (!lines.length) return null;
  const cash = lines.filter(d => d.kind === 'cash'), got = cash.reduce((s, d) => s + (pence(d.amount) || 0), 0);
  const ag = agreedFor(r), why = [];
  const ids = new Set(lines.map(d => String(d.reimbursement_id)));
  if (SF_PAY.some(d => d.kind === 'clawback' && ids.has(String(d.claws_back)) && sameThing(r, d))) why.push('Amazon has taken money back on this payment');
  const others = [...new Set(lines.flatMap(d => payClaimants(d.id, r.id)))];
  if (others.length) why.push(`Already used on ${others.map(x => x.rmv_code || (x.name || '').slice(0, 30)).join(', ')}`);
  if (lines.length > cash.length) why.push('Amazon replaced stock instead of paying');
  if (!cash.length || got <= 0) why.push('No money in this line');
  if (lines.some(d => d.marketplace && String(d.marketplace) !== '11')) why.push('Not a UK payment, so the currency needs checking');
  if (!caseIds(r).length) why.push('No case ID on the claim');
  if (!ag.any.length) why.push(`Agreed amount: ${ag.text}`);
  else if (!ag.any.includes(got)) why.push(got < Math.min(...ag.any) ? `Less than agreed (${ag.text})` : `More than agreed (${ag.text})`);
  const units = lines.reduce((s, d) => s + (+d.units_paid_for || 0) + (+d.units_replaced || 0), 0);
  if (units !== qtyOf(r)) why.push(`Paid for ${units} unit${units !== 1 ? 's' : ''}, claimed ${qtyOf(r)}`);
  return { r, lines, cash, got, agreed: ag, why, ready: !why.length };
}
const lookedAt = r => {      // put down until tomorrow, or later, on purpose
  const l = [...(r.status_log || [])].reverse().find(x => /payment being looked into/.test(x));
  return !!l && daysSince(String(l).split(' | ')[0]) < 2;
};
function paidList() {
  return DB.filter(r => REIMB_STATUSES.includes(r.status) && !needsJack(r) && !lookedAt(r)).map(reviewPayment).filter(Boolean)
    .sort((a, b) => PAY_ASIDE.has(a.r.id) - PAY_ASIDE.has(b.r.id) || b.ready - a.ready || b.got - a.got);
}
// Closed claims where the money does not stand up any more.
function moneyAlerts() {
  const closed = DB.filter(r => r.status === 'reimbursed' && Number(r.ramt) > 0).map(r => ({ r, lines: linesFor(r) })).filter(x => x.lines.length);
  const out = [];
  closed.forEach(({ r, lines }) => {
    const ids = new Set(lines.map(d => String(d.reimbursement_id)));
    SF_PAY.filter(d => d.kind === 'clawback' && ids.has(String(d.claws_back)) && sameThing(r, d)).forEach(d => {
      const key = 'back ' + d.id; if (logHas(r, `money alert checked (${key})`)) return;
      out.push({ key, rs:[r], t:'Taken back', amt: Math.abs(pence(d.amount) || 0), s:`Amazon took ${pounds(Math.abs(pence(d.amount) || 0))} back on ${fmtDate(d.approved_on)}. This claim still says paid.` });
    });
  });
  DB.filter(r => r.status === 'reimbursed' && Number(r.ramt) > 0).forEach(r => {
    const ids = idsIn(r.reimbid), d = SF_PAY.filter(x => x.kind === 'cash' && ids.includes(String(x.reimbursement_id)));
    if (!d.length || d.some(x => sameThing(r, x))) return;
    const key = 'other ' + d[0].id; if (logHas(r, `money alert checked (${key})`)) return;
    const back = SF_PAY.some(x => x.kind === 'clawback' && ids.includes(String(x.claws_back)));
    out.push({ key, rs:[r], t:'Wrong product', amt: 0, s:`The payment on this claim (${pounds(pence(d[0].amount) || 0)}) was for ${(d[0].product || d[0].sku || 'something else').slice(0, 60)}.${back ? ' Amazon has also taken money back on it.' : ''}` });
  });
  const by = {};
  closed.forEach(x => { const k = x.lines.map(d => d.id).sort().join('|'); (by[k] = by[k] || []).push(x); });
  Object.entries(by).forEach(([k, g]) => {
    if (g.length < 2) return;
    const paid = g[0].lines.reduce((s, d) => s + (d.kind === 'cash' ? pence(d.amount) || 0 : 0), 0), said = g.reduce((s, x) => s + pence(x.r.ramt), 0);
    if (said <= paid + 1) return;                         // two halves of one box can share a payment
    const key = 'twice ' + k; if (g.some(x => logHas(x.r, `money alert checked (${key})`))) return;
    out.push({ key, rs: g.map(x => x.r), t:'Used twice', amt: said - paid, s:`One payment of ${pounds(paid)} is on ${g.length} claims that add up to ${pounds(said)}.` });
  });
  return out.sort((a, b) => b.amt - a.amt);
}

// ── The list, one line at a time ─────────────────────────────────────────────
function paintPayments() {
  const el = document.getElementById('pay-panel'); if (!el) return;
  const list = SF_PAY_STATE === 'ok' ? paidList() : [], alerts = SF_PAY_STATE === 'ok' ? moneyAlerts() : [];
  const x = list[0];
  el.innerHTML = `<section class="pay">
    <div class="pay-hd"><b>Paid, ready to approve</b><span class="pay-n">${list.length ? `1 of ${list.length}` : SF_PAY_STATE === 'ok' ? 'None waiting' : ''}</span><span class="pay-age${SF_PAY_STATE === 'ok' && payFresh() ? '' : ' old'}">${payAge()}</span></div>
    ${x ? payCard(x) : ''}
    ${alerts.length ? `<details class="pay-al"${alerts.length < 4 ? ' open' : ''}><summary>${alerts.length} closed claim${alerts.length !== 1 ? 's' : ''} to check, ${pounds(alerts.reduce((s, a) => s + a.amt, 0))}</summary>
      ${alerts.map((a, i) => `<div class="pay-a"><b>${a.t}</b><div><div>${esc(a.s)}</div>${a.rs.map(r => `<button class="lnkbtn" onclick="openDetail('${r.id}')">${esc((r.rmv_code ? r.rmv_code + ' ' : '') + (r.name || '').slice(0, 46))}</button>`).join('<br>')}</div>
        <button class="btn btn-sm" onclick="alertChecked(${i})">I\u2019ve checked it</button></div>`).join('')}</details>` : ''}
  </section>`;
}
function payCard(x) {
  const r = x.r, d = x.lines, row = (k, a, b, bad) => `<tr class="${bad ? 'bad' : ''}"><th>${k}</th><td>${a}</td><td>${b}</td></tr>`;
  const uniq = f => [...new Set(d.map(f).filter(Boolean))].map(esc).join(', ') || 'not given';
  const units = d.reduce((s, l) => s + (+l.units_paid_for || 0) + (+l.units_replaced || 0), 0);
  return `<div class="pay-card">
    <div class="pay-name">${r.rmv_code ? `<b>${esc(r.rmv_code)}</b> ` : ''}${esc(r.name)}</div>
    <table class="pay-t"><thead><tr><th></th><th>Our claim</th><th>Amazon</th></tr></thead><tbody>
      ${row('Money', `Agreed ${x.agreed.text}`, `<b>${pounds(x.got)}</b>`, x.agreed.any.length && !x.agreed.any.includes(x.got))}
      ${row('Units', qtyOf(r), units, units !== qtyOf(r))}
      ${row('SKU', esc(r.sku || 'none'), uniq(l => l.sku))}
      ${row('Case', caseIds(r).map(esc).join(', ') || 'none', uniq(l => l.amazon_case_id))}
      ${row('Payment ID', esc(r.reimbid || 'not filled in'), uniq(l => l.reimbursement_id))}
      ${row('Date paid', '', [...new Set(d.map(l => l.approved_on))].map(v => fmtDate(v)).join(', '))}
    </tbody></table>
    ${x.why.length ? `<ul class="pay-why">${x.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '<div class="pay-ok">Case, product, units and amount all match.</div>'}
    <div class="pay-b"><button class="btn btn-primary" ${PAY_BUSY ? 'disabled' : ''} onclick="approvePayment('${r.id}')">${x.ready ? 'Approve this line' : 'Check and fill in'}</button>
      <button class="btn" onclick="payInvestigate('${r.id}')">Look into it</button><button class="btn" onclick="payWrong('${r.id}')">Wrong match</button>
      <button class="btn" onclick="payAskJack('${r.id}')">Ask Jack</button><button class="btn" onclick="payAside('${r.id}')">Put aside</button></div></div>`;
}
const payLog = (r, text) => { r.status_log = [...(r.status_log || []), `${new Date().toISOString()} | ${text} | by ${whoLabel()}`]; return updateInSupabase(r.id, { status_log: r.status_log }); };
const payAfter = () => { paintPayments(); if (typeof paintToday === 'function') paintToday(); };
const payAside = id => { PAY_ASIDE.delete(id); PAY_ASIDE = new Set([...PAY_ASIDE, id]); const l = paidList(); if (l.every(x => PAY_ASIDE.has(x.r.id)) && l.length > 1) PAY_ASIDE = new Set([id]); paintPayments(); };
async function payInvestigate(id) { const r = DB.find(x => x.id === id); if (r && await payLog(r, 'payment being looked into')) flashSaved('Put down for 2 days'); payAfter(); }
function payWrong(id) {
  const x = reviewPayment(DB.find(r => r.id === id) || {}); if (!x) return;
  appDialog('This payment will not be suggested for this claim again. Nothing else changes.', { tone:'ask', title:'Not this claim\u2019s payment?', ok:'Yes, wrong match', cancel:'Back',
    onClose: async yes => { if (!yes) return; await payLog(x.r, x.lines.map(d => `not this claim's payment (${d.id})`).join('; ')); payAfter(); } });
}
function payAskJack(id) {
  askJackFor(id);
}
function alertChecked(i) {
  const a = moneyAlerts()[i]; if (!a) return;
  appDialog('Only press this once you have looked in Seller Central. It hides the alert and writes down that you checked. It does not change the money on the claim.',
    { tone:'ask', title:'Checked this one?', ok:'Yes, I\u2019ve checked', cancel:'Back', onClose: async yes => { if (!yes) return; await payLog(a.rs[0], `money alert checked (${a.key})`); payAfter(); } });
}
function approvePayment(id, sure) {
  const r = DB.find(x => x.id === id), x = r && reviewPayment(r); if (!x || PAY_BUSY) return;
  if (!x.ready) {                      // never a one-press approval: the box asks about anything odd
    markReimbursed(id);
    if (x.got > 0) document.getElementById('markreimb-ramt').value = (x.got / 100).toFixed(2);
    document.getElementById('markreimb-reimbid').value = [...new Set(x.lines.map(d => d.reimbursement_id))].join(', ');
    return;
  }
  if (whoAmI() !== 'sarah' && !sure) {
    appDialog('Sarah normally approves these.', { tone:'ask', title:'Approve it yourself?', ok:'Yes, approve', cancel:'Leave it for Sarah', onClose: yes => { if (yes) approvePayment(id, true); } });
    return;
  }
  return savePayment(x);
}
async function savePayment(x) {
  PAY_BUSY = true; paintPayments();
  const r = x.r, stop = (t, m) => appDialog(m, { tone:'stop', title:t });
  try {
    // Read both sides again: the list on screen can be half an hour old.
    const now = await rowOnServer(r.id, 'id,status,qord,ramt,reimbid');
    if (now === null) return stop('Not approved', 'The cloud could not be reached. Nothing has changed.');
    if (!now || now.status !== r.status || +(now.qord || 1) !== qtyOf(r)) { stop('It changed, not approved', 'This claim was changed on another screen. The list has been refreshed.'); return void await pullFromSupabase(); }
    for (const d of x.lines) {
      const { data, error } = await window.sbClient.from('sfre_sf_feed').select('id,data').eq('id', d.id);
      if (error) return stop('Not approved', 'The payment could not be checked again. Nothing has changed.');
      const cur = data && data[0] && (typeof data[0].data === 'string' ? JSON.parse(data[0].data) : data[0].data);
      if (!cur || pence(cur.amount) !== pence(d.amount)) { stop('The payment changed', 'Amazon\u2019s figure is different now. Nothing has changed: check it again.'); return void await loadPayments(); }
    }
    const { data: others, error } = await window.sbClient.from('removals').select('id,reimbid,sku,asin,status').eq('status', 'reimbursed');
    if (error) return stop('Not approved', 'The other claims could not be checked. Nothing has changed.');
    const ids = x.lines.map(d => String(d.reimbursement_id));
    if ((others || []).some(o => o.id !== r.id && idsIn(o.reimbid).some(i => ids.includes(i)) && x.lines.some(d => sameThing(o, d))))
      return stop('Already used', 'This payment has just been put on another claim. Nothing has changed.');
    const at = new Date().toISOString(), F = ['status', 'status_changed_at', 'ramt', 'reimbid', 'dreim', 'status_log'], before = {};
    F.forEach(k => { before[k] = r[k]; });
    const pack = { status:'reimbursed', status_changed_at: at, ramt: x.got / 100, reimbid: [...new Set(ids)].join(', '),
      dreim: x.lines.map(d => d.approved_on).sort().pop(),
      status_log: [...(r.status_log || []), `${at} | ${r.status} \u2192 reimbursed (${pounds(x.got)}, payment line ${x.lines.map(d => d.id).join(', ')}) | approved by ${whoLabel()}`] };
    Object.assign(r, pack);
    if (!(await updateInSupabase(r.id, pack, { quiet: true }))) {
      const cur = DB.find(y => y.id === r.id) || r; Object.assign(cur, before); forgetPending(cur);
      const row = await rowOnServer(r.id, 'id,status');
      if (row && row.status === 'reimbursed') await pullFromSupabase();
      else return stop('Not approved', 'The cloud did not confirm the save, so the claim is still open. Try again in a minute.');
    }
    caUndoToast(`${r.rmv_code || (r.name || '').slice(0, 24)} closed, ${pounds(x.got)}`, async () => {
      const cur = DB.find(y => y.id === r.id) || r;
      const back = { ...before, status_log: [...cur.status_log, `${new Date().toISOString()} | reimbursed \u2192 ${before.status} (approval undone) | by ${whoLabel()}`] };
      Object.assign(cur, back);
      await updateInSupabase(r.id, { ...back, ramt: back.ramt || 0, reimbid: back.reimbid || '', dreim: back.dreim || null });
      renderPage(CURRENT_PAGE); updateBadges();
    });
  } finally { PAY_BUSY = false; renderPage(CURRENT_PAGE); updateBadges(); paintPayments(); }
}

// ── Day 10: Amazon agreed, no money yet ─────────────────────────────────────
const CHASE_FIRST = 10, CHASE_AGAIN = 4;
function pendingSince(r) {          // the day it was marked as agreed. Never guessed.
  const l = [...(r.status_log || [])].reverse().find(x => /\u2192 reimbpending/.test(x));
  const d = l ? String(l).split(' | ')[0] : r.status_changed_at;
  return d && !isNaN(new Date(d)) ? d : null;
}
function chaseState(r) {
  if (r.status !== 'reimbpending') return null;
  const since = pendingSince(r); if (!since) return { noDate: true, due: false };
  const chased = (r.status_log || []).filter(x => /\| chased Amazon for payment/.test(x)).map(x => String(x).split(' | ')[0]).filter(d => d >= since).pop();
  const days = daysSince(since), left = chased ? CHASE_AGAIN - daysSince(chased) : CHASE_FIRST - days;
  return { since, days, chased, left, due: left <= 0 && !linesFor(r).length };
}
const chasesDue = () => DB.filter(r => { const c = chaseState(r); return c && c.due && !needsJack(r); });
function chaseText(r) {
  const q = qtyOf(r), c = chaseState(r) || {};
  return `Hello,

You agreed to reimburse the following, but we cannot find the payment in our account${c.days >= 0 ? ` after ${c.days} days` : ''}.

Case ID: ${caseIds(r).pop() || '[add the case ID]'}
Removal order ID: ${r.oid || '[add the removal order ID]'}
ASIN: ${r.asin || '[add the ASIN]'}
FNSKU: ${r.fnsku || '[add the FNSKU]'}
Units: ${q}

Please send us the reimbursement ID and the date it was paid. If it has not been paid yet, please tell us what is still needed and when it will be paid.

Thank you.`;
}
function openChase(id) {
  const r = DB.find(x => x.id === id), c = r && chaseState(r); if (!c) return;
  appDialog('', { tone:'ask', title:`Chase Amazon: ${(r.name || '').slice(0, 44)}`, ok:'I\u2019ve sent it', cancel:'Close',
    onClose: async (yes) => { if (yes && await payLog(r, 'chased Amazon for payment')) flashSaved(`Noted. It comes back in ${CHASE_AGAIN} days if nothing lands`); if (yes) payAfter(); } });
  const m = document.querySelector('.dlg-msg'); if (!m) return;
  m.innerHTML = `<div class="ch-s">${c.noDate ? 'There is no date for when this was agreed.' : `Agreed ${c.days} days ago${c.chased ? `, last chased ${fmtDate(c.chased.slice(0, 10))}` : ''}.`} ${esc(payAge())}. Check Seller Central payments first, then reply on the same case.</div>
    <textarea class="ch-t" id="chase-text" rows="13" aria-label="Message to Amazon"></textarea><button class="btn btn-blue" id="chase-copy">Copy message</button>`;
  const t = document.getElementById('chase-text'); t.value = chaseText(r);
  t.addEventListener('keydown', e => { if (e.key === 'Enter') e.stopPropagation(); });
  document.getElementById('chase-copy').onclick = () => { copyText(t.value); flashSaved('Copied. Press \u201cI\u2019ve sent it\u201d once you have'); };
}
