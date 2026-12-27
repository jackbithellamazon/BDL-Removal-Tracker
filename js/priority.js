// ── THE ONE PRIORITY LADDER ─────────────────────────────────────────────────
// Jack: "whatever the action centre is — like what's important and needs doing
// asap, that was the whole point of the action centre."
//
// So there is now exactly ONE definition of how urgent a claim is, and both the
// action centre and the Reimbursements page read it. Before this, the queue
// bands, the big workload number and the money figure were each assembled from
// their own hand-picked lists, which is how the tile could say 40 while the list
// under it held 63 and priced the day at a quarter of the real total.
//
// A rank is a property of the RECORD, so a claim cannot sit in two bands, and
// nothing can be counted in one place and missing from another.
//
// Ranks 1-9 are work. 10 and 11 are watch-only and never count as a job.
const ACTION_BANDS = [
  {k:0,  label:'Last chance \u2014 margin gone', sub:'Your safety buffer has run out. These are still claimable, but only for a few more days',
   color:'var(--red)',      icon:'flame',  fallback:'Your buffer has gone on this one. Amazon will still take it for a few more days \u2014 claim it today.'},
  {k:1,  label:'About to be lost',        sub:'10 days or fewer before the 60-day window shuts \u2014 this outranks everything else',
   color:'var(--red)',      icon:'warn',   fallback:'The 60-day window is nearly up on this one — claim it now or it is gone.'},
  {k:2,  label:'Amazon agreed it — claim it', sub:'The MSC is approved. One Seller Support case and the money is on its way',
   color:'var(--green)',    icon:'coin',   fallback:'Amazon has already agreed this. Open a Seller Support case and claim it.'},
  {k:3,  label:'Confirm the money landed', sub:'Check Seller Central, put in the amount and the date, and it is closed',
   color:'var(--c-cyan)',   icon:'coin',   fallback:'Check whether Amazon has paid this, then put in the amount and the date.'},
  {k:4,  label:'Late — overdue with Amazon', sub:'Past the date it should have been pushed, or past the answer Amazon owes us',
   color:'var(--c-amber)',  icon:'clock',  fallback:'This is past its date — check it or re-push it today.'},
  {k:5,  label:'Blocked — needs an invoice', sub:'Amazon will not look at it until the supplier invoice is on the case',
   color:'var(--purple)',   icon:'doc',    fallback:'Paste the supplier invoice Drive link — Amazon will not progress it without one.'},
  {k:6,  label:'Chase Amazon — case gone quiet', sub:'No reply past the limit. Snooze it if it is worth waiting on',
   color:'var(--c-cyan)',   icon:'clock',  fallback:'Nothing has been logged against this case for a while — check it or chase it.'},
  {k:7,  label:'Not started',             sub:'Check Discord for photos, LPN and damage notes, then submit the MSC',
   color:'var(--c-purple)', icon:'chat',   fallback:'Check Discord for the photos and notes, then start the MSC.'},
  {k:8,  label:'No MSC submitted yet',    sub:'Logged as a removal but nothing has ever been claimed — the clock has not started',
   color:'var(--purple)',   icon:'warn',   fallback:'No MSC has ever been submitted on this. Submit it, or mark it not eligible.'},
  {k:9,  label:'Window shut — decide what to do', sub:'Past 60 days. Not urgent any more, but it needs clearing off the board',
   color:'var(--text3)',    icon:'warn',   fallback:'The 60-day window has already shut on this. Escalate it or write it off.'},
  {k:10, label:'Waiting on Amazon',       sub:'Inside the normal reply time — monitor only, nothing to do',
   color:'var(--blue)',     icon:'search', fallback:'With Amazon and inside the normal reply time. Nothing to do yet.'},
  {k:11, label:'Locked — nothing you can do', sub:'Inside a 30-day MSC wait. Each one comes back on its own date',
   color:'var(--text3)',    icon:'clock',  fallback:'Inside the 30-day wait. It comes back on its own date.'},
  {k:12, label:'Done for now — back later', sub:'Actioned today or snoozed. Each one returns on its own date with its priority worked out again',
   color:'var(--text3)',    icon:'clock',  fallback:'This has been dealt with for now. It comes back when it is due.'},
];
const ACTION_WORK_MAX = 9;          // 10, 11 and 12 are watch-only

// ── THE PRIORITY ENGINE (Jack's spec, 17 Aug 2026) ──────────────────────────
// ONE calculation, shared by the Overview action queue and the Reimbursements
// "Order of action" sort, so a claim sits in the same place wherever it is
// looked at. It answers one question, and it is not "what is oldest" or "what
// is worth most": WHAT SHOULD I ACTUALLY WORK ON NEXT?
//
//   1. Can it be actioned right now?          -> those come first
//   2. Has it been actioned today, or snoozed? -> out of the way until it is due
//   3. Among things you CAN action:  claim danger first, then value
//   4. Among things you CANNOT:      soonest to become actionable, then value
//
// The one override: a claim inside DANGER_DAYS of the 60-day cutoff outranks
// everything, including its own snooze — losing the claim is the only thing
// worse than being interrupted.
const DANGER_DAYS  = 10;   // 10 days or fewer of the 60-day window left
const HIGH_VALUE   = 50;   // "HIGH VALUE" chip
const VHIGH_VALUE  = 100;  // "VERY HIGH VALUE" chip

function claimValue(r) { return cogVal(r) * qtyOf(r); }

// Days in the current stage. status_changed_at is the truth — but 5 legacy
// records have never moved since that stamp existed, and with a bare null they
// can never age into a chase band: they would sit at the bottom for ever
// without once asking to be chased. Fall back to the best date we do hold.
function stageAge(r) {
  const d = r && (r.status_changed_at || r.checking_date || r.darr || r.dsub);
  if (!d) return null;
  const t = new Date(d);
  if (isNaN(t)) return null;
  return Math.floor((Date.now() - t) / 86400000);
}
function valueBandOf(r) {
  const v = claimValue(r);
  return v >= VHIGH_VALUE ? 'vhigh' : v >= HIGH_VALUE ? 'high' : null;
}
// Days left on AMAZON'S clock, not the internal buffer. deadline60() counts to
// base+55 (a deliberate margin behind the amber warnings); the danger band has
// to use the real cutoff or "10 days left" actually means 15.
function hardDaysLeft(r) {
  if (!r || HIST_STATUSES.includes(r.status)) return null;
  const base = deadlineBase(r); if (!base) return null;
  const d = new Date(base); d.setDate(d.getDate() + (SETTINGS.hardDeadlineDays || 60));
  return Math.ceil((d - new Date()) / 86400000);
}
// The single source of truth for "how long have we got". Every badge, bar,
// band and sort reads this and nothing computes its own days again.
//   green      16+ buffer days
//   amber      11-15 buffer days
//   red        1-10 buffer days     <- the danger band
//   lastchance buffer gone, Amazon still open  <- counts down REAL days
//   shut       past Amazon's 60
function deadlineState(r) {
  if (!r || HIST_STATUSES.includes(r.status)) return null;
  const base = deadlineBase(r); if (!base) return null;
  const buffer = deadline60(r);          // base + internalDeadlineDays (55)
  const amazon = hardDaysLeft(r);        // base + hardDeadlineDays (60)
  if (amazon === null) return null;
  let state;
  if (amazon <= 0)      state = 'shut';
  else if (buffer <= 0) state = 'lastchance';
  else if (buffer <= DANGER_DAYS) state = 'red';
  else if (buffer <= 15) state = 'amber';
  else state = 'green';
  return { buffer, amazon, state,
    // What a human reads. Never a negative number.
    headline: state === 'shut'       ? 'WINDOW SHUT'
            : state === 'lastchance' ? `${amazon}d with Amazon`
            : `${buffer}d left`,
    sub: state === 'shut'       ? 'past Amazon\u2019s 60 days'
       : state === 'lastchance' ? 'buffer gone \u2014 still claimable'
       : `Amazon ${amazon}d`,
    colour: state === 'shut' ? 'var(--text3)'
          : (state === 'lastchance' || state === 'red') ? 'var(--red)'
          : state === 'amber' ? 'var(--c-amber)' : 'var(--c-green)' };
}
// Sort key: the fewer real days left, the more urgent. Last chance always
// beats red because it has no margin left at all.
function deadlineUrgency(r) {
  const d = deadlineState(r);
  if (!d || d.state === 'shut') return 9999;
  return d.state === 'lastchance' ? d.amazon - 100 : d.buffer;
}

function inDanger(r) {
  const d = deadlineState(r);
  return !!d && (d.state === 'red' || d.state === 'lastchance');
}
function inLastChance(r) {
  const d = deadlineState(r);
  return !!d && d.state === 'lastchance';
}

// Snooze lives in status_log, not in a new column — the Supabase project is
// shared with 50+ apps and an unknown column is silently dropped by the
// schema-driven writer. The trail is already the audit record, so the snooze
// travels with it to every machine for free.
// {since, text} while a claim is blocked on Jack, else null. Scanned backwards
// so a "cleared" always beats an older raise.
function needsJack(r) {
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    const l = String(log[i]);
    if (l.indexOf('| needs jack cleared') > -1) return null;
    // Matches both shapes: the old "ts | needs jack \u00b7 text" and the new
    // "ts | from \u2192 needsjack | needs jack \u00b7 text | by X".
    const m = l.match(/^(\S+)\s*\|.*?needs jack \u00b7 ([\s\S]*)$/);
    if (m) return { since: m[1], text: (m[2] || '').replace(/\s*\|\s*by .+$/, '').trim() };
  }
  // The status alone is enough to say a claim is waiting on Jack. A record put
  // here by hand from the dropdown has no ask written against it, and must still
  // show up rather than sit in the status with nothing acknowledging it.
  if (r && r.status === 'needsjack') return { since: r.status_changed_at || '', text: '' };
  return null;
}
function jackWaitDays(r) {
  const n = needsJack(r);
  if (!n) return null;
  const t = new Date(n.since);
  return isNaN(t) ? null : Math.floor((Date.now() - t) / 86400000);
}
// The ask now MOVES the claim to the needsjack status, and writes the stage it
// came from into the same line so releasing it can put it back exactly there.
// Before this, the flag left the status alone \u2014 which read fine on the card but
// meant the board still counted the claim as Sarah's work when it was not.
function flagForJack(id, text) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const t = String(text || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 240);
  if (!t) return;
  if (!r.status_log) r.status_log = [];
  const from = r.status;
  const now = new Date().toISOString();
  // Already waiting on Jack \u2014 this is an edit of the ask, so the stage it came
  // from must not be overwritten with 'needsjack' itself.
  const move = from !== 'needsjack';
  r.status_log.push(`${now} | ${move ? from + ' \u2192 needsjack | ' : ''}needs jack \u00b7 ${t} | by ${whoLabel()}`);
  const upd = { status_log: r.status_log };
  if (move) { r.status = 'needsjack'; r.status_changed_at = now;
    upd.status = r.status; upd.status_changed_at = now; }
  if (SUPABASE_READY && window.sbClient) updateInSupabase(id, upd);
  renderPage(CURRENT_PAGE); updateBadges();
  flashSaved(move ? 'Waiting on Jack \u2014 off your list until he answers' : 'Updated what you asked Jack for');
}

// The stage the claim was at when it was handed over, so it can go back there.
function jackPriorStatus(r) {
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    const l = String(log[i]);
    if (l.indexOf('| needs jack cleared') > -1) return null;
    const m = l.match(/\|\s*(\S+)\s*\u2192\s*needsjack\s*\|/);
    if (m && ALL_STATUSES.includes(m[1])) return m[1];
    // Deliberately walks PAST ask-only lines. Editing what was asked for writes
    // another "needs jack \u00b7" line, and stopping at it lost the stage the claim
    // came from \u2014 which stranded the claim on release, the exact bug this is
    // fixing. "needs jack cleared" above ends the walk, so any transition found
    // here belongs to the wait currently in progress.
  }
  return null;   // flagged before this was a status \u2014 nothing to restore
}

function clearJackFlag(id) {
  const r = DB.find(x => x.id === id); if (!r) return;
  if (!r.status_log) r.status_log = [];
  const back = jackPriorStatus(r);
  const now = new Date().toISOString();
  // Only move it if it is actually sitting in needsjack. A flag raised before
  // this became a status left the claim where it was, and it must stay there.
  const move = r.status === 'needsjack' && back;
  r.status_log.push(`${now} | ${move ? 'needsjack \u2192 ' + back + ' | ' : ''}needs jack cleared | by ${whoLabel()}`);
  const upd = { status_log: r.status_log };
  if (move) { r.status = back; r.status_changed_at = now;
    upd.status = back; upd.status_changed_at = now; }
  if (SUPABASE_READY && window.sbClient) updateInSupabase(id, upd);
  renderPage(CURRENT_PAGE); updateBadges();
  flashSaved(move ? `Cleared \u2014 back to ${SL[back] || back}` : 'Cleared \u2014 back on your list');
}
function askJackFor(id) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const cur = needsJack(r);
  appDialog('What do you need from Jack on this one? Write it how you would say it \u2014 he sees exactly this.\n\nThe claim does not move. It stays where it is and keeps its deadline.', {
    tone:'ask', title:(r.name||'').slice(0,52), ok:'Ask Jack', cancel:'Cancel',
    onClose: yes => {
      if (!yes) return;
      const el = document.getElementById('askjack-in');
      flagForJack(id, el ? el.value : '');
    }
  });
  const msg = document.querySelector('.dlg-msg');
  if (msg) msg.insertAdjacentHTML('afterend',
    `<textarea id="askjack-in" class="dlg-pick" style="min-height:64px;resize:vertical;font-family:var(--font)"
       placeholder="e.g. photos do not show the cracked housing \u2014 can you take one of the underside?">${cur?esc(cur.text):''}</textarea>`);
  setTimeout(()=>{ const el=document.getElementById('askjack-in'); if(el){el.focus();el.select&&el.select();} }, 60);
}

function snoozedUntil(r) {
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    const l = String(log[i]);
    if (l.indexOf('| snooze cleared') > -1) return null;
    const m = l.match(/\| snoozed until (\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    }
  // Older case-level snoozes, written before the generic one existed.
  return caseSnoozedUntil(r);
}
function isSnoozed(r) {
  const u = snoozedUntil(r);
  return !!(u && u > new Date().toISOString().slice(0,10));
}

// Jack, 29 Aug: "if stuff has been snoozed can we get a snoozed on x day, got x
// days left of being snoozed."
//
// "Back on the 31st" makes you work out the countdown yourself every time you
// read it, and it never says how long it was put down for in the first place —
// so a claim snoozed three times running looks the same as one snoozed once.
// The log already holds both: the line's own timestamp is the day it was set.
function snoozeInfo(r) {
  const until = snoozedUntil(r);
  if (!until) return null;
  const today = new Date().toISOString().slice(0,10);
  if (until <= today) return null;                       // it has already come back
  let since = null, by = null;
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    // The actor is only on lines written from 3 Sep on. Older snoozes have no
    // name and must stay nameless rather than be attributed to a guess.
    const m = String(log[i]).match(/^(\S+)\s*\|\s*(?:snoozed until|case chase snoozed to) \S+(?:\s*\|\s*by (.+))?$/);
    if (m) { since = String(m[1]).slice(0,10); by = (m[2]||'').trim() || null; break; }
  }
  const day = s => { const d = new Date(s + 'T00:00:00'); return isNaN(d) ? null : d; };
  const dTo = day(until), dFrom = since ? day(since) : null, dNow = day(today);
  const daysLeft  = dTo && dNow ? Math.max(0, Math.round((dTo - dNow)/86400000)) : null;
  const totalDays = dTo && dFrom ? Math.max(1, Math.round((dTo - dFrom)/86400000)) : null;
  return { since, until, daysLeft, totalDays, by,
    // "0d left" reads as expired when it actually means it is due back today.
    leftLabel: daysLeft === 0 ? 'back today' : daysLeft + 'd left' };
}

// "Last actioned" — the newest real write against the claim. Creation lines and
// the Jack-confirmed acknowledgements are not work, so they do not count.
function lastActionedAt(r) {
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    const l = String(log[i]);
    if (l.indexOf('Added to system') > -1) continue;
    if (l.indexOf('\u00b7 Jack confirmed this was asked for') > -1) continue;
    const m = l.match(/^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)/);
    if (m) return m[1];
  }
  return null;
}
// Only actions that START A WAIT push a claim down — chasing, snoozing, logging
// an MSC, opening a case, any status move. Typing a cost price does not bury it.
function actionedTodayStartsWait(r) {
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  const today = new Date().toISOString().slice(0,10);
  for (let i = log.length - 1; i >= 0; i--) {
    const l = String(log[i]);
    if (l.slice(0,10) !== today) { if (/^\d{4}-\d{2}-\d{2}/.test(l)) break; else continue; }
    if (l.indexOf('| edit \u00b7') > -1) continue;          // a field edit is not a wait
    if (l.indexOf('Added to system') > -1) continue;
    // Un-snoozing is a deliberate "put it back in front of me" — it must beat
    // the snooze it cancels, or the button appears to do nothing.
    if (l.indexOf('| snooze cleared') > -1) return false;
    if (l.indexOf('| snoozed until') > -1) return true;
    if (l.indexOf('| msc \u00b7') > -1) return true;
    if (l.indexOf('| case ') > -1) return true;
    if (l.indexOf('\u2192') > -1) return true;               // a status move
  }
  return false;
}

// How many days until this can be worked on. null = actionable now (or never
// on a timer). Drives the ordering of everything you cannot touch yet.
function wakesInDays(r) {
  const today = new Date().toISOString().slice(0,10);
  const snz = snoozedUntil(r);
  const cand = [];
  if (snz && snz > today) cand.push(daysApart(today, snz));
  const st = r.status || '';
  const age = stageAge(r);
  if (st === 'caseopen' && age !== null) {
    const d = (SETTINGS.caseOpenMaxDays||4) - age;
    if (d > 0) cand.push(d);
  }
  if ((st === 'mscsubmit' || st === 'mscreview') && age !== null) {
    const d = (SETTINGS.mscResultDays||5) - age;
    if (d > 0) cand.push(d);
  }
  if (st === 'mscdenied') {
    const w = mscWaitState(r);
    if (w && !w.ready && w.daysLeft > 0) cand.push(w.daysLeft);
  }
  const real = cand.filter(x => typeof x === 'number' && isFinite(x) && x > 0);
  return real.length ? Math.max.apply(null, real) : null;   // the LATEST gate wins
}

// The tie-break inside a band. Actionable bands: value leads (Jack, Q9/Q14) —
// two things you can both do today get done minutes apart, so take the money
// first. Waiting bands: whatever wakes up soonest, then value.
function priTie(a, b) {
  // Order matters here. A dying claim is judged on how long it has left before
  // anything else is considered — inside "About to be lost", sorting by when a
  // claim wakes up buried the one closest to the cutoff.
  const da = inDanger(a), db = inDanger(b);
  if (da !== db) return da ? -1 : 1;                        // dying claims first
  if (da && db) {
    const la = deadline60(a), lb = deadline60(b);
    if (la !== lb) return (la===null?999:la) - (lb===null?999:lb);
  }
  // Then: anything on a clock is ranked by how soon it can be worked. A claim
  // with no gate is actionable now and counts as zero, so it is never compared
  // against a waiting claim by value alone — that inconsistency made the
  // comparator cyclic, which V8 resolves by scrambling the list.
  const wa = wakesInDays(a) || 0, wb = wakesInDays(b) || 0;
  if (wa !== wb) return wa - wb;                            // soonest to wake first
  return claimValue(b) - claimValue(a);                     // then the money
}

// The natural band — what the claim needs, ignoring whether anyone has touched
// it today. actionRank wraps this to apply "done for now".
function actionRank(r) {
  const k = naturalRank(r);
  // Dying claims and out-of-scope records are never demoted.
  if (k === 1 || k >= 99 || claimExpired(r)) return k;
  // A deliberate snooze always puts it down.
  if (isSnoozed(r)) return 12;
  // Touching a claim only puts it down if it is now WAITING on somebody else.
  // Bands 1-8 mean there is work available right now — hiding those because she
  // logged the result that created them is exactly backwards.
  if ((k === 10 || k === 11) && actionedTodayStartsWait(r)) return 12;
  return k;
}

function naturalRank(r) {
  if (!r) return 99;
  const st = r.status || '';

  // Closed as paid but the amount or the date was never recorded. Jack's rule:
  // it gets filled in, or it goes back to waiting. Only the recent ones — the
  // 44 legacy rows are deliberately not Sarah's to chase.
  if (st === 'reimbursed') {
    if (r.dreim && Number(r.ramt) > 0) return 99;
    const t = r.status_changed_at ? new Date(r.status_changed_at) : null;
    return (t && (Date.now()-t)/86400000 <= 30) ? 3 : 99;
  }
  // Jack's own section, above the queue — never banded here.
  if (st === 'escalated' || st === 'mdsent' || st === 'needsjack') return 99;
  // A claim that has been given a code but has no photos against it is waiting on
  // JACK, not on Sarah — she cannot check Discord for something that was never
  // posted. 6 of the last 11 posts carried no text at all, so a forgotten code is
  // the likeliest way this process quietly stops working. Two days' grace first.
  if (awaitingJacksPhotos(r)) return 99;
  if (!ACTIVE_STATUSES.includes(st) && !REIMB_STATUSES.includes(st)) return 99;

  const att     = r.msc_attempts || [];
  const last    = att.length ? att[att.length-1] : null;
  const agreed  = last && (last.outcome==='approved' || last.outcome==='approved-reduced');
  const hasCase = !!(r.cases && r.cases.length);
  const shut    = claimExpired(r);
  const left    = deadline60(r);
  const today   = new Date().toISOString().slice(0,10);
  const age     = stageAge(r);

  // 1 — running out of time beats everything. Not the ones already gone: those
  //     are rank 9, because nothing about them is urgent any more.
  if (!shut && inLastChance(r)) return 0;   // no margin left, Amazon days ticking
  if (!shut && inDanger(r)) return 1;   // Jack: 10 days or fewer is the danger zone, and it beats everything — snooze included

  // Dealt with today, or deliberately put down. It comes back by itself: the
  // snooze expires, or tomorrow arrives, and the priority is recalculated from
  // scratch — a snooze lowers nothing permanently.
  // (band 12 is applied by actionRank, once the natural band below is known)

  // 2 — Amazon has agreed it and no case exists yet. Money sitting on the table.
  if ((st==='mscapproved' || st==='mscreduced') && !hasCase) return 2;

  // 3 — the money should have landed; confirm it and the claim is finished.
  if (st === 'reimbpending') return 3;

  // Past 60 days, so nothing below can succeed. It sits above the work bands so
  // a dead claim never appears under "Not started" telling her to begin something
  // that cannot be claimed — but below the three above, which still can be.
  if (shut) return 9;

  // 4 — late: a re-push past its date, or an answer Amazon owes us.
  if (r.reupdate && r.reupdate <= today && !HIST_STATUSES.includes(st)) return 4;
  if ((st==='mscsubmit' || st==='mscreview') && age !== null && age >= (SETTINGS.mscResultDays||5)) return 4;
  if (st==='mscdenied') {
    const w = mscWaitState(r);
    if (!w && !shut) return 4;                 // refused on policy — no wait to serve, goes straight back in
    if (w && w.ready)  return 4;               // the 30 days are up
  }
  // An MSC still in review while the box is in transit, past the answer time.
  if (ACTIVE_STATUSES.includes(st) && last && (last.outcome==='review'||last.outcome==='pending')) {
    const d = daysApart(last.date, today);
    if (d !== null && d >= (SETTINGS.mscResultDays||5)) return 4;
  }
  // Denied while the box is still in transit. The status is 'transit', so the
  // mscdenied branch above never saw it and it fell all the way to watch-only —
  // "nothing to do" on a claim that needs resubmitting.
  if (ACTIVE_STATUSES.includes(st) && last && (last.outcome==='denied' || last.outcome==='error')) {
    const w = mscWaitState(r);
    if (!w || w.ready) return 4;
  }

  if (st === 'mscneedsdoc') return 5;

  if (st === 'caseopen') {
    const sn = caseSnoozedUntil(r);
    if (!(sn && sn > today) && age !== null && age >= (SETTINGS.caseOpenMaxDays||5)) return 6;
  }

  if (st === 'checkdiscord' && !hasCase) return 7;
  if (st === 'arrived') return 7;
  if (ACTIVE_STATUSES.includes(st) && !att.length) return 8;

  // ── watch only ──
  if (st==='mscsubmit' || st==='mscreview' || st==='caseopen') return 10;
  if (ACTIVE_STATUSES.includes(st) && last) return 10;   // MSC with Amazon, or agreed but box not landed
  if (st==='mscdenied') return 11;
  return 10;
}

