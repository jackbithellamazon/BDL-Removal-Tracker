// ── WHAT HAS BEEN DONE, NOT WHAT IT PRODUCED ─────────────────────────────
// A removals shift mostly produces cases opened and results logged, none of which
// moves money that day. Read from the same status_log the audit page uses, so it
// covers status moves and, from 14 Aug, the field edits that used to be invisible.
function shiftWindowActions(hrs) {
  // 0 = today, from midnight. A rolling 24h quietly spans two days, which is
  // why today needed a window of its own.
  let since;
  if (!hrs) { const m = new Date(); m.setHours(0,0,0,0); since = m.getTime(); }
  else since = Date.now() - hrs*3600*1000;
  const out = [];
  DB.forEach(r => (r.status_log||[]).forEach(raw => {
    const e = String(raw);
    const m = e.match(/^(\S+)\s*\|\s*(.+)$/);
    if (!m) return;
    const t = new Date(m[1]);
    if (isNaN(t) || t < since) return;
    const body = m[2].trim();
    const isEdit = /^edit\s*\u00b7/.test(body);
    // Jack does the check-ins himself; every other action in the app is Sarah's.
    // Check-in entries are the ones carrying a CHECKIN_MAP label in brackets.
    const byJack = /\((Sent back as New|Sent back as Used|Claim reimbursement|N\/A \u2014 not claimable|Already reimbursed)/.test(body);
    const mv = body.match(/^(\S*)\s*\u2192\s*(\S+)/);
    out.push({ r, t, isEdit, byJack,
      to: (!isEdit && mv && ALL_STATUSES.includes(mv[2])) ? mv[2] : null,
      from: (!isEdit && mv) ? (mv[1]||'') : '',
      text: isEdit ? body.replace(/^edit\s*\u00b7\s*/,'') : body });
  }));
  // MSC attempts carry their own date, so work from BEFORE attempt-logging existed
  // can still be recovered. Only added where the log has nothing MSC-shaped for
  // that record in the window — otherwise the same action would count twice.
  const MSCish = new Set(['mscsubmit','mscreview','mscapproved','mscreduced','mscdenied','mscneedsdoc']);
  const covered = new Set(out.filter(a => (a.to && MSCish.has(a.to)) || /^msc \u00b7/.test(a.text||'')).map(a=>a.r.id));
  DB.forEach(r => {
    if (covered.has(r.id)) return;
    (r.msc_attempts||[]).forEach((a,i) => {
      if (!a.date) return;
      const t = new Date(a.date + 'T12:00:00');
      if (isNaN(t) || t < since || t > new Date()) return;
      out.push({ r, t, isEdit:false, to:null, dateOnly:true,
        text:`msc \u00b7 attempt #${a.num||i+1} \u2014 ${a.outcome||'logged'}${a.cog?' '+fmtMoney(a.cog):''}` });
    });
  });
  return out.sort((a,b) => b.t - a.t);
}

function openShiftLog() {
  const body = document.getElementById('shift-modal-body');
  if (!body) return;
  body.innerHTML = shiftLogHtml();
  document.getElementById('shift-overlay').classList.remove('h');
}
function setShiftHours(n) {
  SETTINGS.shiftHours = n; saveSettings();
  const body = document.getElementById('shift-modal-body');
  if (body) body.innerHTML = shiftLogHtml();
}

function shiftLogHtml() {
  const hrs = SETTINGS.shiftHours === 0 ? 0 : (SETTINGS.shiftHours || 0);
  const WIN = hrs ? `in the last ${hrs} hours` : 'today';
  const acts = shiftWindowActions(hrs);
  const pick = [0,12,24,48,168].map(n=>`<button class="${n===hrs?'on':''}" onclick="setShiftHours(${n})">${n===0?'Today':n===168?'7d':n+'h'}</button>`).join('');
  if (!acts.length) return `
    <div class="wwa-sec"><div class="wwa-sech">Nothing logged<span class="wwa-wkpick">${pick}</span></div>
    <div class="sh-empty">No action has been recorded against any removal ${WIN}.</div></div>`;

  const jackActs  = acts.filter(a=>a.byJack);
  const sarahActs = acts.filter(a=>!a.byJack);
  const moves = sarahActs.filter(a=>a.to), edits = sarahActs.filter(a=>a.isEdit);
  const mscLogs = sarahActs.filter(a=>!a.to && !a.isEdit && /^msc \u00b7/.test(a.text));
  const touched = [...new Set(acts.map(a=>a.r.id))].map(id=>DB.find(r=>r.id===id)).filter(Boolean);
  const stock = touched.reduce((a,r)=>a+cogVal(r)*qtyOf(r),0);
  const hhmm = d => String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  // Recovered attempts only carry a DATE — pretending they happened at 12:00
  // made the trail look invented. They show their day instead, and the
  // active-between range is computed only from precisely-timed entries.
  const timed = acts.filter(a=>!a.dateOnly).map(a=>a.t).sort((a,b)=>a-b);
  const times = timed.length ? timed : acts.map(a=>a.t).sort((a,b)=>a-b);
  const nTo = (...ss) => moves.filter(m=>ss.includes(m.to)).length;
  const jTo = (...ss) => jackActs.filter(m=>ss.includes(m.to)).length;

  const WORK = [
    {k:'Cases opened with Amazon', n:nTo('caseopen'),   c:'var(--c-cyan)',   w:'each one had to be written and raised by hand'},
    {k:'MSC results logged',       n:nTo('mscapproved','mscreduced','mscdenied','mscneedsdoc')+mscLogs.length, c:'var(--c-amber)', w:'read off the MSC tool and recorded'},
    {k:'MSCs submitted',           n:nTo('mscsubmit','mscreview'), c:'var(--c-blue)', w:'costs put to Amazon'},
    {k:'Checked in / started',     n:nTo('arrived','checkdiscord'), c:'var(--c-purple)', w:'stock received and claims opened up'},
    {k:'Closed and paid',          n:nTo('reimbursed','reimbpending'), c:'var(--c-green)', w:'money confirmed and taken off the board'},
    {k:'Escalated',                n:nTo('escalated','mdsent'), c:'var(--c-pink)', w:'passed to you'},
    {k:'Details filled in',        n:edits.length, c:'var(--text2)', w:'COGs, evidence links, IDs — invisible before 14 Aug'},
  ].filter(x=>x.n);
  const JACKWORK = [
    {k:'Passed to Sarah to claim',      n:jTo('checkdiscord'), c:'var(--c-purple)', w:'checked in, damaged, photos posted to Discord'},
    {k:'Sent back as New or Used',      n:jTo('sentnew','sentused'), c:'var(--c-cyan)', w:'stock was fine — never became a claim'},
    {k:'Not claimable / already paid',  n:jTo('na','alreadyreimbursed','sentout','cancelled'), c:'var(--text2)', w:'nothing to claim on these'},
  ].filter(x=>x.n);

  // money that actually landed inside the window
  const paid = touched.filter(r=>r.status==='reimbursed' && r.dreim &&
    (Date.now()-new Date(r.dreim))/3600000 <= hrs+24);
  const paidAmt = paid.reduce((a,r)=>a+Number(r.ramt||0),0);

  const byRec = {};
  acts.forEach(a=>{ (byRec[a.r.id] = byRec[a.r.id] || {r:a.r, list:[]}).list.push(a); });
  const recs = Object.values(byRec).sort((a,b)=>b.list[0].t - a.list[0].t);

  // (was a local one-character escape shadowing the global esc, so VA-typed
  //  notes and product names reached innerHTML with < and & intact)
  const chip = a => a.to
    ? `<span class="sl-chip" style="--c:${(STATE_CONFIG[a.to]||{}).color||'var(--text3)'}" title="moved to ${esc(SL[a.to]||a.to)} at ${hhmm(a.t)}">${(SL[a.to]||a.to)}</span>`
    : /^msc \u00b7/.test(a.text)
      ? `<span class="sl-chip" style="--c:var(--c-amber)" title="${esc(a.text)}">${a.text.replace(/^msc \u00b7 /,'')}</span>`
      : `<span class="sl-edit" title="${esc(a.text)}${a.dateOnly?'':' \u2014 '+hhmm(a.t)}">${a.text}</span>`;

  // Sittings: runs with no gap over 20 minutes. That makes "active at it" an
  // honest figure rather than first-click-to-last.
  const sess = [];
  if (timed.length) {
    const ts = timed.slice().sort((a,b)=>a-b);
    let cur = [ts[0]];
    for (let i=1;i<ts.length;i++){ if ((ts[i]-ts[i-1])/60000 > 20){ sess.push(cur); cur=[]; } cur.push(ts[i]); }
    sess.push(cur);
  }
  const activeMin = sess.reduce((a,g)=>a + Math.round((g[g.length-1]-g[0])/60000), 0);
  const sessHtml = sess.map(g=>`<span class="sh-sess">${hhmm(g[0])}\u2013${hhmm(g[g.length-1])}
      <em>${Math.round((g[g.length-1]-g[0])/60000)}m \u00b7 ${g.length} action${g.length!==1?'s':''}</em></span>`).join('');

  // What she has NOT got to, ranked by the same engine the board uses — so this
  // is literally what sits at the top of her list right now.
  const touchedIds = new Set(acts.map(a=>a.r.id));
  const BANDNM = {1:'About to be lost',2:'Amazon agreed \u2014 claim it',3:'Confirm the money',4:'Late \u2014 overdue',
                  5:'Blocked \u2014 needs invoice',6:'Chase the case',7:'Not started',8:'No MSC yet'};
  const BANDWHY = {1:'the window is nearly shut on these',2:'Amazon has already agreed the money',
                   3:'money should have landed',4:'past the date it should have been pushed',
                   5:'Amazon will not look without the invoice',6:'no reply past the limit',
                   7:'evidence is in, nothing started',8:'nothing has ever been claimed'};
  const openAll = DB.filter(r=>REIMB_STATUSES.includes(r.status)||ACTIVE_STATUSES.includes(r.status));
  const left = openAll.filter(r=>{const k=actionRank(r); return k>=1 && k<=8 && !touchedIds.has(r.id);});
  const leftBands = {};
  left.forEach(r=>{const k=actionRank(r);(leftBands[k]=leftBands[k]||{n:0,v:0}).n++;leftBands[k].v+=claimValue(r);});
  const leftRows = Object.entries(leftBands).sort((a,b)=>a[0]-b[0]).map(([k,v])=>
    `<tr><td><i style="background:${(ACTION_BANDS.find(b=>b.k===+k)||{}).color||'var(--text3)'}"></i>${BANDNM[k]||('Band '+k)}</td>
       <td class="r b">${v.n}</td><td class="r">${fmtMoney(v.v)}</td><td class="note">${BANDWHY[k]||''}</td></tr>`).join('');
  const leftVal = left.reduce((a,r)=>a+claimValue(r),0);

  return `
    <div class="wwa-headline">
      <div class="wwa-hl" style="--tc:var(--c-cyan)"><b>${sarahActs.length}</b><span>SARAH \u00b7 ACTIONS</span></div>
      <div class="wwa-hl" style="--tc:var(--c-purple)"><b>${touched.length}</b><span>REMOVALS TOUCHED</span></div>
      <div class="wwa-hl" style="--tc:var(--c-amber)"><b>${fmtMoney(stock)}</b><span>OF STOCK WORKED</span></div>
      <div class="wwa-hl" style="--tc:${paidAmt?'var(--c-green)':'var(--text3)'}"><b>${fmtMoney(paidAmt)}</b><span>ACTUALLY LANDED</span></div>
      <div class="wwa-hl" style="--tc:${left.length?'var(--c-amber)':'var(--c-green)'}"><b>${left.length}</b><span>STILL ON HER LIST</span></div>
      <div class="wwa-hl" style="--tc:var(--c-blue)"><b>${activeMin?Math.floor(activeMin/60)+'h '+(activeMin%60)+'m':'\u2014'}</b><span>ACTIVE AT IT</span></div>
      ${jackActs.length?`<div class="wwa-hl" style="--tc:var(--c-blue)"><b>${jackActs.length}</b><span>YOU \u00b7 CHECK-INS</span></div>`:''}
    </div>

    ${sess.length ? `<div class="wwa-sec">
      <div class="wwa-sech">When she worked<span class="wwa-wkpick">${pick}</span>
        <em>${sess.length} sitting${sess.length!==1?'s':''} ${WIN}, split wherever she was away more than 20 minutes</em></div>
      <div class="sh-sessions">${sessHtml}</div>
    </div>` : ''}

    <div class="wwa-sec">
      <div class="wwa-sech">What she has not got to yet
        <em>${left.length} claim${left.length!==1?'s':''} she could action right now, worth ${fmtMoney(leftVal)} \u2014 in the order the board ranks them</em></div>
      ${left.length ? `<table class="wwa-tbl w-work">
        <tr><th>Where it is stuck</th><th class="r">Claims</th><th class="r">Value</th><th>Why it counts</th></tr>
        ${leftRows}
      </table>` : `<div class="sh-empty">Nothing actionable is left untouched \u2014 the board is clear.</div>`}
    </div>

    <div class="wwa-sec">
      <div class="wwa-sech">What the work was
        <em>${moves.length} stage move${moves.length!==1?'s':''}${edits.length?` and ${edits.length} detail${edits.length!==1?'s':''} filled in`:''} by Sarah${jackActs.length?`, plus ${jackActs.length} check-in${jackActs.length!==1?'s':''} by you`:''} \u2014 most of it does not turn into money the same day</em></div>
      <table class="wwa-tbl w-work">
        <tr><th>What got done</th><th class="r">Count</th><th>Why that is work</th></tr>
        ${WORK.map(w=>`<tr><td><i style="background:${w.c}"></i>${w.k}</td>
          <td class="r b" style="color:${w.c}">${w.n}</td><td class="note">${w.w}</td></tr>`).join('')}
        ${JACKWORK.length?`<tr class="wwa-trtot"><td colspan="3" style="color:var(--text3);font-size:11px">Your own check-ins \u2014 not Sarah's work</td></tr>
        ${JACKWORK.map(w=>`<tr class="wwa-trexit"><td><i style="background:${w.c}"></i>${w.k}</td>
          <td class="r b" style="color:${w.c}">${w.n}</td><td class="note">${w.w}</td></tr>`).join('')}`:''}
      </table>
    </div>

    <div class="wwa-sec">
      <div class="wwa-sech">Every removal she touched<em>${recs.length} ${WIN}, most recent first</em></div>
      <div class="sl-list">
        ${recs.map(x=>`<div class="sl-row">
          <div class="sl-time">${(()=>{
            const t0 = x.list[0].t;
            const today = new Date().toDateString();
            const yday  = new Date(Date.now()-86400000).toDateString();
            const dd = `${String(t0.getDate()).padStart(2,'0')}/${String(t0.getMonth()+1).padStart(2,'0')}`;
            const timed = x.list.find(e=>!e.dateOnly);
            if (!timed) return `<span class="sl-day">${dd}</span><span class="sl-sub">date only</span>`;
            const day = timed.t.toDateString()===today ? '' : timed.t.toDateString()===yday ? 'yesterday' : dd;
            return `${hhmm(timed.t)}${day?`<span class="sl-sub">${day}</span>`:''}`;
          })()}</div>
          <div class="sl-main">
            <div class="sl-name" title="${x.r.name.replace(/"/g,'&quot;')}">${x.r.name.length>62?x.r.name.slice(0,62)+'\u2026':x.r.name}</div>
            <div class="sl-meta">${[
              `<b>${(STATE_CONFIG[x.r.status]||{}).label||x.r.status}</b> now`,
              x.r.reason ? x.r.reason : null,
              qtyOf(x.r)>1 ? `${qtyOf(x.r)} units` : null,
              x.r.asin || null,
              x.list.length>1 ? `${x.list.length} actions` : null,
            ].filter(Boolean).join(' \u00b7 ')}</div>
            <div class="sl-acts">${x.list.slice().reverse().map(chip).join('')}</div>
          </div>
          <div class="sl-val">${cogVal(x.r)>0?fmtMoney(cogVal(x.r)*qtyOf(x.r)):'\u2014'}${
            Number(x.r.ramt)>0?`<span class="sl-sub2">${fmtMoney(x.r.ramt)} back</span>`:''}</div>
        </div>`).join('')}
      </div>
    </div>`;
}

