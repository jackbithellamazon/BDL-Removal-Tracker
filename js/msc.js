// MSC ATTEMPTS --
// COG is per unit, so a claim is units × per-unit COG. Recalculates as you type
// the unit count, but the amount stays editable for odd cases.
// ── What Amazon has accepted before on this ASIN ─────────────────────────────
// 38 ASINs have both an approval and a denial behind them, and the boundary is
// usually tight — the Garmin Approach S12 went through at £100 and was refused
// eight times at £105. That is eight submissions that never had a chance, each
// one burning an attempt toward the "attempts exceeded" lock. All of it was
// already in msc_attempts and invisible at the moment somebody picks a figure.
function mscAsinStats(r) {
  if (!r || !r.asin) return null;
  const ok = [], no = [];
  DB.forEach(x => {
    if (x.asin !== r.asin || x.id === r.id) return;
    (x.msc_attempts || []).forEach(a => {
      const v = Number(a.approved_amt || a.cog || 0);
      if (!(v > 0)) return;
      if (a.outcome === 'approved' || a.outcome === 'approved-reduced') ok.push(v);
      else if (a.outcome === 'denied' || a.outcome === 'error') no.push(v);
    });
  });
  if (!ok.length && !no.length) return null;
  return {
    acceptedUpTo: ok.length ? Math.max(...ok) : null,
    rejectedFrom: no.length ? Math.min(...no) : null,
    okCount: ok.length,
    noCount: no.length,
    // how many past refusals sit at or below the figure being typed
    refusalsAtOrAbove: v => no.filter(x => x <= v).length
  };
}
// One line under the cost box. Amber only when the figure being typed has
// already been refused on this ASIN — otherwise it just states the history.
function mscAsinHintHtml(r, typed) {
  const st = mscAsinStats(r);
  if (!st) return `<div class="asin-hist none">No past MSC history on this ASIN</div>`;
  const v = Number(typed || 0);
  const warn = st.rejectedFrom != null && v > 0 && v >= st.rejectedFrom;
  const lines = [];
  if (warn) {
    const n = st.refusalsAtOrAbove(v);
    lines.push(`<div class="asin-hist-warn">⚠ ${fmtMoney(v)} has been rejected ${n} time${n!==1?'s':''} on this ASIN</div>`);
  }
  const bits = [];
  if (st.acceptedUpTo != null) bits.push(`Has been accepted up to <b>${fmtMoney(st.acceptedUpTo)}</b>`);
  if (st.rejectedFrom != null) bits.push(`rejected from <b>${fmtMoney(st.rejectedFrom)}</b>`);
  if (!st.acceptedUpTo) bits.push(`never approved on this ASIN`);
  lines.push(`<div class="asin-hist-sub">${bits.join(' · ')} <span class="asin-hist-n">${st.okCount} accepted / ${st.noCount} rejected</span></div>`);
  return `<div class="asin-hist${warn?' is-warn':''}">${lines.join('')}</div>`;
}

// Redrawn as she types, so the warning appears on the figure actually being sent.
function renderAsinHist() {
  const box = document.getElementById('am-asin-hist');
  if (!box) return;
  const rid = (document.getElementById('addmsc-rid')||{}).value;
  const r = DB.find(x => x.id === rid);
  if (!r) { box.innerHTML = ''; return; }
  box.innerHTML = mscAsinHintHtml(r, parseFloat((document.getElementById('am-cog')||{}).value));
}

function recalcMscClaim() {
  const rid = document.getElementById('addmsc-rid').value;
  const r = DB.find(x=>x.id===rid); if(!r) return;
  const per = cogVal(r);
  const units = parseInt(document.getElementById('am-units').value)||1;
  const hint = document.getElementById('am-cog-hint');
  if (per > 0) {
    document.getElementById('am-cog').value = (per * units).toFixed(2);
    if (hint) hint.textContent = `= ${units} × ${fmtMoney(per)}`;
  } else if (hint) {
    hint.textContent = 'no per-unit COG on record';
  }
  renderAsinHist();
}

function openAddMsc(rid, skipRedirect, noShow) {
  if (!skipRedirect) {
    const _r0 = DB.find(x => x.id === rid);
    const _a0 = (_r0 && _r0.msc_attempts) || [];
    const _l0 = _a0.length ? _a0[_a0.length - 1] : null;
    // Waiting outcomes get their answer, not a sibling. Only a denial (or a
    // clean slate) makes the full new-submission form the right tool.
    if (_l0 && ['pending', 'review', 'needsdoc'].includes(_l0.outcome)) {
      openMscUpdateLast(rid);
      return;
    }
  }
  const r = DB.find(x=>x.id===rid); if(!r) return;
  const attempts = r.msc_attempts||[];
  const nextNum = attempts.length + 1;
  const lastDenied = [...attempts].reverse().find(a=>a.outcome==='denied'&&a.cog);
  // Default to the FULL claim value (units x per-unit COG), never a reduced one --
  // pre-filling a lower figure quietly talks us out of money we are owed.

  document.getElementById('addmsc-rid').value = rid;
  document.getElementById('addmsc-idx').value = -1;
  // A fresh submission asks everything; the update path hides these after.
  ['am-date','am-attempt','am-units','am-cog'].forEach(id => {
    const f = document.getElementById(id); if (f && f.closest('.field')) f.closest('.field').style.display = '';
  });
  document.getElementById('addmsc-title').textContent = `Log MSC Submission #${nextNum}`;
  document.getElementById('am-date').value = new Date().toISOString().split('T')[0];
  document.getElementById('am-attempt').value = nextNum;
  // default to the same unit count as the last claim, else 1
  const lastUnits = attempts.length ? (attempts[attempts.length-1].units || 1) : 1;
  document.getElementById('am-units').value = lastUnits;
  const _per = cogVal(r), _hint = document.getElementById('am-cog-hint');
  document.getElementById('am-cog').value = _per>0 ? (_per*lastUnits).toFixed(2) : (r.cog||'');
  if (_hint) {
    _hint.textContent = _per>0 ? `= ${lastUnits} \u00d7 ${fmtMoney(_per)}` : '';
  }
  document.getElementById('am-outcome').value = 'pending';
  document.getElementById('am-denial-date').value = '';
  document.getElementById('am-next-date').value = '';
  document.getElementById('am-note').value = '';
  document.getElementById('am-denial-reason').selectedIndex = 0;
  document.getElementById('am-approved-amt').value = '';
  document.getElementById('am-denial-section').style.display = 'none';
  document.getElementById('am-approved-section').style.display = 'none';

  // Show full COG context
  // One context strip, no contradictions: the product, the full COG, and what
  // happened last time — the old version showed "last tried £34.99" and "No past
  // MSC history" at once, plus a "suggested 20% reduction" caption that broke the
  // never-nudge-a-lower-COG rule.
  const fullCogEl = document.getElementById('am-full-cog-display');
  if (fullCogEl) {
    const lastAtt = attempts[attempts.length-1];
    const lastBit = lastAtt
      ? `Attempt #${nextNum} \u00b7 last tried ${fmtMoney(lastAtt.cog||0)} \u2014 ${({'pending':'under review','review':'under review','approved':'approved','approved-reduced':'approved reduced','denied':'denied','error':'not accepted'})[lastAtt.outcome]||lastAtt.outcome}${lastAtt.denial_date?` on ${fmtDate(lastAtt.denial_date)}`:''}`
      : 'First submission on this claim';
    fullCogEl.innerHTML = r.cog
      ? `<div style="background:var(--bg3);border:1px solid var(--border2);border-radius:6px;padding:8px 12px;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:10px">
          <span style="font-size:11px;color:var(--text3);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.name||'')}<br><span style="color:var(--text2)">${lastBit}</span></span>
          <span style="font-size:14px;font-weight:800;color:var(--amber);flex-shrink:0" title="Full COG on record — the figure to claim">${fmtMoney(r.cog)}</span>
        </div>`
      : `<div style="font-size:11px;color:var(--red);margin-bottom:8px">\u26a0 No COG on record \u2014 add COG to the removal first, it is the amount being claimed</div>`;
  }

  renderAsinHist();   // draw the ASIN history for the figure already prefilled
  if (!noShow) document.getElementById('addmsc-overlay').classList.remove('h');
}

// "Documentation required" is answered on the SAME attempt — Amazon looks at
// the invoice and approves or denies what was already submitted. This opens the
// normal modal but pointed at the existing attempt, so Save updates it in place
// instead of minting attempt #2 for something that was submitted once.
function openMscUpdateLast(rid) {
  const r = DB.find(x => x.id === rid); if (!r) return;
  const att = r.msc_attempts || [];
  if (!att.length) { openAddMsc(rid, true); return; }
  // Build the slim version fully BEFORE showing it — opening the big form and
  // then hiding half of it was the visible glitch.
  openAddMsc(rid, true, true);
  const idx = att.length - 1, a = att[idx];
  document.getElementById('addmsc-idx').value = idx;
  const _why = document.getElementById('am-denial-reason');
  if (a.denial_reason) _why.value = a.denial_reason; else _why.selectedIndex = 0;
  document.getElementById('addmsc-title').textContent = `What did Amazon say?`;
  document.getElementById('am-attempt').value = a.num || idx + 1;
  if (a.date) document.getElementById('am-date').value = a.date;
  if (a.units) document.getElementById('am-units').value = a.units;
  if (a.cog)  document.getElementById('am-cog').value = a.cog;
  if (a.outcome) { document.getElementById('am-outcome').value = a.outcome; onMscOutcomeChange(); }
  // Everything already submitted is a fact, not a question — one line, not four
  // boxes. The only live control is the answer.
  ['am-date','am-attempt','am-units','am-cog'].forEach(id => {
    const f = document.getElementById(id); if (f && f.closest('.field')) f.closest('.field').style.display = 'none';
  });
  const strip = document.getElementById('am-full-cog-display');
  if (strip) strip.innerHTML = `<div style="background:var(--bg3);border:1px solid var(--border2);border-radius:6px;padding:8px 12px;margin-bottom:12px;font-size:11.5px;color:var(--text2)">
    Attempt #${a.num || idx + 1} \u00b7 ${fmtMoney(a.cog || 0)} submitted ${a.date ? fmtDate(a.date) : ''} \u2014 only the answer changes.</div>`;
  document.getElementById('addmsc-overlay').classList.remove('h');
  setTimeout(() => { const o = document.getElementById('am-outcome'); if (o) o.focus(); }, 60);
}

function onMscOutcomeChange() {
  const outcome = document.getElementById('am-outcome').value;
  const isDenied = outcome==='denied'||outcome==='error';
  document.getElementById('am-denial-section').style.display = isDenied ? 'block' : 'none';
  const _appSec = document.getElementById('am-approved-section');
  const _showApp = outcome==='approved'||outcome==='approved-reduced';
  _appSec.style.display = _showApp ? 'block' : 'none';
  if (_showApp) {
    // The submitted figure IS the agreed figure until Amazon says otherwise —
    // typed in for her, correctable when they came back lower.
    const amtEl = document.getElementById('am-approved-amt');
    if (amtEl && !amtEl.value) amtEl.value = document.getElementById('am-cog').value || '';
  }
  // The whole reason for the loop: this appeared silently below the fold.
  if (_showApp && outcome==='approved-reduced') {
    const f = document.getElementById('am-approved-amt');
    if (f) { setTimeout(() => { try { f.scrollIntoView({block:'center', behavior:'smooth'}); f.focus(); } catch(e){} }, 30); }
  }
  // Auto-fill denial date to today if not already set
  if (isDenied) {
    const denialInput = document.getElementById('am-denial-date');
    if (!denialInput.value) {
      denialInput.value = new Date().toISOString().split('T')[0];
      onMscDenialDateChange(); // trigger 30-day auto-calc immediately
    }
  }
  // Say what the form is going to do, so nothing has to be discovered by pressing
  // Save and being told off. This is the line that removes the guesswork.
  const hint = document.getElementById('am-outcome-hint');
  if (hint) {
    hint.textContent =
      outcome === 'approved'         ? 'Nothing else needed \u2014 press Save and the claim moves to \u201cAmazon agreed it\u201d.'
    : outcome === 'approved-reduced' ? 'One thing left: the amount they agreed, in the box that just appeared.'
    : outcome === 'denied'           ? 'The rejection date is filled in as today and the 30-day wait is worked out from it \u2014 change the date only if Amazon\u2019s differs.'
    : outcome === 'error'            ? 'Attempts are used up. Put the date Amazon said so, and the wait is counted from there.'
    :                                  'Nothing else needed \u2014 press Save and check back in a few days.';
    hint.style.color = outcome === 'approved-reduced' ? 'var(--c-amber)' : 'var(--text3)';
  }
}

function onMscDenialDateChange() {
  const denialDate = document.getElementById('am-denial-date').value;
  if (denialDate) {
    const nextDate = new Date(denialDate);
    nextDate.setDate(nextDate.getDate() + (SETTINGS.mscWaitDays||30));
    document.getElementById('am-next-date').value = nextDate.toISOString().split('T')[0];
  }
}

// Which denial it is decides whether the claim is parked or can go straight back
// in, so the reason is asked for rather than assumed.
function onMscDenialReasonChange(){
  const sel = document.getElementById('am-denial-reason');
  const hint = document.getElementById('am-denial-reason-hint');
  const nextWrap = document.getElementById('am-next-date');
  if(!sel || !hint) return;
  const locked = sel.value === 'attempts';
  hint.style.color = locked ? 'var(--amber)' : 'var(--c-green)';
  hint.textContent = locked
    ? `Attempts are used up \u2014 a ${SETTINGS.mscWaitDays||30}-day wait starts from the denial date.`
    : sel.value === 'policy'
      ? 'You can resubmit straight away with a different figure \u2014 no wait.'
      : 'Treated as resubmittable now unless you say otherwise.';
  if(nextWrap) nextWrap.closest('.field').style.opacity = locked ? '1' : '.45';
  const box = document.querySelector('#am-denial-section [style*="30-day wait"]');
  if(box) box.style.display = locked ? '' : 'none';
}

function saveMscAttempt() {
  const rid = document.getElementById('addmsc-rid').value;
  const r = DB.find(x=>x.id===rid); if(!r) return;
  if(!r.msc_attempts) r.msc_attempts = [];

  // let, not const — the approved figure can reclassify full vs reduced below.
  let outcome = document.getElementById('am-outcome').value;
  const denialDate = document.getElementById('am-denial-date').value;
  const nextDate = document.getElementById('am-next-date').value;
  const cogVal = parseFloat(document.getElementById('am-cog').value)||0;
  const approvedAmt = parseFloat(document.getElementById('am-approved-amt').value)||0;
  const subDate = document.getElementById('am-date').value;

  // An attempt with pieces missing is worse than no attempt: the ladder shows
  // "No amount", the 30-day clock has nothing to count from, and somebody has to
  // go back to Seller Central to find what was already in front of them.
  // Put the cursor IN the field being complained about, and bring it on screen —
  // a warning about a box you cannot see is how the save/warn/save loop happened.
  const bad = (msg, id) => {
    const e = document.getElementById(id);
    if (e) { try { e.scrollIntoView({block:'center'}); } catch(err){} e.focus();
      e.style.borderColor='var(--red)'; e.style.boxShadow='0 0 0 3px color-mix(in srgb,var(--red) 25%,transparent)';
      setTimeout(()=>{ e.style.borderColor=''; e.style.boxShadow=''; }, 3000); }
    alert(msg);
  };
  if (!subDate) { bad('MSC submitted on is required \u2014 the 60-day window and any wait are both counted from it.', 'am-date'); return; }
  if (!(cogVal > 0)) { bad('COG Submitted is required \u2014 it is the amount being claimed. Without it the claim shows no value anywhere.', 'am-cog'); return; }
  if ((outcome==='denied' || outcome==='error') && !denialDate) {
    bad('Rejection date is required on a denied or not-accepted attempt \u2014 the ' + (SETTINGS.mscWaitDays||30) + '-day wait is worked out from it, and without it this claim will never come back into the queue.', 'am-denial-date'); return;
  }
  if (outcome==='approved-reduced' && !(approvedAmt > 0)) {
    bad('Amount Amazon agreed is required on a reduced approval \u2014 it is what the shortfall is measured against.', 'am-approved-amt'); return;
  }
  // The figure decides full-vs-reduced — she should not have to also pick the
  // matching dropdown. £9 agreed on £9 submitted is a full approval whatever
  // the dropdown said; £7 on £9 is reduced whatever the dropdown said.
  if ((outcome === 'approved' || outcome === 'approved-reduced') && approvedAmt > 0 && cogVal > 0) {
    const fixedOutcome = approvedAmt >= cogVal - 0.004 ? 'approved' : 'approved-reduced';
    if (fixedOutcome !== outcome) {
      outcome = fixedOutcome;
      flashSaved(fixedOutcome === 'approved'
        ? 'Full amount agreed \u2014 recorded as approved in full'
        : `${fmtMoney(approvedAmt)} of ${fmtMoney(cogVal)} \u2014 recorded as approved at a reduced figure`);
    }
  }

  const unitsVal = parseInt(document.getElementById('am-units').value)||1;

  const denialReason = document.getElementById('am-denial-reason') ? document.getElementById('am-denial-reason').value : '';

  const attempt = {
    num:     parseInt(document.getElementById('am-attempt').value)||r.msc_attempts.length+1,
    date:    document.getElementById('am-date').value,
    units:   unitsVal,          // how many damaged units this claim covers
    cog:     cogVal||undefined, // total submitted = units × per-unit COG
    outcome: outcome,
    denial_date: denialDate||undefined,
    next_date:   nextDate||undefined,
    denial_reason: outcome === 'denied' ? (denialReason || undefined) : undefined,
    approved_amt: approvedAmt||undefined,
    note:    document.getElementById('am-note').value.trim(),
  };

  const idx = parseInt(document.getElementById('addmsc-idx').value);
  if (idx >= 0) {
    r.msc_attempts[idx] = attempt;
  } else {
    r.msc_attempts.push(attempt);
  }

  // Build updates object — declared here so all branches can use it
  const updates = { msc_attempts: r.msc_attempts };

  // Auto-set reupdate to denial + 30 days
  if (nextDate) {
    r.reupdate = nextDate;
    updates.reupdate = nextDate;
  }
  // Save denial date
  if (denialDate) {
    r.dmsc_checked = denialDate;
    updates.dmsc_checked = denialDate;
  }
  // Auto-set status based on outcome — BUT only if item is already in the reimbursement flow
  // Never auto-change status if item is still in transit or arrived (Jack checks those in)
  const canAutoStatus = REIMB_STATUSES.includes(r.status);

  let _stLogged = false;
  const _logMove = to => { const ts = new Date().toISOString();
    if (!r.status_log) r.status_log = [];
    r.status_log.push(`${ts} | ${r.status} \u2192 ${to} (MSC ${outcome})`);
    _stLogged = true; updates.status_log = r.status_log; };
  // Auto-set status to mscdenied
  if (outcome === 'denied' && r.status !== 'mscdenied' && canAutoStatus) {
    _logMove('mscdenied');
    r.status = 'mscdenied';
    r.status_changed_at = new Date().toISOString();
    updates.status = 'mscdenied';
    updates.status_changed_at = r.status_changed_at;
  }
  // Auto-set status to mscapproved/mscreduced
  if ((outcome === 'approved' || outcome === 'approved-reduced') && !['mscapproved','mscreduced'].includes(r.status) && canAutoStatus) {
    _logMove(outcome === 'approved-reduced' ? 'mscreduced' : 'mscapproved');
    r.status = outcome === 'approved-reduced' ? 'mscreduced' : 'mscapproved';
    r.status_changed_at = new Date().toISOString();
    updates.status = r.status;
    updates.status_changed_at = r.status_changed_at;
    // Clear reupdate — no longer needed once MSC is approved
    r.reupdate = '';
    updates.reupdate = null;
  }
  // Auto-set status to mscreview when submitted/pending — only if already in reimb flow
  if ((outcome === 'pending' || outcome === 'review') && canAutoStatus && r.status !== 'mscreview') {
    _logMove('mscreview');
    r.status = 'mscreview';
    r.status_changed_at = new Date().toISOString();
    updates.status = 'mscreview';
    updates.status_changed_at = r.status_changed_at;
  }

  // The attempt itself is work even when the status did not move — a re-logged
  // result or an attempt on an item still in transit was leaving no trace at all.
  if (!_stLogged) {
    if (!r.status_log) r.status_log = [];
    r.status_log.push(`${new Date().toISOString()} | msc \u00b7 attempt #${attempt.num} logged \u2014 ${outcome}${attempt.cog?' '+fmtMoney(attempt.cog):''}`);
    if (r.status_log.length > MAX_LOG) r.status_log = r.status_log.slice(-MAX_LOG);
    updates.status_log = r.status_log;
  }

  if (SUPABASE_READY && window.sbClient) {
    updateInSupabase(rid, updates);
  }

  closeModal('addmsc-overlay');
  renderDetailMsc(rid);
  renderPage(CURRENT_PAGE);
}

function removeMscAttempt(rid, idx) {
  const r = DB.find(x=>x.id===rid); if(!r||!r.msc_attempts) return;
  r.msc_attempts.splice(idx, 1);
  if (SUPABASE_READY && window.sbClient) updateInSupabase(rid, { msc_attempts: r.msc_attempts });
  renderDetailMsc(rid);
}

function renderDetailMsc(id) {
  const r = DB.find(x=>x.id===id); if(!r) return;
  const el = document.getElementById(`dm-msc-${id}`); if(!el) return;
  const attempts = r.msc_attempts||[];

  if(!attempts.length){
    el.innerHTML=`<div style="font-size:12px;color:var(--text3);padding:8px 0">No MSC submissions logged yet.</div>`;
    return;
  }

  const OUTCOME_STYLE = {
    'pending':          {col:'var(--cyan)',   label:'⏳ Submitted / Pending'},
    'review':           {col:'var(--blue)',   label:'⏳ Under review'},
    'approved':         {col:'var(--green)',  label:'✓ Approved (full)'},
    'approved-reduced': {col:'var(--amber)',  label:'✓ Approved (reduced)'},
    'denied':           {col:'var(--red)',    label:'✗ Denied'},
    'error':            {col:'var(--red)',    label:'⚠ Error / Too many attempts'},
  };

  // Calculate next due date
  const lastDenied = [...attempts].reverse().find(a=>a.outcome==='denied'&&a.next_date);
  const nextDue = lastDenied?.next_date;
  const today = new Date().toISOString().split('T')[0];

  let summaryHtml = '';
  if (nextDue) {
    const daysLeft = Math.ceil((new Date(nextDue)-new Date())/86400000);
    const col = daysLeft < 0 ? 'var(--red)' : daysLeft<=7 ? 'var(--amber)' : 'var(--green)';
    summaryHtml = `<div style="background:var(--bg3);border:1px solid var(--border2);border-radius:6px;padding:8px 12px;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between">
      <span style="font-size:11px;color:var(--text2)">Attempt ${attempts.length+1} due:</span>
      <span style="font-size:12px;font-weight:700;color:${col}">${daysLeft<0?`${Math.abs(daysLeft)}d overdue`:daysLeft===0?'Today':daysLeft+'d'} — ${fmtDate(nextDue)}</span>
    </div>`;
  }

  el.innerHTML = summaryHtml + `<div style="position:relative;padding-left:20px">
    <div style="position:absolute;left:7px;top:0;bottom:0;width:2px;background:var(--border2);border-radius:2px"></div>
    ${attempts.map((a,i)=>{
      const os = OUTCOME_STYLE[a.outcome||'pending']||{col:'var(--text3)',label:a.outcome};
      return `<div style="position:relative;margin-bottom:10px;padding:8px 10px;background:var(--bg3);border:1px solid var(--border);border-radius:6px">
        <div style="position:absolute;left:-17px;top:12px;width:10px;height:10px;border-radius:50%;background:${os.col};border:2px solid var(--bg)"></div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap">
          <span style="font-size:10px;font-weight:700;background:var(--bg4);color:var(--text2);padding:2px 6px;border-radius:4px">Attempt #${a.num||i+1}</span>
          <span style="font-size:11px;font-weight:700;color:${os.col}">${os.label}</span>
          <span style="font-size:10px;color:var(--text3);margin-left:auto">${fmtDate(a.date)}</span>
          <button onclick="removeMscAttempt('${id}',${i})" class="iconbtn" style="font-size:14px" title="Remove">×</button>
        </div>
        ${a.cog?`<div style="font-size:11px;color:var(--amber)">COG submitted: ${fmtMoney(a.cog)}${a.units?` <span style="color:var(--text3)">(${a.units} unit${a.units!==1?'s':''}${a.units>1?` × ${fmtMoney(a.cog/a.units)}`:''})</span>`:''}${a.approved_amt?` · Approved: ${fmtMoney(a.approved_amt)}`:''}</div>`:''}
        ${a.denial_date?`<div style="font-size:10px;color:var(--red);margin-top:2px">Denied: ${fmtDate(a.denial_date)} · Next submit: <strong>${fmtDate(a.next_date)}</strong></div>`:''}
        ${a.note?`<div style="font-size:11px;color:var(--text2);margin-top:4px">${a.note}</div>`:''}
      </div>`;
    }).join('')}
  </div>`;
}


function openAddCase(rid) {
  // The MSC is meant to go in before the removal is even added. If nothing is on
  // record, say so before a case is raised — it may genuinely be accepted already
  // and just not logged, so this asks rather than blocks.
  const _r = DB.find(x=>x.id===rid);
  if (_r && !(_r.msc_attempts||[]).length) {
    const go = confirm('No MSC is recorded against this claim.\n\nThe MSC should be submitted before a case is opened — it may already be accepted in Amazon and just not logged here.\n\nCheck the MSC tool first. Carry on and open the case anyway?');
    if (!go) { openAddMsc(rid); return; }
  }
  document.getElementById('addcase-rid').value = rid;
  document.getElementById('ac-date').value = new Date().toISOString().split('T')[0];
  document.getElementById('ac-caseid').value='';
  document.getElementById('ac-outcome').value='review';
  document.getElementById('ac-type').value='msc';
  document.getElementById('ac-note').value='';
  document.getElementById('ac-cog-submitted').value='';
  document.getElementById('addcase-overlay').classList.remove('h');
}

// The Type dropdown in the case/MSC attempt modal called this, but it was never
// written — changing Type threw a ReferenceError. It now tailors the Case ID field
// to the type chosen, which is what the handler was clearly meant to do.
function updateCaseTypeUI(){
  const type = document.getElementById('ac-type')?.value;
  const idField = document.getElementById('ac-caseid');
  if(!idField) return;
  const wrap = idField.closest('.field');
  const label = wrap ? wrap.querySelector('label') : null;
  const needsCase = (type === 'case' || type === 'escalation');
  if(label) label.textContent = needsCase ? 'Amazon Case ID *' : 'Amazon Case ID (optional)';
  idField.placeholder = needsCase ? 'e.g. 12261286012' : 'Not needed for MSC submissions';
}

function saveAddCase() {
  const rid = document.getElementById('addcase-rid').value;
  const r = DB.find(x=>x.id===rid); if(!r) return;
  if(!r.cases) r.cases=[];
  const cogSub = parseFloat(document.getElementById('ac-cog-submitted').value)||0;
  const _cid = document.getElementById('ac-caseid').value.trim();
  if (_cid) {
    // An ID means a real case — one funnel for every door: dedupe + status flip.
    caseIdLanded(r, _cid, {
      date:    document.getElementById('ac-date').value,
      type:    document.getElementById('ac-type').value,
      outcome: document.getElementById('ac-outcome').value,
      note:    document.getElementById('ac-note').value.trim(),
    });
    closeModal('addcase-overlay');
    renderDetailCases(rid);
    return;
  }
  r.cases.push({
    date:    document.getElementById('ac-date').value,
    type:    document.getElementById('ac-type').value,
    id:      '',
    outcome: document.getElementById('ac-outcome').value,
    cog:     cogSub||undefined,
    note:    document.getElementById('ac-note').value.trim(),
  });
  if (SUPABASE_READY && window.sbClient) {
    updateInSupabase(rid, { cases: r.cases });
  }
  closeModal('addcase-overlay');
  renderDetailCases(rid);
  renderPage(CURRENT_PAGE);
}

