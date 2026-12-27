function buildMscSummaryBar(r) {
  const attempts = r.msc_attempts||[];
  if(!attempts.length) return '';
  const last = attempts[attempts.length-1];
  const OLABELS = {'pending':'Pending','approved':'Approved','approved-reduced':'Approved (reduced)','denied':'Denied','review':'Review','error':'Error'};
  const OCOLS = {'pending':'var(--cyan)','approved':'var(--green)','approved-reduced':'var(--amber)','denied':'var(--red)','review':'var(--blue)','error':'var(--red)'};
  const nextDue = last.next_date;
  const daysToNext = nextDue ? Math.ceil((new Date(nextDue)-new Date())/86400000) : null;
  return `<div style="background:var(--bg4);border:1px solid var(--border2);border-radius:6px;padding:5px 10px;font-size:11px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;width:100%;margin-bottom:4px">
    <span style="color:var(--text3)">MSC: ${attempts.length} attempt${attempts.length!==1?'s':''}</span>${reimbAttemptDots({msc_attempts:attempts})}
    <span style="color:${OCOLS[last.outcome]||'var(--text2)'};font-weight:600">${OLABELS[last.outcome]||last.outcome}</span>
    ${last.cog?`<span style="color:var(--amber)">Last COG: ${fmtMoney(last.cog)}</span>`:''}
    ${daysToNext!==null?`<span style="color:${daysToNext<0?'var(--red)':daysToNext<=7?'var(--amber)':'var(--green)'};font-weight:700;margin-left:auto">${daysToNext<0?`${Math.abs(daysToNext)}d overdue`:daysToNext===0?'Due today':`Next in ${daysToNext}d`} (${fmtDate(nextDue)})</span>`:''}
  </div>`;
}

// Maps each status to its single most useful next action for Sarah.
// Uses only existing functions so nothing new can break.
function reimbNextAction(r) {
  const id = r.id;
  const A = {
    checkdiscord: {label:(DB.find(x=>x.id===id)?.msc_attempts||[]).length?'Log MSC result':'Filled COG → start MSC', call:`openAddMsc('${id}')`},
    mscsubmit:    {label:'Log MSC result',         call:`openAddMsc('${id}')`},
    mscreview:    {label:'Log MSC result',         call:`openAddMsc('${id}')`},
    mscapproved:  {label:'Open Seller case',       call:`openAddCase('${id}')`},
    mscreduced:   {label:'Open case / appeal',     call:`openAddCase('${id}')`},
    mscdenied:    {label:'Log MSC resubmit',    call:`openAddMsc('${id}')`},
    mscneedsdoc:  (DB.find(x=>x.id===id)?.invoice_link ? {label:'Log what Amazon says', call:`openMscUpdateLast('${id}')`} : {label:'Add invoice', call:`openDetail('${id}')`}),
    escalated:    {label:'Jack has emailed MD',    call:`markMdSent('${id}')`},
    mdsent:       {label:'MD replied',             call:`openMdResponse('${id}')`},
    caseopen:     {label:'Mark reimbursed',        call:`markReimbursed('${id}')`},
    reimbpending: {label:'Mark reimbursed',        call:`markReimbursed('${id}')`},
  };
  return A[r.status] || null;
}

// Builds the click-to-change status popover. Calls existing changeStatus().
function reimbStatusPopover(r) {
  const COLS = {checkdiscord:'var(--c-purple)',mscsubmit:'var(--c-blue)',mscreview:'var(--c-amber)',mscneedsdoc:'var(--c-purple)',mscapproved:'var(--c-green)',mscreduced:'var(--c-amber)',mscdenied:'var(--red)',caseopen:'var(--c-cyan)',reimbpending:'var(--c-cyan-alt)',escalated:'var(--c-pink)',mdsent:'var(--c-purple-alt)'};
  const pills = MSC_STATUS_LIST.filter(s=>s.v!=='all'&&s.v!=='overdue').map(s=>{
    const c = COLS[s.v]||'#888';
    const cur = r.status===s.v;
    return `<div class="rc-pop-pill${cur?' cur':''}" style="background:${withAlpha(c,'1c')};color:${c};border-color:${withAlpha(c,'55')};${cur?'outline-color:'+c:''}" onclick="event.stopPropagation();changeStatus('${r.id}','${s.v}','reimb')"><span class="pd" style="background:${c}"></span>${s.l}</div>`;
  }).join('');
  return `<div class="rc-pop" id="pop-${r.id}" onclick="event.stopPropagation()"><div class="rc-pop-title">Change status</div><div class="rc-pop-grid">${pills}</div></div>`;
}

// Tiny coloured dots showing MSC attempt history outcomes.
// Setting the rejection date is the ONLY input the 30-day rule needs; the eligible
// date is always derived, never typed, so nobody can set a per-case wait by hand.
function setMscRejectionDate(id, val) {
  const r = DB.find(x=>x.id===id); if(!r) return;
  upd(id, 'dmsc_checked', val);
  if (val) {
    const wait = SETTINGS.mscWaitDays || 30;
    const [Y,M,D] = val.slice(0,10).split('-').map(Number);
    if (Y && M && D) upd(id, 'reupdate', new Date(Date.UTC(Y, M-1, D + wait)).toISOString().slice(0,10));
    // keep the latest rejected attempt in step so the ladder and the clock agree
    const att = r.msc_attempts || [];
    for (let i = att.length-1; i >= 0; i--) {
      if (att[i].outcome==='denied' || att[i].outcome==='error') { att[i].denial_date = val; break; }
    }
  }
  renderReimb();
}

// Whole days between two yyyy-mm-dd dates. UTC, so it never lands a day early.
function daysApart(from, to) {
  if (!from || !to) return null;
  const a = String(from).slice(0,10).split('-').map(Number);
  const b = String(to).slice(0,10).split('-').map(Number);
  if (!a[0] || !b[0]) return null;
  return Math.round((Date.UTC(b[0],b[1]-1,b[2]) - Date.UTC(a[0],a[1]-1,a[2]))/86400000);
}

// Discord message links come in several forms: discord.com, the older
// discordapp.com, and the canary/ptb builds. 34 saved links used discordapp.com
// and were being read as "no evidence" purely because of the domain.
function hasDiscordLink(v) { return /(^|\/\/)(canary\.|ptb\.)?discord(app)?\.com\/channels\//i.test(String(v||'')); }

function reimbAttemptDots(r) {
  const att = r.msc_attempts||[];
  if (att.length<2) return '';
  const OC = {pending:'var(--c-cyan)',approved:'var(--c-green)','approved-reduced':'var(--c-amber)',denied:'var(--red)',review:'var(--c-blue)',error:'var(--red)'};
  const dots = att.map(a=>`<span class="rc-att-dot" style="background:${OC[a.outcome]||'#888'}" title="${a.outcome}${a.cog?' · '+fmtMoney(a.cog):''}"></span>`).join('');
  return `<span class="rc-att">${dots}</span>`;
}

// Fills the right-panel void: a mini attempt timeline (if any) + a bottom-anchored primary action.
function reimbPanelExtras(r, col) {
  const att = r.msc_attempts||[];
  const OC = {pending:'var(--c-cyan)',approved:'var(--c-green)','approved-reduced':'var(--c-amber)',denied:'var(--red)',review:'var(--c-blue)',error:'var(--red)'};
  const OL = {pending:'Pending',approved:'Approved','approved-reduced':'Reduced',denied:'Denied',review:'In review',error:'Not accepted'};
  const OT = {pending:'Logged, no answer yet',approved:'Amazon agreed the full amount',
    'approved-reduced':'Amazon agreed a lower amount than claimed',denied:'Amazon rejected it \u2014 the wait before you can update starts here',
    review:'With Amazon, waiting on the result',error:'Error or too many attempts \u2014 treated the same as a rejection, so the wait applies'};
  let mini = '';
  if (att.length) {
    // Full ladder: nothing is overwritten, so every value and date stays visible.
    const wait = SETTINGS.mscWaitDays || 30;
    const first = att.find(a=>a.cog);
    const units = r.qord || 1;
    const rows = att.map((a,i)=>{
      const c = OC[a.outcome] || 'var(--text3)';
      const rejected = (a.outcome==='denied'||a.outcome==='error') ? (a.denial_date||null) : null;
      const isLast = i === att.length-1;
      const live = isLast && (a.outcome==='review' || a.outcome==='pending');
      // Words, not abbreviations — "rej" meant nothing to anyone reading the card.
      const dates = [
        a.date   ? `Submitted ${fmtDate(a.date)}` : null,
        rejected ? `Rejected ${fmtDate(rejected)}` : null,
      ].filter(Boolean).join(' \u00b7 ');
      // Extra detail, revealed on hover or keyboard focus so it costs no height.
      const answered = daysApart(a.date, rejected);
      const waiting  = live && a.date ? daysApart(a.date, new Date().toISOString().slice(0,10)) : null;
      const more = [
        a.approved_amt ? `Amazon agreed ${fmtMoney(a.approved_amt)}` : null,
        answered !== null ? `Answered in ${answered===0?'under a day':answered+' day'+(answered!==1?'s':'')}` : null,
        waiting !== null ? `Waiting ${waiting} day${waiting!==1?'s':''} for an answer` : null,
        (a.cog && (a.units||units)>1) ? `${fmtMoney(+(a.cog/(a.units||units)).toFixed(2))} \u00d7 ${a.units||units} units = ${fmtMoney(a.cog)}` : null,
        a.note ? a.note : null,
      ].filter(Boolean).join(' \u00b7 ');
      // The gap between two attempts states what ACTUALLY happened, measured from
      // the rejection to the next submission. It used to print "30-day wait until
      // <date>" on every gap, which was a claim the data did not support — three
      // identical waits on a claim that was resubmitted the same day.
      let waitRow = '';
      if (!isLast) {
        const nx = att[i+1] || {};
        const gap = daysApart(rejected || a.date, nx.date || null);
        let txt;
        if (gap !== null)      txt = gap<=0 ? 'Same day' : `${gap} day${gap!==1?'s':''} later`;
        else if (a.next_date)  txt = `Wait to ${fmtDate(a.next_date)}`;
        else                   txt = `${wait}-day wait`;
        // What the claim value did between the two attempts. Jack's rule is that we
        // never talk ourselves down, so a drop is shown, not hidden.
        let delta = '';
        if (a.cog && nx.cog) {
          const d = +(nx.cog - a.cog).toFixed(2);
          if (d < 0)      delta = `<span class="rc-lad-delta down" title="The claim was resubmitted for ${fmtMoney(Math.abs(d))} less">-${fmtMoney(Math.abs(d))}</span>`;
          else if (d > 0) delta = `<span class="rc-lad-delta up" title="The claim was resubmitted for ${fmtMoney(d)} more">+${fmtMoney(d)}</span>`;
          else            delta = `<span class="rc-lad-delta flat" title="Resubmitted for the same amount">same</span>`;
        }
        waitRow = `<div class="rc-lad-gap"><span class="rc-lad-gaptxt">${txt}</span>
             <span class="rc-lad-gapline"></span>${delta}</div>`;
      }
      return `<div class="rc-lad-card${isLast?' is-last':''}${live?' is-live':''}" style="--oc:${c}" tabindex="0">
          <span class="rc-lad-no">Attempt ${i+1}${isLast&&att.length>1?'<em class="rc-lad-tag">latest</em>':''}</span>
          <span class="rc-lad-oc" title="${OT[a.outcome]||''}">${OL[a.outcome]||a.outcome}</span>
          <span class="rc-lad-val">${a.cog?fmtMoney(a.cog):'No amount'}${a.units>1?`<span class="rc-lad-u">for ${a.units} units</span>`:''}</span>
          <span class="rc-lad-sub">${dates||''}</span>
          ${more?`<span class="rc-lad-more">${more}</span>`:''}
        </div>${waitRow}`;
    }).join('');

    // What happens next, stated outright.
    const w = mscWaitState(r);
    let foot = '';
    if (w && !w.ready) {
      foot = `<div class="rc-lad-foot" style="color:var(--c-blue);border-color:#4d8ef055;background:#4d8ef014">
        Next update: ${fmtDate(w.eligibleOn)}<br><span style="color:var(--text2);font-weight:500">${w.daysLeft} day${w.daysLeft!==1?'s':''} to wait \u2014 nothing to do yet</span></div>`;
    } else if (w && w.ready && w.windowClosed) {
      foot = `<div class="rc-lad-foot" style="color:var(--red);border-color:color-mix(in srgb, var(--red) 33%, transparent);background:color-mix(in srgb, var(--red) 8%, transparent)">
        No further attempt possible<br><span style="color:var(--text2);font-weight:500">the 60-day window closed before the wait ended</span></div>`;
    } else if (w && w.ready) {
      foot = `<div class="rc-lad-foot" style="color:var(--c-amber);border-color:#f5a62355;background:#f5a62314">
        Attempt #${w.nextNo} is due now<br><span style="color:var(--text2);font-weight:500">wait ended ${fmtDate(w.eligibleOn)} \u2014 you set the new figure</span></div>`;
    }
    let head = '';
    if (first?.cog) {
      const lastCog = [...att].reverse().find(a=>a.cog)?.cog || first.cog;
      const drop = +(lastCog - first.cog).toFixed(2);
      const pct = first.cog ? Math.round(Math.abs(drop)/first.cog*100) : 0;
      const chip = (att.length>1 && drop<0)
        ? `<span class="rc-lad-erode" title="Across ${att.length} attempts the claim has been resubmitted for less each time">${fmtMoney(Math.abs(drop))} lower than attempt 1${pct?` \u00b7 ${pct}%`:''}</span>` : '';
      head = `<div class="rc-lad-head">Original ${fmtMoney(first.cog)}${att.length>1?` \u2192 latest ${fmtMoney(lastCog)}`:''}${chip}</div>`;
    }
    mini = `<div class="rc-lad-wrap"><div class="rc-right-label">MSC ladder (${att.length} attempt${att.length!==1?'s':''})</div>${head}<div class="rc-lad">${rows}</div>${foot}</div>`;
  }
  const latestCase = (r.cases||[]).slice(-1)[0];
  const A = {
    checkdiscord: (()=>{const _a=(r.msc_attempts||[]).filter(x=>x&&x.outcome);const _l=_a.length?_a[_a.length-1]:null;
      return _l && ['approved','approved-reduced','denied','error'].includes(_l.outcome)
        ? {label:'Waiting on photos — moves itself', icon:'\u23f3', call:`openDetail('${r.id}')`}
        : {label:(r.msc_attempts||[]).length?'Log MSC result':'Start MSC submission', icon:(r.msc_attempts||[]).length?'✎':'＋', call:`openAddMsc('${r.id}')`};})(),
    mscsubmit:    {label:'Log MSC result',       icon:'✎', call:`openAddMsc('${r.id}')`},
    mscreview:    {label:'Log MSC result',       icon:'✎', call:`openAddMsc('${r.id}')`},
    mscapproved:  {label:'Open Seller case',     icon:'↗', call:`openAddCase('${r.id}')`},
    mscreduced:   {label:'Open case / appeal',   icon:'↗', call:`openAddCase('${r.id}')`},
    mscdenied:    {label:'+ Log MSC resubmit',   icon:'↺', call:`openAddMsc('${r.id}')`},
    mscneedsdoc:  (r.invoice_link ? {label:'Log what Amazon says', icon:'\u270e', call:`openMscUpdateLast('${r.id}')`} : {label:'Add invoice', icon:'＋', call:`openDetail('${r.id}')`}),
    escalated:    {label:'Jack has emailed MD',  icon:'✉', call:`markMdSent('${r.id}')`},
    mdsent:       {label:'MD replied',           icon:'↩', call:`openMdResponse('${r.id}')`},
    caseopen:     {label: latestCase?.id ? 'Open case ↗' : 'Mark reimbursed', icon: latestCase?.id?'':'✓', call: latestCase?.id ? `openCaseLink('${latestCase.id}')` : `markReimbursed('${r.id}')`},
    reimbpending: {label:'Mark reimbursed',      icon:'✓', call:`markReimbursed('${r.id}')`},
  };
  // ── Readiness: the three things a claim needs before it can progress. Shown
  // while the claim is still being prepared so nothing gets started half-ready.
  // "Open case" has to be a real link, not a button, or there is nothing for
  // right-click > Copy Link Address to copy.
  if (A.caseopen && latestCase && latestCase.id) A.caseopen.href = SC_CASE(latestCase.id);
  const PREP = ['checkdiscord','mscsubmit','mscreview','mscneedsdoc','mscdenied'];
  let ready = '';
  if (PREP.includes(r.status)) {
    const okDiscord = hasDiscordLink(r.discord_photos_link);
    const okCog     = cogVal(r) > 0;
    const okCase    = !!(latestCase && latestCase.id);
    // A case is only due once Amazon has agreed the cost. Counting it before
    // then meant the meter could never reach full and permanently read as
    // unfinished — so it is only part of the score when it is actually required.
    const caseDue = ['mscapproved','mscreduced'].includes(r.status);
    const items = [[okDiscord,'Discord evidence','paste link'], [okCog,'COG entered','per unit']];
    if (caseDue) items.push([okCase,'Case ID added','open the case']);
    const done = items.filter(i=>i[0]).length;
    const total = items.length;
    const row = (ok,label,hint)=>`<div class="rc-chk${ok?' on':''}"><span class="rc-chk-box">${ok?'✓':''}</span><span>${label}</span>${!ok&&hint?`<span class="rc-chk-hint">${hint}</span>`:''}</div>`;
    ready = `<div class="rc-lad-ready"><div class="rc-right-label">Ready to submit <span class="rc-chk-count${done===total?' full':''}">${done}/${total}</span></div>
      <div class="rc-chk-list">
        ${items.map(i=>row(i[0],i[1],i[2])).join('')}
        ${!caseDue && okCase ? row(true,'Case ID added','') : ''}
      </div></div>`;
  }
  const atRisk = cogVal(r) * qtyOf(r);
  const _vb = valueBandOf(r);
  const _dgr = inDanger(r);
  const _left60 = deadline60(r);
  const _la = lastActionedAt(r);
  const _snzU = snoozedUntil(r);
  const _snzOn = isSnoozed(r);
  // Chips answer the question Jack kept asking of the queue: why is THIS one
  // sitting where it is? Value band, dying claim, already dealt with today.
  const priChips = [
    _dgr ? `<span class="rc-pchip pc-danger" title="${hardDaysLeft(r)} days left of Amazon's real 60-day claim window \u2014 this outranks everything">\u26a0 ${hardDaysLeft(r)}d LEFT \u00b7 DANGER</span>` : '',
    _vb === 'vhigh' ? `<span class="rc-pchip pc-vhigh" title="Over ${fmtMoney(VHIGH_VALUE)} \u2014 lifted above others at the same stage">VERY HIGH VALUE</span>`
      : _vb === 'high' ? `<span class="rc-pchip pc-high" title="Over ${fmtMoney(HIGH_VALUE)} \u2014 lifted above others at the same stage">HIGH VALUE</span>` : '',
    _snzOn ? `<span class="rc-pchip pc-snz" title="Snoozed on ${fmtDate(snoozeInfo(r)?.since)} \u2014 back in the queue on ${fmtDate(_snzU)}, with its priority worked out again">\u23f1 SNOOZED${snoozeInfo(r)?.since?' '+fmtDate(snoozeInfo(r).since).slice(0,5):''} \u00b7 ${(snoozeInfo(r)?.leftLabel||'').toUpperCase()}</span>` : ''
  ].filter(Boolean).join('');
  const _nj = needsJack(r), _njd = jackWaitDays(r);
  // Jack, 29 Aug: "wanna add a waiting on jack tag."
  //
  // The banner at the top of the card carries her actual words and stays — that is
  // the thing he has to read. But a banner only works on the card you are already
  // looking at: scanning a column of them, nothing marks which ones are his. So the
  // tag goes in the tag row beside the code and the status, where the eye already
  // goes, and it carries the wait in days so a stale ask stands out from this
  // morning's.
  // (the tag itself is built in the reimbursement card's tag row, where the code
  // and status tags live — this function does not render that row)
  // No pill here — the banner at the top of the card already says it, in her words.
  const priChipRow = priChips ? `<div class="rc-pchips">${priChips}</div>` : '';
  const riskLine = (atRisk>0 ? `<div class="rc-risk"><span>COG at risk</span><b>${fmtMoney(atRisk)}</b></div>` : '') + priChipRow;
  // A quiet case can be held back from the card as well as from the action list.
  const _snz = caseSnoozedUntil(r);
  // Jack: "if there's a Snooze option available, let me press Snooze." Anything
  // sitting on somebody else's clock can be put down for 3 days.
  // Danger outranks snooze (Jack's rule), and a shut window cannot be deferred,
  // so on those two the button would do nothing at all. Better to not offer it.
  const _canSnooze = ['caseopen','mscsubmit','mscreview','mscdenied','mscneedsdoc','escalated','mdsent'].includes(r.status)
                     && !_dgr && !claimExpired(r);
  const snoozeLine2 = !_canSnooze ? ''
    : _snzOn
      ? `<button class="lnkbtn" style="margin-top:6px;color:var(--c-amber);border-color:var(--border2);width:100%" onclick="event.stopPropagation();unsnoozeClaim('${r.id}')" title="Put it back in the working queue now">\u21a9 Un-snooze \u2014 back in the queue</button>`
      : `<button class="lnkbtn" style="margin-top:6px;color:var(--text2);border-color:var(--border2);width:100%" onclick="event.stopPropagation();snoozeClaim('${r.id}')" title="Dealt with for now \u2014 drops down the queue and comes back on its own date">\u23f1 Snooze ${SETTINGS.caseSnoozeDays||3} days</button>`;
  // The one action that matters the moment Amazon replies, where the eye lands.
  const answeredLine = r.status==='caseopen'
    ? `<button class="rc-right-act" style="background:#3dd68c22;border-color:#3dd68c66;color:var(--c-green);margin-top:6px" onclick="event.stopPropagation();caseAnswered('${r.id}')">Amazon answered \u2192</button>`
    : '';
  const snoozeLine = r.status==='caseopen'
    ? (_snz && _snz > new Date().toISOString().slice(0,10)
        ? `<div class="rc-right-sub" style="margin-top:6px;color:var(--c-cyan)">\u23f1 Chase snoozed until ${fmtDate(_snz)}</div>`
        : `<button class="lnkbtn" style="margin-top:6px;color:var(--text2);border-color:var(--border2);width:100%" onclick="event.stopPropagation();snoozeCase('${r.id}')" title="Hold the chase back and bring it round again">\u23f1 Give it ${SETTINGS.caseSnoozeDays||3} more days</button>`)
    : '';
  // Order on the card: Open case, then the green answered button, then snooze.
  // One button. Already flagged, and it becomes the way to release it.
  // Only the ASK lives in the rail. Releasing it happens on the banner, next to
  // what was actually asked for.
  const jackLine = _nj ? ''
    : `<button class="lnkbtn" style="margin-top:6px;color:var(--text2);border-color:var(--border2);width:100%" onclick="event.stopPropagation();askJackFor('${r.id}')" title="Tell Jack what you need. The claim moves to Waiting on Jack and comes straight back to this stage when he answers.">Waiting on Jack →</button>`;
  const snoozeAndAnswer = answeredLine + (snoozeLine2 || snoozeLine) + jackLine;

  const a = A[r.status];
  // stopPropagation ONLY on the anchor — no preventDefault, no a.call, or the
  // link either dies or opens the case twice.
  const btn = !a ? ''
    : (a.href
        ? `<a class="rc-right-act" href="${a.href}" target="_blank" rel="noopener" style="background:${withAlpha(col,'22')};border-color:${withAlpha(col,'66')};color:${col}" onclick="event.stopPropagation()">${a.icon} ${a.label}</a>`
        : `<button class="rc-right-act" style="background:${withAlpha(col,'22')};border-color:${withAlpha(col,'66')};color:${col}" onclick="event.stopPropagation();${a.call}">${a.icon} ${a.label}</button>`);
  return `${mini}${ready}<div class="rc-right-spacer"></div>${riskLine}${btn}${snoozeAndAnswer}`;
}
// Same content, split so the card can balance it across the status row instead of
// stacking everything in one column and leaving the other one empty.
function reimbPanelSplit(r, col) {
  const html = reimbPanelExtras(r, col);
  const i = html.indexOf('<div class="rc-right-spacer">');
  if (i === -1) return { ladder: html, tail: '' };
  return { ladder: html.slice(0, i), tail: html.slice(i) };
}

// ── What the same ASIN got last time ─────────────────────────────────────────
// 46 ASINs have been through more than once, and 43 open records have a sibling
// Amazon has already settled. That history is the only benchmark there is for
// whether the figure on the table now is fair — and it was sitting in the
// database, invisible at the moment somebody had to decide.
function sameAsinHistory(r) {
  if (!r || !r.asin) return null;
  const prior = DB.filter(x =>
    x.id !== r.id && x.asin === r.asin &&
    (Number(x.ramt || 0) > 0 || (x.msc_attempts || []).some(a => a.outcome === 'approved' || a.outcome === 'approved-reduced'))
  );
  if (!prior.length) return null;

  // Newest settled first — what happened most recently is the useful comparison.
  const dateOf = x => x.dreim || (x.msc_attempts || []).map(a => a.date).filter(Boolean).sort().pop() || x.dsub || '';
  prior.sort((a, b) => String(dateOf(b)).localeCompare(String(dateOf(a))));

  const best = prior[0];
  const okAttempt = (best.msc_attempts || []).filter(a => a.outcome === 'approved' || a.outcome === 'approved-reduced').pop();
  return {
    when:     dateOf(best),
    approved: okAttempt ? Number(okAttempt.approved_amt || okAttempt.cog || 0) : 0,
    paid:     Number(best.ramt || 0),
    attempts: (best.msc_attempts || []).length,
    count:    prior.length
  };
}
function sameAsinHistoryHtml(r) {
  const h = sameAsinHistory(r);
  if (!h) return '';
  const bits = [];
  if (h.approved > 0) bits.push(`MSC approved at <b>${fmtMoney(h.approved)}</b>`);
  if (h.paid > 0)     bits.push(`Amazon paid <b>${fmtMoney(h.paid)}</b>`);
  if (!bits.length) return '';
  const extra = h.count > 1 ? ` · ${h.count} previous claims on this ASIN` : '';
  return `<div class="rc-prior" title="Taken from an earlier removal of the same ASIN — a guide, not a rule">
    <span class="rc-prior-tag">Last time</span>
    <span class="rc-prior-txt">${bits.join(' · ')}${h.when ? ` · ${fmtDate(h.when)}` : ''}${extra}</span>
  </div>`;
}

