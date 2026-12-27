// "A-1" and "a1" are the same code to a human, so they have to be the same code
// to the search box — the stored form has a dash and the typed form usually
// does not, which made every evidence code unfindable by the person using it.
function codeAliases(code) {
  const c = String(code || '').trim();
  if (!c) return [];
  const bare = c.replace(/-/g, '');
  return bare === c ? [c] : [c, bare];
}

function buildReimbCard(r, today) {
  const sc = STATE_CONFIG[r.status] || STATE_CONFIG.checkdiscord;
  const cog = Number(r.cog||0);
  const ramt = Number(r.ramt||0);
  const shortfall = cog - ramt;
  const col = sc.color;
  const cardCls = 'rc rc-'+r.status;
  // Search used to scrape card.textContent, which never includes <input> values \u2014
  // so a case ID typed into its box was on screen and unfindable. Everything
  // searchable is collected from the record itself instead.
  const cardSearch = [
    r.name, r.asin, r.fnsku, r.sku, r.oid, r.reimbid, r.lpn,
    (r.cases||[]).map(c=>c && c.id).join(' '),
    SL[r.status]||r.status, r.reason, r.mscnotes, r.damage, r.unit_note, r.rmv_evidence_note,
    // Both spellings of the code. Jack types it into Discord without the dash,
    // so he searches for it without the dash — "a1" has to find A-1.
    ...codeAliases(r.rmv_code)
  ].filter(Boolean).join(' ').toLowerCase().replace(/"/g,'');

  // Step dots — TRUE workflow order (matches real life):
  // 1. Check Discord  2. MSC (submit→review)  3. Result  4. Case / Claim  5. Reimbursed
  const mscAttempts = r.msc_attempts||[];
  const lastMsc = mscAttempts.length ? mscAttempts[mscAttempts.length-1] : null;
  const mscOutcome = lastMsc?.outcome||'';
  const pastDiscord = ['mscsubmit','mscreview','mscapproved','mscreduced','mscdenied','mscneedsdoc','caseopen','reimbpending','reimbursed','escalated','mdsent'].includes(r.status);

  // Determine step state based on status AND msc_attempts
  const stepStates = [
    // Step 1 — Check Discord (you check in → VA checks Discord for photos/LPN/notes)
    r.status==='checkdiscord' ? 'active'
      : pastDiscord ? 'done'
      : '',

    // Step 2 — MSC (covers submit + under review)
    ['mscapproved','mscreduced','mscdenied','caseopen','reimbpending','reimbursed'].includes(r.status) ? 'done'
      : r.status==='mscneedsdoc' ? 'warn'
      : ['mscsubmit','mscreview'].includes(r.status) ? 'active'
      // escalated / awaiting-MD keep whatever MSC progress they already had
      : (['escalated','mdsent'].includes(r.status) && mscAttempts.length) ? 'done'
      : '',

    // Step 3 — Result
    r.status==='mscdenied' ? 'err'
      : (r.status==='escalated'||r.status==='mdsent') ? 'warn'
      : ['mscapproved','mscreduced','caseopen','reimbpending','reimbursed'].includes(r.status) ? 'done'
      : '',

    // Step 4 — Case / Claim
    ['reimbpending','reimbursed'].includes(r.status) ? 'done'
      : r.status==='caseopen' ? 'active'
      : ['mscapproved','mscreduced'].includes(r.status) ? 'warn'
      : '',

    // Step 5 — Confirming the money. Jack's stage 5: Amazon SAYING they pay and
    // the money LANDING are different days, and this node is the gap between.
    r.status==='reimbursed' ? 'done'
      : r.status==='reimbpending' ? 'active'
      : '',

    // Step 6 — Reimbursed, for real: the money is in the books.
    r.status==='reimbursed' ? 'done' : '',
  ];

  const stepLabels = ['Check Discord','MSC','Result','Case / Claim','Confirming £','Reimbursed'];
  const stepIcons  = {done:'✓', err:'✗', warn:'!', active:'', '':''};

  const _statusChangedAt = r.status_changed_at ? new Date(r.status_changed_at) : null;
  const _daysInStatus = _statusChangedAt ? Math.floor((new Date()-_statusChangedAt)/86400000) : null;

  const stepDots = stepStates.map((cls,i) => {
    const ic = stepIcons[cls];
    const num = ic || (i+1);
    let sub = '';
    if (i===1 && mscAttempts.length>1) sub = `<span class="rc-pseg-sub">#${mscAttempts.length}</span>`;
    else if (i===2 && r.status==='mscdenied' && lastMsc?.next_date) sub = `<span class="rc-pseg-sub">↻${fmtDate(lastMsc.next_date)}</span>`;
    // active colour comes from --rc-spine in CSS so the gradient/sheen can apply
    const segStyle = cls==='active' ? `--rc-spine:${col}` : '';
    const timeTag = (cls==='active' && _daysInStatus!==null) ? `<span class="rc-pseg-time">${_daysInStatus}d</span>` : '';
    const tip = cls==='done' ? 'Completed' : cls==='active' ? `Current step${_daysInStatus!==null?` — ${_daysInStatus} day${_daysInStatus===1?'':'s'} here`:''}`
              : cls==='err' ? 'Problem at this step' : cls==='warn' ? 'Needs attention' : 'Not reached yet';
    const stateWord = cls==='done'?'Done':cls==='active'?'Current step':cls==='err'?'Problem':cls==='warn'?'Attention':'Pending';
    return `<div class="rc-step ${cls}" title="${stepLabels[i]} — ${tip}">
      <span class="rc-step-dot">${num}</span>
      <span class="rc-step-lbl">${stepLabels[i]}${sub}${timeTag}</span>
      ${cls&&cls!=='done'?`<span class="rc-step-state">${stateWord}</span>`:''}
    </div>`;
  }).join('');

  // Animated progress rail that runs under the chevrons — fills to wherever this
  // claim has actually got to, so the bar reads as forward movement, not decoration.
  const _liveIdx = stepStates.findIndex(s=>['active','err','warn'].includes(s));
  const _doneCnt = stepStates.filter(s=>s==='done').length;
  const _atIdx = _liveIdx >= 0 ? _liveIdx : Math.max(0, _doneCnt - 1);
  // track runs dot-centre → dot-centre, so the fill is a straight fraction of the gaps
  const _pct = Math.round((_atIdx / (stepStates.length - 1)) * 100);
  // The rail shows *how far along* the claim is, so it keeps one calm colour
  // regardless of status — the chevrons already carry red/amber signalling.
  const _complete = r.status==='reimbursed';
  const pipeTrack = `<div class="rc-steps-track"><span class="rc-steps-fill${_complete?' done':''}" style="--p:${(_complete?100:_pct)/100}"></span></div>`;

  // ── 55/60-day Amazon clock timeline ──
  const tlBase = (typeof deadlineBase==='function') ? deadlineBase(r) : (r.checking_date||r.darr||r.dsub||null);
  let timelineHtml = '';
  if (tlBase && !HIST_STATUSES.includes(r.status)) {
    const elapsed = Math.max(0, Math.floor((new Date() - new Date(tlBase)) / 86400000));
    const pct = Math.min(100, (elapsed / 60) * 100);
    const _ds = deadlineState(r);
    const dLeft = _ds ? _ds.amazon : (60 - elapsed);
    const tlCol = _ds ? _ds.colour : 'var(--c-green)';
    // Buffer number while there is buffer; Amazon's real countdown after it,
    // with the other figure always alongside so nothing can be caught lying.
    const tlMsg = _ds ? `${_ds.headline} \u00b7 ${_ds.sub}` : `${dLeft}d left`;
    timelineHtml = `
    <div class="rc-timeline">
      <div class="rc-tl-head">
        <span class="rc-tl-lbl">Amazon 60-day claim window</span>
        <span class="rc-tl-days" style="color:${tlCol}">Day ${elapsed} · ${tlMsg}</span>
      </div>
      <div class="rc-tl-track">
        <div class="rc-tl-risk"></div>
        <div class="rc-tl-fill" style="width:${pct}%;background:${tlCol}"></div>
        <div class="rc-tl-now" style="left:calc(${pct}% - 1px)"></div>
      </div>
      <div class="rc-tl-ticks"><span class="rc-tl-tick">Check-in</span><span class="rc-tl-tick" style="color:${elapsed>=45?'var(--c-amber)':'var(--text3)'}">45d</span><span class="rc-tl-tick" style="color:${elapsed>=55?'var(--red)':'var(--text3)'}">55d risk</span><span class="rc-tl-tick">60d</span></div>
    </div>`;
  }

  const reasonTag = r.reason && r.reason!=='unknown' ? `<span class="rc-tag" style="background:var(--bg5);color:var(--text2)">${REASON_LABELS[r.reason]||r.reason}</span>` : '';
  const statusTag = `<span class="rc-tag" style="background:${withAlpha(col,'28')};color:${col};border:1px solid ${withAlpha(col,'55')}">${sc.label}</span>`;
  const codeTag = evidenceCodeChip(r);

  // Alert banner — with 5-day urgency overlay
  const statusChangedAt = r.status_changed_at ? new Date(r.status_changed_at) : null;
  const daysSinceStatusChange = statusChangedAt ? Math.floor((new Date()-statusChangedAt)/86400000) : null;
  
  let urgencyAlert = '';
  if ((r.status==='mscapproved'||r.status==='mscreduced') && !(r.cases&&r.cases.length)) {
    urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#3dd68c26,#3dd68c10);border-bottom:2px solid var(--c-green)">
      <span class="rc-alert-ico" style="background:#3dd68c22;color:var(--c-green)">✓</span>
      <span style="flex:1;color:var(--c-green);font-size:12px;font-weight:700">MSC Approved — open a Seller Support case to claim your money</span>
      <button class="rc-do" style="background:#3dd68c22;border-color:#3dd68c66;color:var(--c-green)" onclick="event.stopPropagation();openAddCase('${r.id}')">Log case →</button>
    </div>`;
  }
  if (r.status==='mscreview'||r.status==='mscsubmit') {
    if (daysSinceStatusChange!==null && daysSinceStatusChange>=5) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#f5a62326,#f5a62310);border-bottom:2px solid var(--c-amber)">
        <span class="rc-alert-ico" style="background:#f5a62322;color:var(--c-amber)">!</span>
        <span style="flex:1;color:var(--c-amber);font-size:12px;font-weight:700">${daysSinceStatusChange} days since submitted — check MSC result now</span>
        <a href="https://sellercentral.amazon.co.uk/inventory-reimbursement/cost-management" target="_blank" style="background:#f5a62322;border:1px solid #f5a62366;color:var(--c-amber);padding:5px 11px;border-radius:6px;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap">MSC Portal ↗</a>
        <button class="rc-do" style="background:#f5a62322;border-color:#f5a62366;color:var(--c-amber)" onclick="event.stopPropagation();openAddMsc('${r.id}')">Log result →</button>
      </div>`;
    } else if (daysSinceStatusChange!==null) {
      const daysLeft = 5 - daysSinceStatusChange;
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#4d8ef026,#4d8ef010);border-bottom:1px solid #4d8ef066">
        <span class="rc-alert-ico" style="background:#4d8ef022;color:var(--c-blue)">↻</span>
        <span style="flex:1;color:var(--c-blue);font-size:12px">Day ${daysSinceStatusChange} of 5 — check MSC result in ${daysLeft} day${daysLeft!==1?'s':''}</span>
        <a href="https://sellercentral.amazon.co.uk/inventory-reimbursement/cost-management" target="_blank" style="background:#4d8ef022;border:1px solid #4d8ef066;color:var(--c-blue);padding:5px 11px;border-radius:6px;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap">MSC Portal ↗</a>
      </div>`;
    }
  }
  if (r.status==='caseopen') {
    const _cse = (r.cases||[]).length ? r.cases[r.cases.length-1] : null;
    const _cd  = daysSinceStatusChange, _cw = SETTINGS.caseOpenMaxDays||5;
    if (_cd !== null && _cd < _cw) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#4d8ef026,#4d8ef010);border-bottom:1px solid #4d8ef066">
        <span class="rc-alert-ico" style="background:#4d8ef022;color:var(--c-blue)">\u23f3</span>
        <span style="flex:1;color:var(--c-blue);font-size:12px;font-weight:700">Case open${_cse?.id?` \u00b7 ${_cse.id}`:''} \u2014 waiting on Amazon, day ${_cd} of ${_cw}
          <span style="font-weight:500;color:var(--text2)">\u00b7 comes back to be chased by itself</span></span>
        ${_cse?.id?`<a href="${SC_CASE(_cse.id)}" target="_blank" style="background:#4d8ef022;border:1px solid #4d8ef066;color:var(--c-blue);border-radius:6px;padding:3px 10px;font-size:11px;font-weight:700;text-decoration:none" onclick="event.stopPropagation()">Open case \u2197</a>`:''}
        <button class="rc-do" style="background:#3dd68c22;border-color:#3dd68c66;color:var(--c-green)" onclick="event.stopPropagation();caseAnswered('${r.id}')">Amazon answered \u2192</button>
      </div>`;
    } else if (_cd !== null) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#f5a62326,#f5a62310);border-bottom:2px solid var(--c-amber)">
        <span class="rc-alert-ico" style="background:#f5a62322;color:var(--c-amber)">!</span>
        <span style="flex:1;color:var(--c-amber);font-size:12px;font-weight:700">${_cd} days of silence on case${_cse?.id?` ${_cse.id}`:''} \u2014 chase it</span>
        ${_cse?.id?`<a href="${SC_CASE(_cse.id)}" target="_blank" style="background:#f5a62322;border:1px solid #f5a62366;color:var(--c-amber);border-radius:6px;padding:3px 10px;font-size:11px;font-weight:700;text-decoration:none" onclick="event.stopPropagation()">Open case \u2197</a>`:''}
        <button class="rc-do" style="background:#3dd68c22;border-color:#3dd68c66;color:var(--c-green)" onclick="event.stopPropagation();caseAnswered('${r.id}')">Amazon answered \u2192</button>
      </div>`;
    }
  }
  // MSC rejected — show the 30-day clock, and NOTHING to do until it runs out.
  if (r.status==='mscdenied') {
    const w = mscWaitState(r);
    if (w && !w.ready) {
      const pct = Math.max(0, Math.min(100, ((w.waitDays - w.daysLeft) / w.waitDays) * 100));
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#4d8ef026,#4d8ef010);border-bottom:1px solid #4d8ef066">
        <span class="rc-alert-ico" style="background:#4d8ef022;color:var(--c-blue)">\u23f1</span>
        <span style="flex:1;color:var(--c-blue);font-size:12px;font-weight:700">MSC WAIT \u2014 ${w.daysLeft} day${w.daysLeft!==1?'s':''} remaining
          <span style="font-weight:500;color:var(--text2)">\u00b7 rejected ${fmtDate(w.rejectedOn)} \u00b7 you can update it on ${fmtDate(w.eligibleOn)}</span></span>
        <span class="msc-wait-bar" title="${w.waitDays - w.daysLeft} of ${w.waitDays} days"><span style="width:${pct.toFixed(1)}%"></span></span>
      </div>`;
    } else if (w && w.ready && w.windowClosed) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,color-mix(in srgb, var(--red) 15%, transparent),color-mix(in srgb, var(--red) 6%, transparent));border-bottom:2px solid var(--red)">
        <span class="rc-alert-ico" style="background:color-mix(in srgb, var(--red) 13%, transparent);color:var(--red)">\u2715</span>
        <span style="flex:1;color:var(--red);font-size:12px;font-weight:700">60-day window closed \u2014 a new MSC won't be accepted
          <span style="font-weight:500;color:var(--text2)">\u00b7 the wait ended ${fmtDate(w.eligibleOn)} but the claim window shut first \u00b7 escalate or write it off</span></span>
      </div>`;
    } else if (w && w.ready) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#f5a62326,#f5a62310);border-bottom:2px solid var(--c-amber)">
        <span class="rc-alert-ico" style="background:#f5a62322;color:var(--c-amber)">\u21bb</span>
        <span style="flex:1;color:var(--c-amber);font-size:12px;font-weight:700">MSC UPDATE DUE \u2014 update MSC now
          <span style="font-weight:500;color:var(--text2)">\u00b7 the ${w.waitDays}-day wait ended ${w.overdueBy?fmtDate(w.eligibleOn)+' ('+w.overdueBy+'d ago)':'today'}${w.lastValue?' \u00b7 last submitted '+fmtMoney(w.lastValue):''}</span></span>
        <a href="https://sellercentral.amazon.co.uk/inventory-reimbursement/cost-management" target="_blank" style="background:#f5a62322;border:1px solid #f5a62366;color:var(--c-amber);padding:5px 11px;border-radius:6px;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap">MSC Portal \u2197</a>
        <button class="rc-do" style="background:#f5a62322;border-color:#f5a62366;color:var(--c-amber)" onclick="event.stopPropagation();openAddMsc('${r.id}')">Log attempt #${w.nextNo} \u2192</button>
      </div>`;
    }
  }
  if (r.status==='reimbpending') {
    if (daysSinceStatusChange!==null && daysSinceStatusChange>=5) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#06b6d426,#06b6d410);border-bottom:2px solid var(--c-cyan-alt)">
        <span class="rc-alert-ico" style="background:#06b6d422;color:var(--c-cyan-alt)">£</span>
        <span style="flex:1;color:var(--c-cyan-alt);font-size:12px;font-weight:700">${daysSinceStatusChange} days — check Amazon, reimbursement should have reflected</span>
        <button class="rc-do" style="background:#06b6d422;border-color:#06b6d466;color:var(--c-cyan-alt)" onclick="event.stopPropagation();markReimbursed('${r.id}')">Mark reimbursed →</button>
        ${r.reimbid?`<a href="https://sellercentral.amazon.co.uk/reportcentral/REIMBURSEMENTS/0/%7B%22filters%22:[%22%22,%22%22,%22${r.reimbid}%22,%22%22],%22pageOffset%22:1,%22searchDays%22:365%7D" target="_blank" style="background:#06b6d422;border:1px solid #06b6d455;color:var(--c-cyan-alt);padding:5px 11px;border-radius:6px;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap">Check Reimb ↗</a>`:''}
      </div>`;
    }
  }

  const alertHtml = urgencyAlert || (sc.alert ? (() => {
    const txt = sc.alert.text;
    const m = txt.match(/^(\S+)\s+(.*)$/);
    const ico = m ? m[1] : '•';
    const body = m ? m[2] : txt;
    const act = reimbNextAction(r);
    const actBtn = act ? `<button class="rc-do" style="background:${withAlpha(col,'22')};border-color:${withAlpha(col,'66')};color:${col}" onclick="event.stopPropagation();${act.call}">${act.label} →</button>` : '';
    return `
    <div class="rc-alert" style="background:linear-gradient(90deg,${withAlpha(col,'1f')},${withAlpha(col,'0d')});border-bottom:2px solid ${withAlpha(col,'66')}">
      <span class="rc-alert-ico" style="background:${withAlpha(col,'22')};color:${col}">${ico}</span>
      <span style="flex:1;color:${col};font-size:12px;font-weight:600">${body}</span>
      ${actBtn}
    </div>`;
  })() : '');

  // Case ID
  const latestCase = (r.cases||[]).slice(-1)[0];
  const caseDisplay = latestCase?.id
    ? `<a href="https://sellercentral.amazon.co.uk/cu/case-dashboard/view-case?caseID=${latestCase.id}" target="_blank" style="color:var(--blue);font-family:var(--mono);font-size:12px;text-decoration:none" onclick="copyText('${latestCase.id}')">${latestCase.id} ↗</a>`
    : `<span style="color:var(--text3)">--</span>`;

  // COG is per unit, so a card covering N units is exposed for N × COG.
  const rcUnits = r.qord || 1;
  const cogTotal = +(cog * rcUnits).toFixed(2);
  const shortfallTotal = cogTotal - ramt;
  const shortfallDisplay = cog>0&&ramt>0
    ? (shortfallTotal>0.01 ? `<span style="color:var(--red);font-weight:700">-${fmtMoney(shortfallTotal)}</span>` : `<span style="color:var(--c-green);font-weight:700">None ✓</span>`)
    : `<span style="color:var(--text3)">--</span>`;

  // COG/Reimb display
  const cogDisplay = cog>0 ? `<span style="color:var(--c-amber);font-weight:700">${fmtMoney(cog)}</span>` : `<span style="color:var(--text3)">--</span>`;
  const ramtDisplay = ramt>0 ? `<span style="color:var(--c-green);font-weight:700">${fmtMoney(ramt)}</span>` : `<span style="color:var(--text3)">--</span>`;

  // Reupdate / Next MSC update
  const reupdateOverdueDays = r.reupdate && r.reupdate < today ? Math.ceil((new Date()-new Date(r.reupdate))/86400000) : 0;
  const reupdateHtml = r.reupdate
    ? (r.reupdate<=today
        ? `<span style="color:var(--red);font-weight:700">⚠ ${fmtDate(r.reupdate)}</span><span style="display:inline-block;background:color-mix(in srgb, var(--red) 13%, transparent);border:1px solid color-mix(in srgb, var(--red) 40%, transparent);color:var(--red);border-radius:4px;padding:1px 5px;font-size:10px;font-weight:700;margin-left:6px">${reupdateOverdueDays}d overdue</span>`
        : `<span style="color:var(--c-amber)">⏰ ${fmtDate(r.reupdate)}</span>`)
    : `<span style="color:var(--text3)">--</span>`;

  // Age / deadline
  const daysOpen = r.darr ? Math.ceil((new Date()-new Date(r.darr))/86400000) : null;
  const d60 = deadline60(r);
  const ageLabel = d60===null?'Closed ✓':d60<=0?'Expired':d60+'d left';
  const ageColor = d60===null?'var(--c-green)':d60<=0?'var(--red)':d60<=14?'var(--c-amber)':'var(--c-green)';

  // Right sidebar per state
  let rightContent = '';
  if(r.status==='reimbpending'){
    const d = _daysInStatus, wait = SETTINGS.reimbVerifyDays||5;
    const late = d!==null && d>=wait;
    rightContent = `<div class="rc-right-label">Waiting on payment</div>
      <div class="rc-right-val" style="color:${late?'var(--c-amber)':'var(--c-cyan-alt)'}">${d!==null?d+'d':'--'}</div>
      <div class="rc-right-sub">${late?`\u26a0 Amazon normally pays within 3\u2013${wait} days \u2014 check and close it`:`Amazon usually pays within 3\u2013${wait} days`}</div>`;
  } else if(r.status==='transit'){
    rightContent = `<div class="rc-right-label">In transit</div>
      <div class="rc-right-val" style="color:var(--c-blue)">\u2192</div>
      <div class="rc-right-sub">Not arrived at BDL yet</div>`;
  } else if(r.status==='checkdiscord'){
    rightContent = `<div class="rc-right-label">Days at BDL</div>
      <div class="rc-right-val" style="color:var(--c-amber)">${daysOpen??'--'}</div>
      <div class="rc-right-sub">Waiting for the MSC to be started</div>`;
  } else if(r.status==='mscsubmit'||r.status==='mscreview'){
    rightContent = `<div class="rc-right-label">Days open</div><div class="rc-right-val" style="color:${col}">${daysOpen??'--'}</div><div class="rc-right-sub">Since arrival${r.status==='mscreview'?' · ~7 day SLA':''}</div>`;
  } else if(r.status==='mscapproved'){
    rightContent = `<div class="rc-right-label">Amazon agreed</div><div class="rc-right-val" style="color:var(--c-green)">100%</div><div class="rc-right-sub" style="color:var(--c-green)">of the claim \u2014 open a case to collect it</div>`;
  } else if(r.status==='mscreduced'){
    const _recTot = +(cogVal(r) * qtyOf(r)).toFixed(2);   // the whole claim, not one unit
    const p=_recTot>0?Math.min(999,Math.round((ramt/_recTot)*100)):0;
    rightContent=`<div class="rc-right-label">Recovery</div><div class="rc-right-val" style="color:var(--c-amber)">${p}%</div><div class="rc-right-sub">${fmtMoney(ramt)} of ${fmtMoney(_recTot)}</div><div style="background:var(--bg5);border-radius:4px;height:8px;margin-top:8px;overflow:hidden"><div style="background:var(--c-amber);width:${p}%;height:100%;border-radius:4px;box-shadow:0 0 8px #f5a62344"></div></div>`;
  } else if(r.status==='mscdenied'){
    // NOT an expiring appeal window — it's a mandatory WAIT. When it ends we GAIN
    // the ability to update the MSC, so nothing here should read as a lost chance.
    const w = mscWaitState(r);
    const wait = SETTINGS.mscWaitDays || 30;
    let waitHtml;
    if (!w) {
      waitHtml = `<div style="font-size:11px;color:var(--red)">Enter the rejection date to start the ${wait}-day clock \u2193</div>`;
    } else if (!w.ready) {
      const pct = Math.max(0, Math.min(100, ((wait - w.daysLeft) / wait) * 100));
      waitHtml = `<div class="rc-right-val" style="color:var(--c-blue);font-size:22px;font-weight:800">${w.daysLeft}d</div>
        <div class="rc-right-sub">to wait \u00b7 can update ${fmtDate(w.eligibleOn)}</div>
        <div style="background:var(--bg5);border-radius:4px;height:8px;margin-top:8px;overflow:hidden"><div style="background:var(--c-blue);width:${pct.toFixed(1)}%;height:100%;border-radius:4px"></div></div>`;
    } else {
      waitHtml = `<div class="rc-right-val" style="color:var(--c-amber);font-size:17px;font-weight:800">UPDATE DUE</div>
        <div class="rc-right-sub">wait ended ${fmtDate(w.eligibleOn)}${w.overdueBy?` \u00b7 ${w.overdueBy}d ago`:''}</div>`;
    }
    rightContent = `
      <div class="rc-right-label">MSC rejected on</div>
      <input type="date" class="rc-msc-date-input" style="border-color:color-mix(in srgb, var(--red) 27%, transparent);color:var(--text);margin-bottom:8px"
        value="${r.dmsc_checked||w?.rejectedOn||''}"
        onchange="setMscRejectionDate('${r.id}', this.value)"
        title="The date Amazon rejected the MSC. The ${wait}-day wait is worked out from this.">
      <div class="rc-right-label" style="margin-top:4px">${wait}-day MSC wait</div>
      ${waitHtml}
      <div class="rc-right-sub" style="margin-top:8px;font-size:11px;color:var(--text2);line-height:1.5">Amazon won't accept an update until the wait is over. It'll appear in your queue on the day \u2014 you decide the new figure then.</div>`;
  } else if(r.status==='mscneedsdoc'){
    rightContent = `<div class="rc-right-label">Blocked</div><div class="rc-right-val" style="color:var(--c-purple);font-size:16px">Invoice needed</div><div class="rc-right-sub">Find in purchase sheet</div>`;
  } else if(r.status==='caseopen'){
    const d = _daysInStatus;
    const chase = d!==null && d>=5;
    rightContent = `<div class="rc-right-label">Days since case opened</div><div class="rc-right-val" style="color:${chase?'var(--c-amber)':'var(--c-cyan)'}">${d!==null?d+'d':'--'}</div><div class="rc-right-sub" style="${chase?'color:var(--c-amber)':''}">${chase?'⚠ Past Amazon SLA — chase the case':'Amazon support SLA ~3-5 days'}</div>`;
  } else if(r.status==='escalated'){
    // "Escalated to Jack" means JACK must act — it is not a waiting room.
    const d = _daysInStatus, max = SETTINGS.escalatedMaxDays||14;
    const over = d!==null && d>max, warn = d!==null && d>max-4;
    const col = over?'var(--red)':warn?'var(--c-amber)':'var(--c-pink)';
    rightContent = `<div class="rc-right-label">Waiting on Jack</div>
      <div class="rc-right-val" style="color:${col}">${d!==null?d+'d':'--'}</div>
      <div class="rc-right-sub" style="color:${col}">${over?`\u26a0 ${d-max}d over the ${max}-day limit`:(d===max?'Due today \u2014 last day':warn?`Due in ${max-d}d`:`Limit ${max} days`)}</div>
      <button class="btn btn-sm rc-md" onclick="event.stopPropagation();openMdMessage('${r.id}')">${r.md_message ? 'Open' : 'Write'} the MD message</button>
      <div class="rc-esc-track"><span style="width:${d!==null?Math.min(100,Math.round(d/max*100)):0}%;background:${col}"></span></div>`;
  } else if(r.status==='mdsent'){
    const d = _daysInStatus, max = SETTINGS.mdResponseMaxDays||14;
    const over = d!==null && d>max;
    const col = over?'var(--red)':'var(--c-purple-alt)';
    rightContent = `<div class="rc-right-label">Waiting on MD</div>
      <div class="rc-right-val" style="color:${col}">${d!==null?d+'d':'--'}</div>
      <div class="rc-right-sub" style="color:${col}">${over?`\u26a0 ${d-max}d with no reply \u2014 chase it`:'Jack has done his part'}</div>
      <div class="rc-esc-track"><span style="width:${d!==null?Math.min(100,Math.round(d/max*100)):0}%;background:${col}"></span></div>`;
  }

  // Jack, 3 Sep: "can we add a waiting on jack button/stats."
  //
  // A claim blocked on Jack is blocked on Jack whatever stage it sits at, so this
  // takes the panel over \u2014 same as the MD wait does. Nothing is lost: the stage
  // age is still on the stepper ("Case / Claim 20d"), and the panel now answers
  // the question that actually stops the work, which the stage age does not.
  const _njp = needsJack(r);
  if (_njp) {
    const d = jackWaitDays(r), max = SETTINGS.jackResponseMaxDays || 3;
    const over = d !== null && d > max;
    const col = over ? 'var(--red)' : 'var(--c-pink)';
    rightContent = `<div class="rc-right-label">Waiting on Jack</div>
      <div class="rc-right-val" style="color:${col}">${d!==null?d+'d':'--'}</div>
      <div class="rc-right-sub" style="color:${col}" title="${esc(_njp.text)}">${over?`\u26a0 ${d-max}d over \u2014 chase him`:'\u201c'+esc((_njp.text||'').slice(0,46))+((_njp.text||'').length>46?'\u2026':'')+'\u201d'}</div>
      <div class="rc-esc-track"><span style="width:${d!==null?Math.min(100,Math.round(d/max*100)):0}%;background:${col}"></span></div>`;
  }

  const showMscDate = ['mscreview','mscsubmit'].includes(r.status);
  const _panel = reimbPanelSplit(r, col);
  // Same sentence the detail popup shows, so the card and the popup always agree.
  const _nextStep = (()=>{ try { return renderSteps(r); } catch(e) { return ''; } })();
  // MSC_STATUS_LIST doubles as the filter chips, so it carries entries that are
  // views rather than statuses. The chips already strip them; this dropdown never
  // did, and picking one wrote a status no page could show — which is how a live
  // claim went missing on 4 Sep. Only real statuses are offered.
  const statusOpts = MSC_STATUS_LIST.filter(s=>ALL_STATUSES.includes(s.v))
    .map(s=>`<option value="${s.v}"${r.status===s.v?' selected':''}>${s.l}</option>`).join('');

  return `
  <div class="${cardCls}" data-id="${r.id}" data-search="${cardSearch}">
    <div data-product="${r.name}" data-asin="${r.asin}" data-removid="${r.oid}"></div>
    ${alertHtml}
    ${(()=>{const n=needsJack(r);if(!n)return '';const d=jackWaitDays(r);
      return `<div class="rc-jackask"><span class="rc-jackask-ico">\u23f8</span>
        <span class="rc-jackask-m"><b>Waiting on Jack</b> \u00b7 asked ${d===0?'today':d+' day'+(d!==1?'s':'')+' ago'}
        <em>\u201c${esc(n.text)}\u201d</em></span>
        <button class="rc-jackask-go" onclick="event.stopPropagation();clearJackFlag('${r.id}')"
          title="You have what you needed \u2014 put it back on your list">\u2713 Got it \u2014 carry on</button>
        <button class="rc-jackask-ed" onclick="event.stopPropagation();askJackFor('${r.id}')" title="Change what you asked for">Edit</button></div>`;})()}
    <div class="rc-header">
      <div class="rc-header-left">
        <div class="rc-name">${r.name}</div>
        <div class="rc-lastact">${(()=>{ const la = lastActionedAt(r), s = snoozeInfo(r);
          // The header has the room the chip does not, so it spells the whole thing
          // out: when it was put down, how long for, and what is left to run.
          const snz = s ? ` \u00b7 <span style="color:var(--c-amber)">snoozed ${fmtDate(s.since)}${s.by?` by ${esc(s.by)}`:''}${s.totalDays?` for ${s.totalDays}d`:''} \u00b7 ${s.leftLabel} (back ${fmtDate(s.until)})</span>` : '';
          return la ? `Last actioned <b>${fmtDateTime(la)}</b>${snz}`
                    : `<span style="color:var(--text3)">Never actioned</span>${snz}`; })()}</div>
        <div class="rc-meta">
          <span style="font-size:9.5px;color:var(--text2);font-weight:600">ASIN</span><button class="rc-copy" onclick="copyText('${r.asin}',this)" title="Click to copy">${r.asin}</button>
          ${r.fnsku?`<span style="font-size:9.5px;color:var(--text2);font-weight:600;margin-left:2px">FNSKU</span><button class="rc-copy" onclick="copyText('${r.fnsku}',this)" title="Click to copy">${r.fnsku}</button>`:''}
          ${r.sku?`<span style="font-size:9.5px;color:var(--text2);font-weight:600;margin-left:2px">SKU</span><button class="rc-copy" onclick="copyText('${r.sku}',this)" title="Click to copy">${r.sku}</button>`:''}
          ${r.oid?`<a class="rc-oid" href="https://sellercentral.amazon.co.uk/recoveryui/removal-order/detail?sourceRemovalOrderId=${r.oid}" target="_blank">${r.oid} ↗</a>`:''}
          <a href="https://sellercentral.amazon.co.uk/inventory-reimbursement/cost-management" target="_blank" style="font-size:9.5px;font-weight:700;color:var(--amber);background:var(--amber-bg);border:1px solid color-mix(in srgb, var(--amber) 27%, transparent);border-radius:4px;padding:1px 7px;text-decoration:none;margin-left:4px;transition:all .12s" onmouseover="this.style.borderColor='var(--amber)'" onmouseout="this.style.borderColor='color-mix(in srgb, var(--amber) 27%, transparent)'">MSC ↗</a>
        </div>
      </div>
      <div class="rc-tags">${(()=>{ const n = needsJack(r); if (!n) return '';
        const d = jackWaitDays(r);
        return `<span class="rc-tag rc-jacktag" title="Waiting on Jack &mdash; &quot;${esc(n.text)}&quot; · asked ${d===0?'today':d+' day'+(d!==1?'s':'')+' ago'}">⏸ WAITING ON JACK${d?` · ${d}d`:''}</span>`; })()}${codeTag}${qtyOf(r)>1?`<span class="rc-tag" style="background:var(--cyan-bg);color:var(--cyan);border:1px solid var(--cyan-dim)" title="This claim covers ${r.qord} units">×${r.qord} units</span>`:''}${reasonTag}<span style="position:relative;display:inline-block"><span class="rc-tag rc-statustag" style="background:${withAlpha(col,'1f')};color:${col};border:1px solid ${withAlpha(col,'55')}" onclick="event.stopPropagation();toggleStatusPop('${r.id}')" title="Click to change status"><span class="rc-tag-dot" style="background:${col};box-shadow:0 0 6px ${col}"></span>${sc.label}<span class="rc-pop-chev">▾</span></span>${reimbStatusPopover(r)}</span></div>
    </div>
    <div class="rc-topbars">
      <div class="rc-progress">
        <div class="rc-steps">
          ${pipeTrack}
          <div class="rc-steps-row">${stepDots}</div>
        </div>
      </div>
      ${timelineHtml}
    </div>
    <div class="rc-body">

      <div class="rc-sec rc-sec-status" style="--sec:${col}">
        <div class="rc-sec-rail"><span class="rc-sec-eye">Status</span><span class="rc-sec-nm">Where it is</span></div>
        <div class="rc-sec-main rc-statusgrid">
          <div class="rc-statuscol rc-statusstate">
            ${rightContent}
            ${showMscDate && r.status!=='mscdenied' ? `<div class="rc-right-label" style="margin-top:9px">Next MSC update date</div><input type="date" class="rc-msc-date-input" style="border-color:${withAlpha(col,'44')};color:${col}" value="${r.reupdate||''}" onchange="upd('${r.id}','reupdate',this.value);renderReimb()">` : ''}
          </div>
          ${_nextStep ? `<div class="rc-statuscol rc-statusnext">
            <div class="rc-right-label">Do this next</div>
            ${_nextStep}
          </div>` : ''}
          <div class="rc-statuscol rc-statusact">${_panel.tail}</div>
        </div>
      </div>

      ${_panel.ladder.trim() ? `<div class="rc-sec" style="--sec:var(--c-blue)">
        <div class="rc-sec-rail"><span class="rc-sec-eye">MSC</span><span class="rc-sec-nm">Attempt history</span></div>
        <div class="rc-sec-main rc-ladsec">${_panel.ladder}${sameAsinHistoryHtml(r)}</div>
      </div>` : ''}

      <div class="rc-sec" style="--sec:var(--c-amber)">
        <div class="rc-sec-rail"><span class="rc-sec-eye">Financials</span><span class="rc-sec-nm">Money at risk</span></div>
        <div class="rc-sec-main">
          <label class="rc-f"><span class="rc-f-l">Units claiming</span>
            <span class="rc-f-v"><span style="color:${rcUnits>1?'var(--cyan)':'var(--text2)'};font-weight:700">${rcUnits}</span>
              <input class="inl-input rc-f-in" type="number" min="1" step="1" value="${rcUnits}" title="How many units this claim covers" onchange="upd('${r.id}','qord',Math.max(1,Math.round(+this.value)||1));this.value=qtyOf(DB.find(x=>x.id==='${r.id}'));flashSaved(this);renderReimb()"></span></label>
          <label class="rc-f"><span class="rc-f-l">Cost of goods${rcUnits>1?' · per unit':''}</span>
            <span class="rc-f-v">${cogDisplay}
              <input class="inl-input rc-f-in" type="number" step="0.01" value="${cog||''}" placeholder="0.00" onchange="upd('${r.id}','cog',+this.value);flashSaved(this);renderReimb()"></span></label>
          ${rcUnits>1&&cog>0?`<div class="rc-f"><span class="rc-f-l">Total COG</span>
            <span class="rc-f-v"><span style="color:var(--c-amber);font-weight:800">${fmtMoney(cogTotal)}</span><span style="color:var(--text3);font-size:10.5px">${rcUnits} × ${fmtMoney(cog)}</span></span></div>`:''}
          <label class="rc-f"><span class="rc-f-l">Reimbursed</span>
            <span class="rc-f-v">${ramtDisplay}
              <input class="inl-input rc-f-in" type="number" step="0.01" value="${ramt||''}" placeholder="0.00" onchange="upd('${r.id}','ramt',+this.value);flashSaved(this);renderReimb()"></span></label>
          <div class="rc-f"><span class="rc-f-l">Shortfall <span style="color:var(--text3);font-weight:500">auto</span></span>
            <span class="rc-f-v rc-f-calc">${shortfallDisplay}</span></div>
          <div class="rc-f rc-f-hist">${mscAsinHintHtml(r, cog)}</div>
        </div>
      </div>

      <div class="rc-sec" style="--sec:var(--c-cyan)">
        <div class="rc-sec-rail"><span class="rc-sec-eye">Case data</span><span class="rc-sec-nm">Claim tracking</span></div>
        <div class="rc-sec-main">
          <div class="rc-f"><span class="rc-f-l">Removed by Amazon</span>
            <span class="rc-f-v rc-f-calc" style="font-variant-numeric:tabular-nums" title="The removal date from Seller Central \u2014 the 60-day claim window runs from here">${r.dsub ? fmtDate(r.dsub) : '<span style=\"color:var(--text3)\">--</span>'}</span></div>
          <div class="rc-f"><span class="rc-f-l">Checked in</span>
            <span class="rc-f-v rc-f-calc" style="font-variant-numeric:tabular-nums">${fmtDate(r.checking_date||r.darr||r.dsub)}</span></div>
          <div class="rc-f"><span class="rc-f-l">Next MSC update</span>
            <span class="rc-f-v rc-f-calc">${(()=>{
              if (r.reupdate) return reupdateHtml;
              const w = mscWaitState(r);   // fall back to the date the 30-day rule works out
              if (!w) return reupdateHtml;
              return `<span style="color:${w.ready?'var(--c-amber)':'var(--c-blue)'}" title="Worked out from the rejection on ${fmtDate(w.rejectedOn)}">${fmtDate(w.eligibleOn)}</span><span style="color:var(--text3);font-size:10px">derived</span>`;
            })()}</span></div>
          <label class="rc-f"><span class="rc-f-l">Amazon case ID</span>
            <span class="rc-f-v"><input class="inl-input rc-f-in" type="text" value="${latestCase?.id||''}" placeholder="Enter case ID" style="font-family:var(--mono);text-align:left" onchange="saveCaseId('${r.id}', this.value)">${latestCase?.id ? `<a href="https://sellercentral.amazon.co.uk/cu/case-dashboard/view-case?ref=sc_cd_lobby_vc_v3&ie=UTF&caseID=${latestCase.id}" target="_blank" class="rc-f-go" style="color:var(--blue)">Open ↗</a>` : ''}</span></label>
          <label class="rc-f"><span class="rc-f-l">Reimbursement ID</span>
            <span class="rc-f-v"><input class="inl-input rc-f-in" type="text" value="${r.reimbid||''}" placeholder="e.g. 8318367312" style="font-family:var(--mono);text-align:left" onchange="upd('${r.id}','reimbid',this.value);flashSaved(this);renderReimb()">${r.reimbid ? `<a href="https://sellercentral.amazon.co.uk/reportcentral/REIMBURSEMENTS/0/%7B%22filters%22:[%22%22,%22%22,%22${r.reimbid}%22,%22%22],%22pageOffset%22:1,%22searchDays%22:365%7D" target="_blank" class="rc-f-go" style="color:var(--green)">View ↗</a>` : ''}</span></label>
        </div>
      </div>

      <div class="rc-sec" style="--sec:var(--c-purple)">
        <div class="rc-sec-rail"><span class="rc-sec-eye">Documents</span><span class="rc-sec-nm">Evidence</span></div>
        <div class="rc-sec-main rc-evsec">
          ${(() => {
            const links = evidenceLinks(r);
            const live  = links.filter(l => l && !l.gone);
            const goneN = links.length - live.length;
            const pics  = live.reduce((t, l) => t + (typeof l.files === 'number' ? l.files : 0), 0);
            const inv   = (r.invoice_link || '').trim();
            const invNeeded = r.status === 'mscneedsdoc';

            // The verdict. This is the half-second answer while scrolling 70 cards.
            const wordsOnly = live.length && !hasEvidencePhotos(r);
            const verdict = wordsOnly
              ? `<span class="ev-v need"><span class="ev-v-i">!</span>
                   <span class="ev-v-t"><b>Photos needed</b><em>${live.length} message${live.length !== 1 ? 's' : ''} linked, but only words so far</em></span></span>`
              : live.length
              ? `<span class="ev-v ok"><span class="ev-v-i">\u2713</span>
                   <span class="ev-v-t"><b>Evidence in</b>
                     <em>${live.length} message${live.length !== 1 ? 's' : ''}${pics ? ` \u00b7 ${pics} photo${pics !== 1 ? 's' : ''}` : ''}${goneN ? ` \u00b7 ${goneN} deleted` : ''}</em></span></span>`
              : `<span class="ev-v need"><span class="ev-v-i">!</span>
                   <span class="ev-v-t"><b>Evidence required</b>
                     <em>${goneN ? (goneN === 1 ? 'the only message was deleted in Discord' : `all ${goneN} messages were deleted in Discord`) : 'paste the Discord message link'}</em></span></span>`;

            // One chip per message. The chip body is the Open button; the two
            // destructive controls stay worded and visible — a VA must never have
            // to hover to discover how to undo a wrong link.
            const chips = links.map((l, i) => {
              const also = sharedWith(l.url, r.id);
              const shown = also.slice(0, 2), extra = also.length - shown.length;
              return `
                <div class="ev-c${l.gone ? ' gone' : ''}">
                  <button class="ev-c-open" title="${l.gone ? 'This message was deleted in Discord \u2014 opening it may find nothing. The record is kept on purpose.' : 'Open this message in Discord'}"
                    onclick="event.stopPropagation();openDiscordWithLink('${l.url}')">
                    <span class="ev-c-dot"></span>
                    <span class="ev-c-dc">Discord</span>
                    <span class="ev-c-m">${evChipMeta(l)}</span>
                    <span class="ev-c-go">\u2197</span>
                  </button>
                  <button class="ev-c-b" title="Copy the Discord link itself" onclick="event.stopPropagation();copyText('${l.url}');flashSaved('Discord link copied')">Copy link</button>
                  ${also.length ? `<span class="ev-c-tag box" title="Your Discord message named more than one claim, so this photo set is evidence for the whole box and is attached to every claim it names. It is on this claim AND on ${esc(also.join(', '))} \u2014 that is correct, not a mix-up.">\u25a3 also on ${esc(shown.join(' '))}${extra > 0 ? ` +${extra}` : ''}</span>` : ''}
                  ${l.gone ? `<span class="ev-c-tag del" title="The Discord message was deleted${l.goneAt ? ' on ' + fmtDate(String(l.goneAt).slice(0,10)) : ''}. The record is kept so nothing disappears without trace, but it no longer counts as evidence.">Deleted</span>` : ''}
                  ${l.flag ? `<span class="ev-c-tag del" title="Read the post again before using it. Nothing has been moved.">${esc(l.flag)}</span>` : ''}
                  ${l.how === 'manual' ? `<span class="ev-c-hand" title="Linked here by hand, not matched by the bot">by hand</span>` : ''}
                  <button class="ev-c-b" title="Wrong claim? Move it straight onto the right one" onclick="event.stopPropagation();reassignEvidence('${r.id}',${i})">Wrong claim →</button>
                  <button class="ev-c-b" title="Not sure whose it is? Send it back to the Unmatched queue to place later" onclick="event.stopPropagation();moveEvidence('${r.id}',${i})">Move</button>
                  <button class="ev-c-b x" title="Remove this link from the claim" onclick="event.stopPropagation();removeEvidenceLink('${r.id}',${i})">\u00d7</button>
                </div>`;
            }).join('');

            const adder = links.length
              ? `<div class="ev-add ev-add-min">
                   <button class="ev-addbtn" title="A second message for the same claim \u2014 more photos, or the box shot" onclick="event.stopPropagation();this.parentElement.classList.add('open');this.parentElement.querySelector('input').focus()">+ link</button>
                   <input class="inl-input ev-in" type="text" placeholder="Paste another message link"
                     onclick="event.stopPropagation()"
                     onkeydown="if(event.key==='Enter'){event.preventDefault();addEvidenceLink('${r.id}',this)}"
                     onblur="addEvidenceLink('${r.id}',this)"></div>`
              : `<div class="ev-add ev-add-lead">
                   <input class="inl-input ev-in" type="text" placeholder="Paste the Discord message link"
                     onclick="event.stopPropagation()"
                     onkeydown="if(event.key==='Enter'){event.preventDefault();addEvidenceLink('${r.id}',this)}"
                     onblur="addEvidenceLink('${r.id}',this)"
                     title="Right-click the message in Discord \u2192 Copy Message Link \u2192 paste here"></div>`;

            // The old right-hand column, reduced to one pill that sizes itself.
            const invoice = inv
              ? `<span class="ev-inv has">
                   <button class="ev-inv-b main" title="Open the supplier invoice" onclick="event.stopPropagation();window.open('${inv}','_blank')">\u25a4 Invoice \u2197</button>
                   <button class="ev-inv-b" title="Download it straight from Drive" onclick="event.stopPropagation();window.open(driveDownloadUrl('${inv}'),'_blank')">\u2193</button>
                   <button class="ev-inv-b" title="Replace the invoice link" onclick="event.stopPropagation();this.closest('.ev-inv').classList.add('edit');this.closest('.ev-inv').querySelector('input').focus()">\u270e</button>
                   <input class="inl-input ev-inv-in" type="text" value="${esc(inv)}" placeholder="Paste Google Drive link"
                     onclick="event.stopPropagation()" onchange="upd('${r.id}','invoice_link',this.value);flashSaved(this);renderReimb()"></span>`
              : `<span class="ev-inv${invNeeded ? ' needed edit' : ''}">
                   <button class="ev-inv-b main" title="Attach the supplier invoice (optional)" onclick="event.stopPropagation();this.closest('.ev-inv').classList.add('edit');this.closest('.ev-inv').querySelector('input').focus()">\u25a4 + Invoice link</button>
                   <input class="inl-input ev-inv-in" type="text" placeholder="${invNeeded ? 'Paste the supplier invoice link \u2014 Amazon needs it to look at this claim' : 'Paste the supplier invoice link (Google Drive)'}"
                     onclick="event.stopPropagation()" onchange="upd('${r.id}','invoice_link',this.value);flashSaved(this);renderReimb()"></span>`;

            return `<div class="ev-bar${live.length ? '' : ' need'}">
                ${verdict}
                <div class="ev-chips">${chips}${adder}</div>
                ${invoice}
              </div>
              ${evidenceColumnsReady() ? '' : `<div class="ev-warn">\u26a0 Not saving yet \u2014 the two evidence columns are missing from Supabase. Links and text will vanish on refresh until the SQL is run.</div>`}`;
          })()}
          <label class="rc-note-wrap">
            <span class="rc-note-l">What was written in Discord<em>feeds the Case Generator \u2014 nobody rewrites it for Amazon</em></span>
            <textarea class="ev-note" placeholder="Paste what you wrote in Discord, or add anything Sarah needs to know \u2014 optional"
              onchange="upd('${r.id}','rmv_evidence_note',this.value);flashSaved(this)">${(r.rmv_evidence_note||'').replace(/</g,'&lt;')}</textarea>
          </label>
          ${r.damage?`<div class="rc-f rc-f-wide"><span class="rc-f-l">Damage notes</span><span class="rc-f-v rc-f-calc" style="justify-content:flex-start;font-weight:500">${r.damage}</span></div>`:''}
        </div>
      </div>

    </div>
    <div class="rc-footer">
      <button class="btn btn-sm btn-blue" onclick="navTo('case');setTimeout(()=>prefillCase('${r.id}'),150)">Case msg</button>
      <button class="btn btn-sm" onclick="openAddCase('${r.id}')">+ Case</button>
      ${(()=>{const _a=(r.msc_attempts||[]).filter(x=>x&&x.outcome);const _l=_a.length?_a[_a.length-1]:null;
        const _agreed=_l&&(_l.outcome==='approved'||_l.outcome==='approved-reduced');
        return _agreed
          ? `<button class="btn btn-sm" style="opacity:.4" title="The MSC is already agreed \u2014 nothing to log here. Only needed again if Amazon reopens the cost." onclick="event.stopPropagation();openAddMsc('${r.id}')">+ MSC</button>`
          : `<button class="btn btn-sm" style="background:var(--amber-bg);border-color:var(--amber);color:var(--amber)" onclick="event.stopPropagation();openAddMsc('${r.id}')">+ MSC</button>`;})()}
      <button class="btn btn-sm" onclick="openDetail('${r.id}')">Details</button>
      <button class="btn btn-sm" onclick="moveReimbToActive('${r.id}')">← Active</button>
      <button class="btn btn-sm" style="background:#3dd68c22;border-color:#3dd68c55;color:var(--c-green);font-weight:600" onclick="markReimbursed('${r.id}')">✓ Reimbursed</button>
      <button class="btn btn-sm rc-loss" title="We are not getting this money. Records why and closes the claim into History." onclick="event.stopPropagation();takeTheLoss('${r.id}')">Take the loss</button>
      <input class="inl-input" style="flex:1;font-size:11px;min-width:0" value="${esc(r.mscnotes||'')}" placeholder="Notes / urgent action..." onchange="upd('${r.id}','mscnotes',this.value)">
    </div>
  </div>`;
}

const REASON_LABELS = {damaged:'Damaged',missing:'Missing',wrong:'Wrong item',nolpn:'No LPN',notracking:'No tracking',notarrived:'Never arrived',unknown:'To assess',
  // Amazon's own removal reasons, spelled out. "Expired" alone sat next to the
  // deadline counter and read as though the CLAIM had expired.
  'Expired':'Expired stock', 'expired':'Expired stock'};

function setReimbFilter(f) { REIMB_FILTER=f; renderReimb(); }

function openCaseLink(caseId){ if(caseId) window.open('https://sellercentral.amazon.co.uk/cu/case-dashboard/view-case?caseID='+caseId,'_blank'); }
function toggleStatusPop(id) {
  const pop = document.getElementById('pop-'+id);
  if (!pop) return;
  const isOpen = pop.classList.contains('open');
  document.querySelectorAll('.rc-pop.open').forEach(p=>p.classList.remove('open'));
  if (!isOpen) {
    pop.classList.add('open');
    const close = (e)=>{ if(!pop.contains(e.target)){ pop.classList.remove('open'); document.removeEventListener('click',close); } };
    setTimeout(()=>document.addEventListener('click',close),0);
  }
}

