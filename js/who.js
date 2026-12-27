// ── Who is at this screen ───────────────────────────────────────────────────
// Jack, 2026-08-15: "i wanna know if sarah checks anything in and it tells me —
// as she shouldn't really unless i ask her to". Check-in is Jack's decision at
// the physical unit, so the app has to be able to name who made one. There is no
// login here and adding one would be a bigger change than the problem deserves,
// so this is a per-device setting: this browser is Jack's or it is Sarah's.
// It is a signpost, not a lock — anyone can change it in Settings. That is fine:
// the point is telling Jack what happened, not defending against being lied to.
// An unmarked computer is SARAH'S. Jack's rule: safer that a fresh browser
// cannot check things in than that it silently can. Jack claims his own
// machines once, from the chip in the sidebar — the click saves locally and
// sticks. Nothing ever interrupts anyone to ask.
let AUTH_WHO = '';         // set by a real sign-in, and then nothing else can change it
let WHO_SESSION = null;   // answers first, so the chip works even where storage writes are blocked
function whoAmI() {
  if (AUTH_WHO) return AUTH_WHO;
  if (WHO_SESSION) return WHO_SESSION;
  try { const picked = localStorage.getItem('rmv_who'); if (picked) return picked; } catch(e){}
  return loginWho() || 'sarah';
}
// v11.4: the PrepHub sign-in on this browser already says who is here, and both
// apps share one web address. Only the NAME is read: the sign-in itself is never
// used, changed or sent anywhere. A choice made on the chip still comes first.
function loginWho() {
  try {
    const u = (JSON.parse(localStorage.getItem('bdl-prephub-auth') || 'null') || {}).user;
    if (!u) return '';
    const n = String((u.user_metadata || {}).name || (u.email || '').split('@')[0]).toLowerCase();
    return /^jack/.test(n) ? 'jack' : /^sarah/.test(n) ? 'sarah' : '';
  } catch(e){ return ''; }
}
function setWhoAmI(v) { WHO_SESSION = v; try { localStorage.setItem('rmv_who', v); } catch(e){}
  updateWhoChip(); if (CURRENT_PAGE==='settings') renderSettings(); renderPage(CURRENT_PAGE); }

// The whole identity control: one chip, always visible, never in the way.
function updateWhoChip() {
  const el = document.getElementById('who-chip'); if (!el) return;
  const jack = whoAmI() !== 'sarah';
  el.innerHTML = `<span class="who-dot ${jack?'j':'s'}"></span>
    <span class="nav-label">${AUTH_WHO?(jack?'Jack':'Sarah'):jack?'Jack\u2019s computer':'Sarah\u2019s computer'}</span>`;
  if (AUTH_WHO) { el.title = `Signed in as ${AUTH_EMAIL}`; return; }
  el.title = jack
    ? 'This computer is treated as Jack\u2019s, so it can check removals in. Click to switch to Sarah.'
    : 'This computer is Sarah\u2019s. Checking removals in is Jack\u2019s job, so it is turned off here. Click to switch.';
}
function toggleWho() {
  if (AUTH_WHO) return signedInMenu();
  const jack = whoAmI() !== 'sarah';
  if (jack) {
    appDialog('Mark this computer as Sarah\u2019s?\n\nChecking removals in will be turned off on it \u2014 that stays Jack\u2019s job. Everything else works exactly the same.', {
      tone:'ask', title:'Whose computer is this?', ok:'It is Sarah\u2019s', cancel:'Leave it as Jack\u2019s',
      onClose: yes => { if (yes) setWhoAmI('sarah'); } });
  } else {
    setWhoAmI('jack');
  }
}
function whoLabel() { const w = whoAmI(); return w === 'jack' ? 'Jack' : w === 'sarah' ? 'Sarah' : 'Unknown user'; }
// Check-in belongs to Jack. Used to grey the button so Sarah sees that before
// she presses it, not after.
function canCheckIn() { return whoAmI() !== 'sarah'; }

// STATUS CHANGE --
function changeStatus(id, val, page) {
  const r = DB.find(x=>x.id===id);
  if (r) {
    // Last line of defence. A status that is not a real status belongs to no
    // page, so the record disappears from Active, Reimbursements and History at
    // once, with nothing on screen to say where it went. Refuse it here and no
    // future edit to a status list can strand a claim again.
    if (!ALL_STATUSES.includes(val)) {
      console.warn('Refused unknown status:', val);
      appDialog(`"${val}" is not a status a claim can be in, so nothing has been changed.\n\n`
        + 'If you were trying to say you need something from Jack, use the '
        + '"Waiting on Jack" button on the claim — it keeps the claim visible and tells him what you need.',
        { tone:'stop', title:'Nothing changed' });
      renderPage(CURRENT_PAGE);
      return;
    }
    // THE IRON RULE: nothing reaches the reimbursement flow without a check-in.
    // The dropdown greys these out, but a greyed option is a suggestion, not a
    // rule — the guard belongs at the point the change is made. An MSC approval
    // does not move a claim either; only Jack pressing Check in does.
    // Only ENTERING the flow is blocked. Twelve real claims are already inside it
    // with no check-in date (logged before this rule existed) — blocking movement
    // WITHIN the flow would freeze them mid-claim, which is worse than the hole.
    if (REIMB_STATUSES.includes(val) && !REIMB_STATUSES.includes(r.status) && !r.checking_date) {
      appDialog('This removal has not been checked in yet, so it cannot move to Reimbursements \u2014 not even with the MSC approved.\n\nJack checks the unit in physically, on the Active page. Until he does, it stays where it is.',
        { tone:'stop', title:'Check it in first' });
      renderPage(CURRENT_PAGE);
      return;
    }
    // Reimbursed means the money is in and we know when. Without an amount there
    // is nothing to record, so send it through the proper form instead of taking
    // a status change that would land as a blank in the books.
    if (val === 'reimbursed' && !(Number(r.ramt) > 0)) {
      alert('Before this can be marked reimbursed it needs the amount Amazon paid and the date it landed.\n\nIf the money has not arrived yet, leave it at "Reimbursement pending" — waiting to confirm is the correct place for it.');
      markReimbursed(id);
      return;
    }
    if (val === 'reimbursed' && !r.dreim) r.dreim = new Date().toISOString().split('T')[0];
    const timestamp = new Date().toISOString();
    const oldStatus = r.status;
    const logEntry = `${timestamp} | ${oldStatus} → ${val}`;
    if (!r.status_log) r.status_log = [];
    r.status_log.push(logEntry);
    r.status = val;
    r.status_changed_at = timestamp;

    const updates = {
      status: val,
      status_log: r.status_log,
      status_changed_at: timestamp
    };
    if (val === 'reimbursed' && r.dreim) updates.dreim = r.dreim;

    // Clear reupdate when status moves past MSC denial stage
    // — no point showing overdue reupdate if MSC approved / case open / reimb pending
    const CLEAR_REUPDATE_ON = ['mscapproved','mscreduced','caseopen','reimbpending','reimbursed','escalated','mdsent'];
    if (CLEAR_REUPDATE_ON.includes(val) && r.reupdate) {
      r.reupdate = '';
      updates.reupdate = null;
    }

    if (SUPABASE_READY && window.sbClient) {
      updateInSupabase(id, updates);
    }
  }
  // Redraw what is actually on screen. This knew only Active and Reimbursements,
  // so a status changed in the detail modal opened over the Overview or History
  // updated nothing the eye could see — the same fault as the MD button.
  renderPage(CURRENT_PAGE);
  if (page && page !== CURRENT_PAGE) { if (page==='active') renderActive(); if (page==='reimb') renderReimb(); }
  updateBadges();
}

