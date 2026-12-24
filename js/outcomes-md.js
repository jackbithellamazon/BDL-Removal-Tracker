// ── The case came back — one screen, three honest outcomes ──────────────────
// "I can't do anything from here, idk what to click" — this is what you click.
// ── "Amazon answered" — now TWO steps, because one press used to fire the
// whole thing off before the Reimbursement ID could be typed (Jack: "i press
// they are paying and then it went off ... major bug").
//
// Step 2 lives inside the SAME dialog: only the contents of .dlg-body are
// swapped. .dlg-foot is left alone, because appDialog captured its OK button
// and rebuilding it would leave the dialog with no working close.
let CA_STEP = 'ask', CA_DONE = false;

function caPill(r) {
  const c = (r.cases||[]).length ? r.cases[r.cases.length-1] : null;
  return c && c.id
    ? `<a href="${SC_CASE(c.id)}" target="_blank" rel="noopener" class="ca-casebtn">&#8599; Open case ${esc(c.id)} <span>&mdash; read Amazon&rsquo;s reply</span></a>`
    : '';
}
function caClearInjected(msg) {
  let n = msg.nextElementSibling;
  while (n) { const nx = n.nextElementSibling; n.remove(); n = nx; }
}
function caFootLabel(t) { const b = document.querySelector('.dlg-ok'); if (b) b.textContent = t; }

function caseAnswered(id) {
  const r = DB.find(x => x.id === id); if (!r) return;
  CA_STEP = 'ask'; CA_DONE = false;
  appDialog('What did Amazon say on the case?', {
    tone:'ask', title:(r.name||'').slice(0,52), ok:'Cancel', cancel:'',
    // Read lazily by close(), so it stays correct after we move to step 2.
    // Enter and the footer button close with true; Escape and the backdrop
    // close with false, which must NOT save.
    onClose: yes => { if (yes && CA_STEP === 'pay' && !CA_DONE) caCommitPaying(id); }
  });
  caAskStep(id);
}

function caAskStep(id) {
  const r = DB.find(x => x.id === id); if (!r) return;
  CA_STEP = 'ask';
  const msg = document.querySelector('.dlg-msg'); if (!msg) return;
  caClearInjected(msg);
  msg.textContent = 'What did Amazon say on the case?';
  caFootLabel('Cancel');
  msg.insertAdjacentHTML('afterend', `${caPill(r)}<div class="loss-opts">
    <label class="loss-opt ca-opt ca-green" onclick="caPayStep('${r.id}')">
      <span><b style="color:var(--c-green)">&#10003; They are paying</b><em>Next step asks for the Reimbursement ID, then moves it to Reimbursement pending.</em></span></label>
    <label class="loss-opt ca-opt ca-blue" onclick="caApply('${r.id}','backforth')">
      <span><b style="color:var(--c-blue)">&#8617; Still going back and forth</b><em>They asked for more info or you replied. The case stays open and the clock restarts from today, so it will not nag tomorrow.</em></span></label>
    <label class="loss-opt ca-opt ca-pink" onclick="caApply('${r.id}','escalate')">
      <span><b style="color:var(--c-pink)">&#8593; They said no &mdash; escalate to Jack</b><em>Jack takes it to the MD. It moves to his section.</em></span></label>
    <label class="loss-opt ca-opt ca-red" onclick="closeAppDialog();takeTheLoss('${r.id}')">
      <span><b style="color:var(--red)">&#10005; They said no &mdash; give up on it</b><em>Records why and closes it into History as a loss.</em></span></label>
  </div>`);
}

// Step 2. Nothing has been saved yet — Back returns to the four options.
function caPayStep(id) {
  const r = DB.find(x => x.id === id); if (!r) return;
  CA_STEP = 'pay';
  const msg = document.querySelector('.dlg-msg'); if (!msg) return;
  caClearInjected(msg);
  msg.textContent = 'Good news. Did their reply include a Reimbursement ID?';
  caFootLabel('Save and move \u2192');
  msg.insertAdjacentHTML('afterend', `${caPill(r)}
    <div class="ca-pay2">
      <label for="ca-reimbid2">Reimbursement ID <span>optional \u2014 paste it and the report button searches straight for it</span></label>
      <input id="ca-reimbid2" class="dlg-pick" type="text" placeholder="e.g. 8778632992" style="font-family:var(--mono)" autocomplete="off">
      <div class="ca-pay2-note">Either way this moves to <b>Reimbursement pending</b>. The money shows in 3\u20135 days \u2014 confirming it with Mark reimbursed is what sends it to History.</div>
      <div class="ca-pay2-btns">
        <button class="ca-p2 primary" onclick="caCommitPaying('${r.id}',true)">&#10003; Save and move</button>
        <button class="ca-p2" onclick="caCommitPaying('${r.id}',true,'skip')">No ID yet &mdash; move it anyway</button>
      </div>
      <button class="ca-p2back" onclick="caAskStep('${r.id}')">&#8592; Back to the other answers</button>
    </div>`);
  setTimeout(() => { const i = document.getElementById('ca-reimbid2'); if (i) i.focus(); }, 60);
}

// Called three ways: the Save button, the skip button, and the dialog's own
// close(true) when Enter is pressed in the input. CA_DONE stops a double-apply.
function caCommitPaying(id, closeIt, skip) {
  if (CA_DONE) return;
  const rid = skip ? '' : ((document.getElementById('ca-reimbid2')||{value:''}).value||'').trim();
  CA_DONE = true; CA_STEP = 'ask';
  if (closeIt) closeAppDialog();
  caPerform(id, 'paying', rid);
}

// One press on the case-answered popup moves real state \u2014 so every press can
// be taken back. The toast holds an Undo for 8 seconds; Undo restores the claim
// exactly, Supabase included.
function caApply(id, kind) { closeAppDialog(); caPerform(id, kind, ''); }
function caPerform(id, kind, rid) {
  rid = String(rid || '').trim();
  const r = DB.find(x => x.id === id); if (!r) return;
  const ts = new Date().toISOString();
  if (!r.status_log) r.status_log = [];
  const snap = { status:r.status, changed:r.status_changed_at, logLen:r.status_log.length, reimbid:r.reimbid };
  const cse = (r.cases||[]).slice(-1)[0];
  let msg = '';
  if (kind === 'paying') {
    if (rid) r.reimbid = rid;
    r.status_log.push(ts + ' | ' + r.status + ' \u2192 reimbpending (Amazon agreed to pay on the case' + (rid ? ' \u00b7 reimbursement ID ' + rid : '') + ')');
    r.status = 'reimbpending'; r.status_changed_at = ts;
    msg = rid ? 'Reimbursement pending \u2014 the report button now searches ' + rid : 'Reimbursement pending \u2014 confirm the money in 3\u20135 days';
  } else if (kind === 'backforth') {
    r.status_log.push(ts + ' | case ' + (cse?.id||'') + ' \u00b7 still in discussion \u2014 replied / sent more info, clock restarted');
    r.status_changed_at = ts;
    msg = 'Noted \u2014 the 5-day clock starts again from today';
  } else if (kind === 'escalate') {
    r.status_log.push(ts + ' | ' + r.status + ' \u2192 escalated (case refused \u2014 escalated to Jack for the MD)');
    r.status = 'escalated'; r.status_changed_at = ts;
    msg = 'Escalated to Jack';
  } else return;
  if (SUPABASE_READY && window.sbClient) {
    const up = { status:r.status, status_changed_at:r.status_changed_at, status_log:r.status_log };
    if (kind === 'paying' && rid) up.reimbid = rid;
    updateInSupabase(r.id, up);
  }
  renderPage(CURRENT_PAGE);
  caUndoToast(msg, () => {
    r.status = snap.status; r.status_changed_at = snap.changed; r.reimbid = snap.reimbid;
    r.status_log = r.status_log.slice(0, snap.logLen);
    if (SUPABASE_READY && window.sbClient)
      updateInSupabase(r.id, { status:r.status, status_changed_at:r.status_changed_at, status_log:r.status_log, reimbid:r.reimbid || null });
    renderPage(CURRENT_PAGE);
    flashSaved('Undone \u2014 put back exactly as it was');
    caseAnswered(id);   // back a screen - the question returns so the right option can be picked
  });
}
let CA_TOAST_TIMER = null;
function caUndoToast(msg, undo) {
  document.querySelectorAll('.case-toast').forEach(x => x.remove());
  if (CA_TOAST_TIMER) clearInterval(CA_TOAST_TIMER);
  const el = document.createElement('div');
  el.className = 'case-toast ca-undo-toast';
  el.innerHTML = `<span class="ct-ok">\u2713</span><span class="ct-t">${esc(msg)}</span>
    <button class="ct-b ct-undo">\u21a9 Undo <span class="ct-count">20</span></button>
    <button class="ct-x" title="Dismiss">\u2715</button>`;
  document.body.appendChild(el);
  let left = 20;
  const done = () => { el.remove(); if (CA_TOAST_TIMER) clearInterval(CA_TOAST_TIMER); CA_TOAST_TIMER = null; };
  el.querySelector('.ct-undo').onclick = () => { undo(); done(); };
  el.querySelector('.ct-x').onclick = done;
  CA_TOAST_TIMER = setInterval(() => {
    left--;
    const c = el.querySelector('.ct-count'); if (c) c.textContent = left;
    if (left <= 0) done();
  }, 1000);
}

// ── Closing a claim we cannot win ──────────────────────────────────────────
// Jack's rule is that we claim everything we can, so this is deliberately the
// last resort: it names the reason, it is written to the trail, and it shows up
// on Jack's Overview afterwards the way a check-in he did not do does. It is not
// a suggestion the app ever makes on its own.
const LOSS_REASONS = [
  { k:'md',      t:'The MD said no',              s:'Escalated, and the answer came back as a refusal.' },
  { k:'amazon',  t:'Amazon refused for good',     s:'The case is closed at their end and there is nothing left to appeal.' },
  { k:'window',  t:'The 60-day window has shut',  s:'Too late to claim. Worth recording so the pattern shows up.' },
  { k:'nocog',   t:'No cost price to claim on',   s:'Nothing to value the claim at, and no way to get one.' },
  { k:'small',   t:'Not worth chasing',           s:'The amount does not justify any more time on it.' },
];
function takeTheLoss(id) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const v = cogVal(r) * qtyOf(r);
  appDialog(`This closes the claim and moves it to History as money we did not recover${v>0?` — ${fmtMoney(v)}`:''}.\n\nIt is not reversible from here, though History can reopen it. Why are we giving up on it?`, {
    tone:'stop', title:`Take the loss — ${(r.name||'').slice(0,46)}`, ok:'Close the claim', cancel:'Keep trying',
    onClose: (yes, back) => {
      if (!yes) return;
      const sel = back.querySelector('input[name="lossr"]:checked');
      const why = sel ? sel.value : '';
      if (!why) { appDialog('Pick a reason first — it is what makes the write-offs worth reading later.', {tone:'need', title:'Which reason?'}); return; }
      const label = (LOSS_REASONS.find(x=>x.k===why)||{}).t || why;
      const extra = (back.querySelector('#loss-note')||{}).value || '';
      // £10 of £100 landing is a £90 loss, not £100 — and that £10 belongs in
      // the books. Whatever was paid stays on the claim.
      const paid = Math.max(0, parseFloat((back.querySelector('#loss-paid')||{}).value) || 0);
      const total = cogVal(r) * qtyOf(r);
      const ts = new Date().toISOString();
      if (!r.status_log) r.status_log = [];
      r.status_log.push(`${ts} | ${r.status} \u2192 writeoff (took the loss: ${label}${extra?' \u2014 '+extra:''}${paid>0?` \u00b7 ${fmtMoney(paid)} of ${fmtMoney(total)} was recovered`:''}) | by ${whoLabel()}`);
      if (extra) r.mscnotes = ((r.mscnotes||'') + (r.mscnotes?' \u00b7 ':'') + 'Loss: ' + extra).slice(0,900);
      r.status = 'writeoff';
      r.status_changed_at = ts;
      r.loss_reason = why;
      const updates = { status:'writeoff', status_changed_at:ts, status_log:r.status_log,
                        mscnotes:r.mscnotes, loss_reason:why };
      if (paid > 0) {
        r.ramt = paid;
        r.dreim = r.dreim || ts.slice(0,10);
        updates.ramt = paid; updates.dreim = r.dreim;
      }
      if (SUPABASE_READY && window.sbClient) updateInSupabase(id, updates);
      renderPage(CURRENT_PAGE); renderReimb(); renderHist(); updateBadges();
      flashSaved(paid > 0
        ? `Closed \u2014 ${fmtMoney(paid)} kept in the books, ${fmtMoney(Math.max(0,total-paid))} written off`
        : 'Closed \u2014 moved to History');
    }
  });
  const msg = document.querySelector('.dlg-msg');
  if (!msg) return;
  msg.insertAdjacentHTML('afterend',
    `<div class="loss-opts">
       ${LOSS_REASONS.map(o=>`<label class="loss-opt">
         <input type="radio" name="lossr" value="${o.k}">
         <span><b>${o.t}</b><em>${o.s}</em></span>
       </label>`).join('')}
     </div>
     <div class="loss-paid-row">
       <label>Did Amazon pay anything on this at all? \u00a3 <span>0 if nothing \u2014 a part-payment stays in the books and only the rest is written off</span></label>
       <input id="loss-paid" class="dlg-pick" type="number" step="0.01" min="0" value="${Number(r.ramt)>0?Number(r.ramt).toFixed(2):'0'}">
     </div>
     <input id="loss-note" class="dlg-pick" placeholder="Anything worth remembering (optional)">`);
}

// ── MD ESCALATION FLOW ────────────────────────────────────────────────
// "Escalated to Jack" = Jack must act. Once he has emailed the MD it moves to
// "Awaiting MD response", so the two states can never be confused.
function markMdSent(id){
  const r = DB.find(x=>x.id===id); if(!r) return;
  const ts = new Date().toISOString();
  if(!r.status_log) r.status_log = [];
  r.status_log.push(`${ts} | ${r.status} \u2192 mdsent (MD email sent by Jack)`);
  r.status = 'mdsent'; r.status_changed_at = ts;
  if(SUPABASE_READY && window.sbClient){
    updateInSupabase(id, {status:'mdsent', status_changed_at:ts, status_log:r.status_log});
  }
  // Re-render the page the button was pressed on — this fired from the Overview
  // escalation strip too, where redrawing Reimbursements changed nothing on screen.
  renderPage(CURRENT_PAGE); updateBadges();
  if(typeof showToast==='function') showToast('\u2709 Logged \u2014 moved to Awaiting MD response');
}

function openMdResponse(id){
  const r = DB.find(x=>x.id===id); if(!r) return;
  document.getElementById('mdresp-rid').value = id;
  document.getElementById('mdresp-name').textContent = r.name || '';
  document.getElementById('mdresp-note').value = '';
  document.getElementById('mdresp-overlay').classList.remove('h');
}

function mdResponseOutcome(kind){
  const id = document.getElementById('mdresp-rid').value;
  const r = DB.find(x=>x.id===id); if(!r) return;
  const note = document.getElementById('mdresp-note').value.trim();
  const ts = new Date().toISOString();
  if(!r.status_log) r.status_log = [];
  if(note) r.mscnotes = ((r.mscnotes||'') + (r.mscnotes?' \u00b7 ':'') + 'MD: ' + note).slice(0,900);

  if(kind === 'reimbursed'){
    r.status_log.push(`${ts} | mdsent \u2192 (MD replied \u2014 reimbursed)`);
    if(SUPABASE_READY && window.sbClient) updateInSupabase(id,{status_log:r.status_log, mscnotes:r.mscnotes});
    closeModal('mdresp-overlay');
    markReimbursed(id);                    // hand over to the normal reimbursement flow
    return;
  }
  if(kind === 'rejected'){
    // A refusal ends the claim — it goes to History as a write-off, same as any
    // other closed outcome, so the money shows in the net position.
    r.status_log.push(`${ts} | mdsent \u2192 writeoff (MD replied \u2014 rejected${note?': '+note:''})`);
    r.status = 'writeoff'; r.status_changed_at = ts;
    if(SUPABASE_READY && window.sbClient){
      updateInSupabase(id,{status:'writeoff', status_changed_at:ts, status_log:r.status_log, mscnotes:r.mscnotes});
    }
    closeModal('mdresp-overlay');
    renderPage(CURRENT_PAGE); updateBadges();
    if(typeof showToast==='function') showToast('\u2715 Rejected \u2014 moved to History as a write-off');
    return;
  }
  r.status_log.push(`${ts} | mdsent \u2192 caseopen (MD replied \u2014 back to Sarah${note?': '+note:''})`);
  r.status = 'caseopen'; r.status_changed_at = ts;
  if(SUPABASE_READY && window.sbClient){
    updateInSupabase(id,{status:'caseopen', status_changed_at:ts, status_log:r.status_log, mscnotes:r.mscnotes});
  }
  closeModal('mdresp-overlay');
  renderPage(CURRENT_PAGE); updateBadges();
  if(typeof showToast==='function') showToast('\u21a9 Back with Sarah \u2014 MD decision recorded');
}


const UP_TYPES = {
  fix:     {label:'Bug fixed',   col:'var(--red)',   ico:'\u2715'},
  process: {label:'New process', col:'var(--amber)', ico:'\u2691'},
  change:  {label:'Changed',     col:'var(--blue)',  ico:'\u21bb'},
};


