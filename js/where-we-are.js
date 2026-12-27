function whereWeAreUpTo() {
  const age = r => r.status_changed_at ? Math.floor((Date.now()-new Date(r.status_changed_at))/86400000) : 0;
  const money = l => fmtMoney(l.reduce((a,r)=>a+cogVal(r)*qtyOf(r),0));
  const sum   = l => l.reduce((a,r)=>a+cogVal(r)*qtyOf(r),0);
  const A = DB.filter(r=>ACTIVE_STATUSES.includes(r.status));
  const R = DB.filter(r=>REIMB_STATUSES.includes(r.status));
  const H = DB.filter(r=>HIST_STATUSES.includes(r.status));
  const maxCase = SETTINGS.caseOpenMaxDays || 5;
  const b = t => `<b>${t}</b>`;
  const cog = l => l.reduce((a,x)=>a+cogVal(x.r||x)*((x.r||x).qord||1), 0);
  const pc  = (n,d) => d ? Math.round(n/d*100)+'%' : '—';
  const line = (txt,col) => `<div class="wwa-l"${col?` style="--c:${col}"`:''}>${txt}</div>`;

  const transit  = A.filter(r=>r.status==='transit');
  const arrived  = A.filter(r=>r.status==='arrived');
  const closeNow = R.filter(r=>r.status==='reimbpending');
  const actNow   = R.filter(r=>(['mscapproved','mscreduced'].includes(r.status)&&!(r.cases&&r.cases.length))
                             || r.status==='mscneedsdoc'
                             || (r.status==='mscdenied'&&mscWaitState(r)?.ready)
                             || (['mscreview','mscsubmit'].includes(r.status)&&age(r)>=5));
  const chase    = R.filter(r=>r.status==='caseopen'&&age(r)>=maxCase&&!(caseSnoozedUntil(r)>new Date().toISOString().slice(0,10)));
  const waiting  = R.filter(r=>(r.status==='caseopen'&&age(r)<maxCase)||(['mscreview','mscsubmit'].includes(r.status)&&age(r)<5));
  const notStart = R.filter(r=>r.status==='checkdiscord');
  const locked   = R.filter(r=>r.status==='mscdenied'&&mscWaitState(r)&&!mscWaitState(r).ready);
  const jack     = R.filter(r=>['escalated','mdsent'].includes(r.status));
  const expired  = R.filter(r=>claimExpired(r));
  const yours    = closeNow.length + actNow.length + chase.length;

  // ── HOW FAR ALONG IS EACH CLAIM ────────────────────────────────────────────
  // Five stages, plus a typical number of days still to run from each one, so the
  // question "how long until these are done" has an actual answer.
  const STAGE = [
    {k:'Not started',   c:'var(--c-purple)', left:daysToMoney('checkdiscord'), has:r=>r.status==='checkdiscord'},
    {k:'MSC submitted', c:'var(--c-blue)',   left:daysToMoney('mscreview'),     has:r=>['mscsubmit','mscreview'].includes(r.status)},
    {k:'Result in',     c:'var(--c-amber)',  left:daysToMoney('mscapproved'),   has:r=>['mscapproved','mscreduced','mscneedsdoc'].includes(r.status)},
    {k:'Waiting to retry', c:'var(--c-blue)', left:daysToMoney('mscdenied'),    has:r=>r.status==='mscdenied'},
    {k:'Case open',     c:'var(--c-cyan)',   left:daysToMoney('caseopen'),      has:r=>r.status==='caseopen'},
    {k:'Paying out',    c:'var(--c-green)',  left:daysToMoney('reimbpending'),  has:r=>r.status==='reimbpending'},
    {k:'With Jack',     c:'var(--c-pink)',   left:daysToMoney('escalated'),     has:r=>['escalated','mdsent'].includes(r.status)},
  ];
  // ── SAME BOARD, SEVEN DAYS AGO ─────────────────────────────────────────────
  const WK = SETTINGS.compareDays || 7;
  const then = daysAgoDate(WK);
  const wasOpen = [];      // {r, st} — claims that were in Reimbursements a week ago
  let cameIn = [], wentOut = [];
  DB.forEach(r=>{
    const was = statusAt(r, then);
    const nowH = HIST_STATUSES.includes(r.status);
    const wasR = was && REIMB_STATUSES.includes(was);
    const isR  = REIMB_STATUSES.includes(r.status);
    if (wasR) wasOpen.push({r, st:was});
    if (!was && isR) cameIn.push(r);                 // did not exist, now a claim
    else if (was && !wasR && isR) cameIn.push(r);    // was in transit, now a claim
    if (wasR && nowH) wentOut.push(r);               // finished and off the board
  });
  // wasOpen is claims only (used by the movement table); wasLive is the whole flow.
  const wasLive = [];
  DB.forEach(r=>{ const was = statusAt(r, then);
    if (was && !HIST_STATUSES.includes(was)) wasLive.push({r, st:was}); });
  const thenCount = wasOpen.length;
  const thenCog   = wasOpen.reduce((a,x)=>a+cogVal(x.r)*qtyOf(x.r),0);
  const nowCog    = sum(R);
  // How far along the route to money a status sits. Used to tell a claim that went
  // FORWARD from one that slid back — a rejection after an approval is not progress.
  const RANK = { transit:0, arrived:0, checkdiscord:1, mscsubmit:2, mscreview:2, mscdenied:2,
    mscneedsdoc:2.5, mscapproved:3, mscreduced:3, escalated:3.5, mdsent:3.5,
    caseopen:4, reimbpending:5 };
  const rankOf = st => HIST_STATUSES.includes(st) ? 6 : (RANK[st] ?? 1);

  // ── THE ONLY QUESTION THAT MATTERS: did last week's claims move? ───────────
  // New arrivals are deliberately kept out of this. A week where 38 boxes landed
  // is not a worse week — the test is whether the claims already in the pile got
  // pushed on, so those are counted on their own.
  const cohort  = wasOpen;                       // exactly the claims open WK days ago
  const done    = cohort.filter(x=>HIST_STATUSES.includes(x.r.status));
  const stillHere = cohort.filter(x=>REIMB_STATUSES.includes(x.r.status));
  const forward = stillHere.filter(x=>rankOf(x.r.status) >  rankOf(x.st));
  const back    = stillHere.filter(x=>rankOf(x.r.status) <  rankOf(x.st));
  const stuck   = stillHere.filter(x=>rankOf(x.r.status) === rankOf(x.st));
  const stuckOnYou = stuck.filter(x=>actNow.includes(x.r)||closeNow.includes(x.r)||chase.includes(x.r));
  const shifted = done.length + forward.length;
  const shiftedPct = cohort.length ? Math.round(shifted/cohort.length*100) : 0;
  const cohortCash = done.filter(x=>x.r.status==='reimbursed').reduce((a,x)=>a+Number(x.r.ramt||0),0);
  const moved = forward;                          // kept for the stage-delta wording

  const _ss = stageSampleNote();
  const stages = STAGE.map(st=>{
    const items = R.filter(st.has);
    const wasN  = wasOpen.filter(x=>st.has({status:x.st})).length;
    return {...st, n:items.length, cog:sum(items), items, wasN, delta:items.length-wasN};
  });
  const biggest = stages.slice().sort((a,b)=>b.n-a.n)[0];
  const avgLeft = R.length ? Math.round(stages.reduce((a,st)=>a+st.left*st.n,0)/R.length) : 0;
  const halfWay = stages.filter(st=>st.left<=14).reduce((a,st)=>a+st.n,0);

  // how fresh is the pile
  const fresh = R.filter(r=>age(r)<=3), mid = R.filter(r=>age(r)>3&&age(r)<=14), old = R.filter(r=>age(r)>14);

  const bar = stages.filter(st=>st.n).map(st=>
    `<span class="wwa-seg" style="width:${(st.n/R.length*100).toFixed(1)}%;background:${st.c}" title="${st.k}: ${st.n}"></span>`).join('');

  const stageRows = stages.filter(st=>st.n).map(st=>`
    <div class="wwa-srow">
      <span class="wwa-sdot" style="background:${st.c}"></span>
      <span class="wwa-sk">${st.k}</span>
      <span class="wwa-sn" style="color:${st.c}">${st.n}</span>
      <span class="wwa-sbar"><span style="width:${(st.n/R.length*100).toFixed(1)}%;background:${st.c}"></span></span>
      <span class="wwa-scog">${st.cog>0?fmtMoney(st.cog):'—'}</span>
      <span class="wwa-sdelta ${st.delta>0?'up':st.delta<0?'down':'flat'}" title="${st.wasN} here ${WK} days ago">${st.delta>0?'+'+st.delta:st.delta<0?st.delta:'—'}</span>
      <span class="wwa-sleft" title="Measured from ${_ss.n} recorded status changes">~${st.left}d to money</span>
    </div>`).join('');

  // ── WHEN DOES THE MONEY ACTUALLY COME BACK ────────────────────────────────
  // Each stage carries a typical number of days still to run. A claim inside a
  // 30-day wait cannot start running those down until the wait ends, so its clock
  // starts from the eligible date, not today.
  const leftFor = st => daysToMoney(st);
  const dueInDays = r => {
    const w = mscWaitState(r);
    // Inside a wait the clock only starts when the wait ends — but daysToMoney
    // already includes the full wait for mscdenied, so use the real days left.
    if (w && !w.ready) return w.daysLeft + daysToMoney('mscreview');
    return leftFor(r.status);
  };
  const BUCKET = [
    {k:'Within 7 days',  c:'var(--c-green)', t:d=>d<=7},
    {k:'8 to 30 days',   c:'var(--c-cyan)',  t:d=>d>7&&d<=30},
    {k:'Over a month',   c:'var(--c-amber)', t:d=>d>30},
  ];
  const live   = R.filter(r=>!claimExpired(r));
  const gone   = R.filter(r=>claimExpired(r));
  const due    = BUCKET.map(bk=>{ const items=live.filter(r=>bk.t(dueInDays(r))); return {...bk, n:items.length, cog:sum(items)}; });
  const soon   = due[0];

  // What has actually landed, week by week — the only number that is real money.
  const weekOf = n => { const a=new Date(); a.setHours(0,0,0,0); a.setDate(a.getDate()-n*7); const b=new Date(a); b.setDate(b.getDate()+7); return [a,b]; };
  const landed = [0,1,2,3].map(i=>{ const [a,b]=weekOf(i+1);
    const rows = DB.filter(r=>r.dreim && Number(r.ramt)>0 && new Date(r.dreim)>=a && new Date(r.dreim)<b);
    return { i, n:rows.length, amt:rows.reduce((x,r)=>x+Number(r.ramt||0),0) }; });
  const landedNow = landed[0], landedPrev = landed[1];
  const land4 = landed.reduce((a,x)=>a+x.amt,0);
  const maxLand = Math.max(1, ...landed.map(x=>x.amt));

  // Is the board getting closer to done, or further away?
  const daysNow  = live.reduce((a,r)=>a+dueInDays(r),0);
  const daysThen = wasOpen.reduce((a,x)=>a+leftFor(x.st),0);
  const avgThen  = thenCount ? Math.round(daysThen/thenCount) : 0;
  const closer   = avgThen - avgLeft;   // positive = each claim is nearer than it was

  // how long a finished claim actually took, start to money
  const cyc = DB.filter(r=>r.status==='reimbursed'&&r.dreim&&createdAt(r))
    .map(r=>Math.round((new Date(r.dreim)-createdAt(r))/86400000)).filter(d=>d>=0&&d<300).sort((a,b)=>a-b);
  const cycMed = cyc.length ? cyc[Math.floor(cyc.length/2)] : null;

  const approachingSoon = R.filter(r=>{const d=deadline60(r);return d!==null&&d>=0&&d<=14;}).length;
  // Confirmed money in over the same window \u2014 reimbursed records with a
  // reimbursement date inside it. This is banked, not forecast.
  const recWin = DB.filter(r=>r.dreim && Number(r.ramt)>0 && new Date(r.dreim) >= then);
  const recWinAmt = recWin.reduce((a,r)=>a+Number(r.ramt||0), 0);
  const prevFrom = daysAgoDate(WK*2);
  const recPrev = DB.filter(r=>r.dreim && Number(r.ramt)>0 && new Date(r.dreim) >= prevFrom && new Date(r.dreim) < then);
  const recPrevAmt = recPrev.reduce((a,r)=>a+Number(r.ramt||0), 0);

  // ── WHO IS EACH CLAIM SITTING WITH ────────────────────────────────────────
  // Pipeline stage names describe the paperwork. The question being asked is
  // whose turn it is, so the board is grouped by that instead: ours, Amazon's,
  // locked, Jack's. Both columns use the same status rules so then and now are
  // comparable.
  // The admin is 100% Sarah's; this popup is Jack's read on it. So the rows say
  // whose court the ball is in and, separately, whether that is fine or not —
  // a big "ready to confirm" pile is Sarah's output, not a problem.
  // The real route a removal takes, in order — ACTIVE_STATUSES first, then through
  // REIMB_STATUSES to the money. Each step also says whose court it is in, because
  // the stage alone never answered whether anything needs doing.
  const OWNMAP = [
    {k:'1 · In transit to BDL',            c:'var(--c-blue)',   st:['transit','arrived'],     who:'Amazon', health:'ok'},
    {k:'2 · With Sarah from Discord',      c:'var(--c-purple)', st:['checkdiscord'],          who:'Sarah',  health:'ok'},
    {k:'3 · MSC with Amazon',              c:'var(--c-cyan)',   st:['mscsubmit','mscreview'], who:'Amazon', health:'ok'},
    {k:'4 · Rejected — 30-day wait',       c:'var(--c-blue)',   st:['mscdenied'],             who:'Nobody', health:'ok'},
    {k:'5 · Agreed — open a case',         c:'var(--c-amber)',  st:['mscapproved','mscreduced','mscneedsdoc'], who:'Sarah', health:'ok'},
    {k:'6 · Case open with Amazon',        c:'var(--c-cyan)',   st:['caseopen'],              who:'Amazon', health:'ok'},
    {k:'7 · Escalated to MD',              c:'var(--c-pink)',   st:['escalated','mdsent'],    who:'Jack',   health:'jack'},
    {k:'8 · Paid — confirm reimbursement', c:'var(--c-green)',  st:['reimbpending'],          who:'Sarah',  health:'ok'},
  ];
  const ageOf = r => r.status_changed_at ? Math.floor((Date.now()-new Date(r.status_changed_at))/86400000) : null;
  const readyNow = R.filter(r=>r.status==='mscdenied' && mscWaitState(r)?.ready);
  // The flow starts before a claim exists, so rows are drawn from everything that
  // is not yet closed — transit and arrived included, not just REIMB_STATUSES.
  const LIVE = DB.filter(r=>!HIST_STATUSES.includes(r.status));
  const unitsOf = l => l.reduce((a,r)=>a+qtyOf(r.r||r), 0);
  const NOTES = {
    '1 · In transit to BDL':      ()=>'Amazon has sent it — nothing happens until you check it in and post to Discord',
    '2 · With Sarah from Discord':()=>{const noMsc=R.filter(r=>r.status==='checkdiscord'&&!(r.msc_attempts||[]).length).length;
      return noMsc?`${noMsc} with no MSC recorded yet — Sarah checks whether one is already in, or submits it`
                 :'MSC already submitted — Sarah is working these from your Discord photos';},
    '3 · MSC with Amazon':        ()=>{const sla=SETTINGS.mscResultDays||5;
      const late=R.filter(r=>['mscsubmit','mscreview'].includes(r.status)&&ageOf(r)!==null&&ageOf(r)>=sla).length;
      return late?`${late} past the ${sla}-day answer time — read the result`:`Amazon answers within ${sla} days`;},
    '4 · Rejected — 30-day wait': ()=>{const w=R.filter(r=>r.status==='mscdenied').map(r=>mscWaitState(r)).filter(x=>x&&!x.ready).map(x=>x.eligibleOn).sort();
      return readyNow.length?`${readyNow.length} finished the wait — update the MSC and resubmit${w.length?` · next unlocks ${fmtDate(w[0])}`:''}`
        : (w.length?`Amazon will not take an updated MSC until ${fmtDate(w[0])} — normal, nothing wrong`:'enter the rejection date to start the clock');},
    '5 · Agreed — open a case':   ()=>{const bits=[];
      const noCase=R.filter(r=>['mscapproved','mscreduced'].includes(r.status));
      if(noCase.length) bits.push(`${noCase.length} agreed by Amazon — Sarah opens the case`);
      const doc=R.filter(r=>r.status==='mscneedsdoc');
      if(doc.length) bits.push(`${doc.length} blocked on an invoice`);
      return bits.join(' · ')||'nothing waiting here';},
    '6 · Case open with Amazon':  ()=>chase.length?`${chase.length} gone quiet past ${maxCase} days — chase them`:'all inside the normal reply time',
    '7 · Escalated to MD':        ()=>'Sarah escalates when she cannot move it \u2014 now waiting on you to email the MD, then react on Discord',
    '8 · Paid — confirm reimbursement':()=>'Amazon has paid or agreed — Sarah confirms it landed and closes it',
  };
  const OWN = OWNMAP.map(o=>{
    const items = LIVE.filter(r=>o.st.includes(r.status));
    const wasN  = wasLive.filter(x=>o.st.includes(x.st)).length;
    let health = o.health;
    if (o.health==='watch' && !items.length) health='good';
    if (o.who==='Jack'     && !items.length) health='good';
    if (o.k==='4 · Rejected — 30-day wait' && readyNow.length) health='ready';
    return {...o, n:items.length, u:unitsOf(items), wasN, d:items.length-wasN,
      cog:sum(items), note:NOTES[o.k](), health};
  }).filter(o=>o.n || o.wasN);   // an empty step tells you nothing — drop it
  // Built from the same rows, so the summary can never disagree with the table.
  const whoN = w => OWN.filter(o=>o.who===w).reduce((a,o)=>a+o.n,0);
  const onUsN   = whoN('Sarah') + readyNow.length;
  const amazonN = whoN('Amazon');
  const lockedN = whoN('Nobody') - readyNow.length;
  const ownSummary = [
    `${onUsN} on Sarah`, `${amazonN} with Amazon`,
    lockedN ? `${lockedN} in a wait` : null,
    whoN('Jack') ? `${whoN('Jack')} with you` : null,
  ].filter(Boolean).join(' \u00b7 ');
  // Money Amazon has actually agreed to pay — approved, reduced-but-agreed, or
  // already paid and waiting to be confirmed. NOT the same as "things to do today",
  // which is what this figure used to be and it read as a promise it could not keep.
  const agreed = R.filter(r=>['mscapproved','mscreduced','reimbpending'].includes(r.status));

  const HL = {good:'good', ok:'normal', watch:'keep low', ready:'act now', jack:'on you', bad:'overdue'};

  // ── WHAT IS DUE IN THE NEXT 7 DAYS ────────────────────────────────────────
  // Only things that genuinely have a date attached. Stock arriving is not in
  // here — removals have no predictable arrival date, so guessing one would be
  // inventing information.
  const D7 = new Date(); D7.setHours(23,59,59,999); D7.setDate(D7.getDate()+7);
  const inNext7 = d => { if(!d) return false; const t = new Date(d); return t>=new Date(new Date().setHours(0,0,0,0)) && t<=D7; };
  const dueSoon = [];
  {
    const unlock = R.filter(r=>r.status==='mscdenied').map(r=>({r,w:mscWaitState(r)}))
      .filter(x=>x.w && !x.w.ready && inNext7(x.w.eligibleOn));
    if (unlock.length) dueSoon.push({k:'MSC waits ending', c:'var(--c-blue)', n:unlock.length, cog:sum(unlock.map(x=>x.r)),
      note:`resubmittable from ${fmtDate(unlock.map(x=>x.w.eligibleOn).sort()[0])} — Sarah should go the day it opens`});

    const sla = SETTINGS.mscResultDays||5;
    const res = R.filter(r=>['mscsubmit','mscreview'].includes(r.status)).filter(r=>{const a=ageOf(r);return a!==null&&a<sla&&a+7>=sla;});
    if (res.length) dueSoon.push({k:'MSC results due', c:'var(--c-amber)', n:res.length, cog:sum(res),
      note:`Amazon answers within ${sla} days — these hit that mark this week`});

    const co = R.filter(r=>r.status==='caseopen').filter(r=>{const a=ageOf(r);return a!==null&&a<maxCase&&a+7>=maxCase;});
    if (co.length) dueSoon.push({k:'Cases to chase', c:'var(--c-cyan)', n:co.length, cog:sum(co),
      note:`they pass the ${maxCase}-day quiet limit this week`});

    const md = R.filter(r=>['escalated','mdsent'].includes(r.status)).filter(r=>{const a=ageOf(r);const m=SETTINGS.mdResponseMaxDays||14;return a!==null&&a<m&&a+7>=m;});
    if (md.length) dueSoon.push({k:'MD deadlines', c:'var(--c-pink)', n:md.length, cog:sum(md),
      note:`hit the ${SETTINGS.mdResponseMaxDays||14}-day mark this week — yours to push`});

    const win = R.filter(r=>{const d=deadline60(r);return d!==null&&d>=0&&d<=7;});
    if (win.length) dueSoon.push({k:'60-day windows closing', c:'var(--red)', n:win.length, cog:sum(win),
      note:`file or lose it — nothing recovers a closed window`});

    const pay = R.filter(r=>r.status==='reimbpending');
    if (pay.length) dueSoon.push({k:'Money expected to land', c:'var(--c-green)', n:pay.length, cog:sum(pay),
      note:`Amazon pays within ${SETTINGS.reimbVerifyDays||5} days of the case closing`});
  }

  // ── WHO IS ACTUALLY HOLDING THINGS UP ─────────────────────────────────────
  // Walk every finished claim's status history and bank each gap against whoever
  // owned the status it was sitting in. That answers "is Sarah slow" with the
  // clock rather than a feeling — and splits an enforced wait out from real delay.
  const HOLDER = {transit:'Amazon', arrived:'Sarah', checkdiscord:'Sarah', mscsubmit:'Amazon',
    mscreview:'Amazon', mscdenied:'Wait', mscneedsdoc:'Sarah', mscapproved:'Sarah',
    mscreduced:'Sarah', caseopen:'Amazon', reimbpending:'Sarah', escalated:'Jack', mdsent:'Jack'};
  const journeys = [];
  DB.filter(r=>r.status==='reimbursed' && r.dreim).forEach(r=>{
    const tr = _logTransitions(r); if (tr.length < 2) return;
    const t = {Sarah:0, Amazon:0, Wait:0, Jack:0}; let all = 0;
    for (let i=0; i<tr.length-1; i++) {
      const d = Math.round((tr[i+1].t - tr[i].t)/86400000);
      if (d < 0 || d > 200) continue;               // imports / clock skew
      const o = HOLDER[tr[i].to]; if (!o) continue;
      t[o] += d; all += d;
    }
    if (all) journeys.push({when:r.dreim, all, ...t});
  });
  journeys.sort((a,b)=>a.when.localeCompare(b.when));
  const jAvg = (arr,k) => arr.length ? +(arr.reduce((a,x)=>a+x[k],0)/arr.length).toFixed(1) : 0;
  const jTot = journeys.reduce((a,x)=>a+x.all, 0);
  const halfAt = Math.floor(journeys.length/2);
  const early = journeys.slice(0, halfAt), late = journeys.slice(halfAt);
  const HOLDROWS = [
    {k:'Sarah', c:'var(--c-cyan)',  note:'checking in, submitting, chasing, closing'},
    {k:'Amazon',c:'var(--text2)',   note:'MSC results and Seller Support replies'},
    {k:'Wait',  c:'var(--c-blue)',  note:'the enforced 30-day wait after a rejection', label:'Enforced wait'},
    {k:'Jack',  c:'var(--c-pink)',  note:'escalations sitting with you'},
  ].map(h=>{
    const tot = journeys.reduce((a,x)=>a+x[h.k], 0);
    return {...h, label:h.label||h.k, avg:jAvg(journeys,h.k), pct: jTot?Math.round(tot/jTot*100):0,
      wasAvg:jAvg(early,h.k), nowAvg:jAvg(late,h.k)};
  }).filter(h=>h.avg || h.pct);
  const sarahPct = (HOLDROWS.find(h=>h.k==='Sarah')||{pct:0}).pct;
  const holdVerdict = !journeys.length ? ''
    : sarahPct >= 40
      ? `Sarah holds ${sarahPct}% of the clock — that is where the time is going.`
      : `Sarah is not the hold-up — only ${sarahPct}% of the clock is hers, ${100-sarahPct}% is Amazon or a mandatory wait.`;

  // Not every removal becomes a claim. You check it in, and if the stock is fine
  // or there is nothing to claim it leaves here — 33 of 34 were checked in first
  // and none of them ever had a case opened.
  const exitNoClaim = DB.filter(r=>['na','sentnew','sentused','sentout','writeoff','alreadyreimbursed','cancelled'].includes(r.status));
  const exitPaid    = DB.filter(r=>r.status==='reimbursed');

  const netOpen = R.length - thenCount;
  const weekVerdict = cohort.length === 0
    ? `Nothing was on the board ${WK} days ago, so there is nothing to compare against yet.`
    : `${shifted} of the ${cohort.length} claims open ${WK} days ago have moved on \u2014 ${done.length} finished and ${forward.length} pushed forward a stage. ${shiftedPct>=60?'That is the pile genuinely being worked.':shiftedPct>=35?'Steady, but a third of it is still sitting where it was.':'More than half of it is sitting exactly where it was.'}`;

  const verdict = yours === 0
    ? `Nothing is waiting on you. ${waiting.length} ${waiting.length===1?'claim is':'claims are'} with Amazon and ${locked.length} cannot be touched yet.`
    : `${yours} of the ${R.length} open claims actually need you today \u2014 worth ${money([...closeNow,...actNow,...chase])}. The other ${R.length-yours} are with Amazon, locked, or with Jack.`;

  return `
    <div class="wwa-headline">
      <div class="wwa-hl" style="--tc:${shiftedPct>=60?'var(--c-green)':shiftedPct>=35?'var(--c-cyan)':'var(--c-amber)'}"><b>${shifted}<span class="of">of ${cohort.length}</span></b><span>MOVED ON IN ${WK}d</span></div>
      <div class="wwa-hl" style="--tc:var(--c-green)"><b>${fmtMoney(recWinAmt)}</b><span>RECOVERED IN ${WK}d \u00b7 CONFIRMED</span></div>
      <div class="wwa-hl" style="--tc:${stuckOnYou.length?'var(--c-amber)':'var(--text3)'}"><b>${stuckOnYou.length}</b><span>STUCK ON SARAH</span></div>
      <div class="wwa-hl" style="--tc:var(--c-green)"><b>${fmtMoney(soon.cog)}</b><span>DUE BACK IN 7d</span></div>
      <div class="wwa-hl" style="--tc:${jack.length?'var(--c-pink)':'var(--text3)'}"><b>${jack.length}</b><span>WAITING ON YOU</span></div>
    </div>

    <div class="wwa-sec">
      <div class="wwa-sech">Where everything is up to
        <span class="wwa-wkpick">${[7,14,30].map(n=>`<button class="${n===WK?'on':''}" onclick="setCompareDays(${n})">${n}d</button>`).join('')}</span>
        <em>${LIVE.length} live \u00b7 ${unitsOf(LIVE)} units \u00b7 ${money(LIVE)} \u2014 in the order a removal actually travels, then how they finish</em></div>
      <table class="wwa-tbl w-own">
        <tr><th>Step</th><th class="r">Now</th><th class="r">Value</th><th>What that means</th></tr>
        ${OWN.map(o=>{const d=o.n-(o.wasN||0);return `<tr>
          <td style="--sc:${o.c}"><span class="stepn" style="--sc:${o.c}">${(o.k.match(/^\d+/)||[''])[0]}</span><span class="stepnm">${o.k.replace(/^\d+ · /,'')}</span>
            <span class="chipline"><span class="ct ct-${o.who.toLowerCase()}">${o.who}</span>${o.health==='ready'?`<span class="hp hp-ready">act now</span>`:''}${o.health==='jack'?`<span class="hp hp-jack">on you</span>`:''}</span></td>
          <td class="r now" style="color:${o.c}">${o.n||'—'}
            <span class="uu">${o.u&&o.u!==o.n?o.u+' units · ':''}was ${o.wasN||0} <b class="${d>0?'du':d<0?'dd':''}">${d>0?'+'+d:d<0?d:''}</b></span></td>
          <td class="r val">${o.cog>0?fmtMoney(o.cog):'—'}</td>
          <td class="note">${o.note}</td></tr>`;}).join('')}
        <tr class="wwa-trexit"><td><span class="stepn" style="--sc:var(--text3)">\u2192</span><span class="stepnm">Never became a claim</span>
            <span class="chipline"><span class="ct ct-nobody">Closed</span></span></td>
          <td class="r now" style="color:var(--text3)">${exitNoClaim.length}
            <span class="uu">${unitsOf(exitNoClaim)} units · all time</span></td>
          <td class="r val">${money(exitNoClaim)}</td>
          <td class="note">you called it at check-in \u2014 stock fine or nothing to claim, so it never went to Sarah</td></tr>
        <tr class="wwa-trexit"><td><span class="stepn" style="--sc:var(--c-green)">\u2713</span><span class="stepnm">Reimbursed and closed</span>
            <span class="chipline"><span class="ct ct-nobody">Closed</span></span></td>
          <td class="r now" style="color:var(--c-green)">${exitPaid.length}
            <span class="uu">${unitsOf(exitPaid)} units · all time</span></td>
          <td class="r val">${fmtMoney(exitPaid.reduce((a,r)=>a+Number(r.ramt||0),0))}</td>
          <td class="note">money recovered and off the board</td></tr>
        <tr class="wwa-trtot"><td>Everything live</td>
          <td class="r now">${LIVE.length}<span class="uu">${unitsOf(LIVE)} units \u00b7 was ${wasLive.length}</span></td>
          <td class="r b">${money(LIVE)}</td>
          <td class="note">${ownSummary}</td></tr>
      </table>
    </div>


    <div class="wwa-sec">
      <div class="wwa-sech">What moved in the last ${WK} days<em>the ${cohort.length} claims that were open on ${fmtDate(then.toISOString().slice(0,10))} \u2014 new arrivals since are not counted</em></div>
      <table class="wwa-tbl w-move">
        <tr><th>What happened to them</th><th class="r">Claims</th><th class="r">Share</th><th class="r">Value</th><th>Note</th></tr>
        <tr><td><i style="background:var(--c-green)"></i>Finished &amp; paid</td><td class="r b" style="color:var(--c-green)">${done.length}</td><td class="r dim">${pc(done.length,cohort.length)}</td><td class="r">${cohortCash>0?fmtMoney(cohortCash):'—'}</td><td>money in</td></tr>
        <tr><td><i style="background:var(--c-cyan)"></i>Pushed forward</td><td class="r b" style="color:var(--c-cyan)">${forward.length}</td><td class="r dim">${pc(forward.length,cohort.length)}</td><td class="r">${forward.length?fmtMoney(cog(forward)):'—'}</td><td>moved at least one stage</td></tr>
        ${back.length?`<tr><td><i style="background:var(--red)"></i>Slid back</td><td class="r b" style="color:var(--red)">${back.length}</td><td class="r dim">${pc(back.length,cohort.length)}</td><td class="r">${fmtMoney(cog(back))}</td><td>rejected or reopened</td></tr>`:''}
        <tr><td><i style="background:var(--c-amber)"></i>Stuck — waiting on Sarah</td><td class="r b" style="color:${stuckOnYou.length?'var(--c-amber)':'var(--text3)'}">${stuckOnYou.length}</td><td class="r dim">${pc(stuckOnYou.length,cohort.length)}</td><td class="r">${stuckOnYou.length?fmtMoney(cog(stuckOnYou)):'—'}</td><td>${stuckOnYou.length?'nothing has been done to these yet':'nothing sitting on us'}</td></tr>
        <tr><td><i style="background:var(--text3)"></i>Stuck — waiting on Amazon</td><td class="r b">${stuck.length-stuckOnYou.length}</td><td class="r dim">${pc(stuck.length-stuckOnYou.length,cohort.length)}</td><td class="r">${fmtMoney(cog(stuck)-cog(stuckOnYou))}</td><td>nothing to chase yet</td></tr>
        <tr class="wwa-trtot"><td>Moved on in total</td><td class="r b" style="color:${shiftedPct>=60?'var(--c-green)':shiftedPct>=35?'var(--c-cyan)':'var(--c-amber)'}">${shifted}</td><td class="r b" style="color:${shiftedPct>=60?'var(--c-green)':shiftedPct>=35?'var(--c-cyan)':'var(--c-amber)'}">${shiftedPct}%</td><td class="r">${fmtMoney(cohortCash+cog(forward))}</td><td>finished or pushed a stage</td></tr>
        <tr class="wwa-trtot"><td><i style="background:var(--c-green)"></i>Confirmed recovered</td>
          <td class="r b" style="color:var(--c-green)">${recWin.length}</td>
          <td class="r dim">${recPrevAmt>0?(recWinAmt>=recPrevAmt?'up':'down'):'\u2014'}</td>
          <td class="r b" style="color:var(--c-green)">${fmtMoney(recWinAmt)}</td>
          <td>banked in the last ${WK} days${recPrevAmt>0?` \u00b7 ${fmtMoney(recPrevAmt)} the ${WK}d before`:''}</td></tr>
        <tr class="wwa-trnew"><td><i style="background:var(--c-purple)"></i>New in since then</td><td class="r b" style="color:var(--c-purple)">${cameIn.length}</td><td class="r dim">—</td><td class="r">${cameIn.length?fmtMoney(cameIn.reduce((a,r)=>a+cogVal(r)*qtyOf(r),0)):'—'}</td><td>intake, not backlog</td></tr>
      </table>
    </div>

    ${journeys.length?`<div class="wwa-sec">
      <div class="wwa-sech">Who is holding things up<em>${holdVerdict} \u00b7 measured across ${journeys.length} finished claims</em></div>
      <table class="wwa-tbl w-hold">
        <tr><th>Whose clock</th><th class="r">Days / claim</th><th class="r">Share</th><th class="r">Early on</th><th class="r">Lately</th><th>What that time is</th></tr>
        ${HOLDROWS.map(h=>`<tr>
          <td><i style="background:${h.c}"></i>${h.label}</td>
          <td class="r b" style="color:${h.c}">${h.avg}</td>
          <td class="r dim">${h.pct}%</td>
          <td class="r dim">${h.wasAvg}</td>
          <td class="r ${h.nowAvg>h.wasAvg?'up':h.nowAvg<h.wasAvg?'down':'flat'}">${h.nowAvg}</td>
          <td class="note">${h.note}</td></tr>`).join('')}
        <tr class="wwa-trtot"><td>Start to money</td>
          <td class="r b">${jAvg(journeys,'all')}</td><td class="r dim">100%</td>
          <td class="r dim">${jAvg(early,'all')}</td>
          <td class="r ${jAvg(late,'all')>jAvg(early,'all')?'up':'down'}">${jAvg(late,'all')}</td>
          <td class="note">${jAvg(late,'all')>jAvg(early,'all')
            ? `slower than it was \u2014 and ${(()=>{const w=HOLDROWS.find(h=>h.k==='Wait');const s=HOLDROWS.find(h=>h.k==='Sarah');
                const dW=w?w.nowAvg-w.wasAvg:0, dS=s?s.nowAvg-s.wasAvg:0;
                return dW>dS?'nearly all of it is rejections going into the 30-day wait':'the extra is on our side';})()}`
            : 'quicker than it was'}</td></tr>
      </table>
    </div>`:''}

    <div class="wwa-sec">
      <div class="wwa-sech">When the money comes back<em>${cycMed!==null?cycMed+' days typical, logged to paid':''}</em></div>
      <table class="wwa-tbl w-due">
        <tr><th>Due</th><th class="r">Claims</th><th class="r">Value</th><th>&nbsp;</th></tr>
        ${due.map(bk=>`<tr><td><i style="background:${bk.c}"></i>${bk.k}</td><td class="r b">${bk.n}</td><td class="r b" style="color:${bk.c}">${fmtMoney(bk.cog)}</td><td></td></tr>`).join('')}
        ${gone.length?`<tr><td><i style="background:var(--red)"></i>Past the window</td><td class="r b">${gone.length}</td><td class="r b" style="color:var(--red)">${fmtMoney(sum(gone))}</td><td>cannot be claimed</td></tr>`:''}
      </table>
    </div>

    <div class="wwa-sec">
      <div class="wwa-sech">Due in the next 7 days<em>${dueSoon.length?'dated things only — removals have no predictable arrival date, so stock landing is not in here':'nothing with a date on it falls due this week'}</em></div>
      ${dueSoon.length?`<table class="wwa-tbl w-list">
        <tr><th>What comes due</th><th class="r">Claims</th><th class="r">Value</th><th>What it means</th></tr>
        ${dueSoon.map(x=>`<tr><td><i style="background:${x.c}"></i>${x.k}</td><td class="r b" style="color:${x.c}">${x.n}</td><td class="r">${x.cog>0?fmtMoney(x.cog):'—'}</td><td class="note">${x.note}</td></tr>`).join('')}
      </table>`:''}
    </div>

    <div class="wwa-total">
      <div><span>Live removals</span><b>${LIVE.length}</b><em class="tsub">${R.length} of them are claims</em></div>
      <div><span>Needs you today</span><b style="color:var(--c-green)">${yours}</b></div>
      <div><span>Cost of goods at stake</span><b style="color:var(--c-amber)">${money(R)}</b></div>
      <div><span>Amazon has agreed</span><b style="color:var(--c-green)">${money(agreed)}</b><em class="tsub">${agreed.length} claims \u2014 paid or approved</em></div>
      <div><span>Already lost to the window</span><b style="color:${expired.length?'var(--red)':'var(--text3)'}">${money(expired)}</b></div>
      <div><span>Typical time to clear</span><b>~${avgLeft} days</b></div>
    </div>`;
}
function openWhereWeAre() {
  const body = document.getElementById('wwa-modal-body');
  if (!body) return;
  body.innerHTML = whereWeAreUpTo();          // always built fresh from live data
  document.getElementById('wwa-overlay').classList.remove('h');
}

