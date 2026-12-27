// -- Escalated to Jack / MD -- its own section, not a queue band --------------
// Jack: "separate section on page - away from action centre". These are the only
// claims where HE is the blocker, so burying them under twenty-five of Sarah's
// Not-started rows meant he scrolled past his own work every morning.
//
// It used to be a banner carrying a number and nothing else -- and "Awaiting MD
// response" appeared in no list anywhere in the app, so once he had emailed the
// MD the claim went dark. Both states are listed here with the one button each
// of them needs.
// ── Check-ins Jack did not do ───────────────────────────────────────────────
// Sarah is allowed to check something in — sometimes Jack asks her to. So this
// reports rather than blocks, and each row is dismissed individually: "yes, that
// was me asking her". Reads the stamp written by applyCheckinOutcome; anything
// checked in before this existed carries no stamp and is silently ignored,
// because claiming to know who did those would be a lie.
// Claims sitting in the reimbursement flow that never had a check-in. Twelve
// existed when the rule went in — all arrived early July, before the check-in
// flow was the only door, so this is history rather than anyone bypassing it.
// Listed so they can be corrected rather than quietly carried forever.
// Claims sitting at "Check Discord" whose MSC has already been answered. The
// check-in used to overwrite the outcome, so these were told to submit an MSC
// that Amazon had already approved — and nothing on the card could get past it.
let MSC_MOVED = [];
function repairMscFirstClaims() {
  const out = [];
  DB.forEach(r => {
    if (r.status !== 'checkdiscord') return;
    if (!hasEvidencePhotos(r)) return;   // evidence not confirmed yet — it belongs here
    const att = (r.msc_attempts || []).filter(a => a && a.outcome);
    const last = att.length ? att[att.length - 1] : null;
    if (!last) return;
    const to = last.outcome === 'approved'         ? 'mscapproved'
             : last.outcome === 'approved-reduced' ? 'mscreduced'
             : last.outcome === 'denied'           ? 'mscdenied'
             : last.outcome === 'error'            ? 'mscdenied'
             : last.outcome === 'needsdoc'         ? 'mscneedsdoc'
             : (last.outcome === 'review' || last.outcome === 'pending') ? 'mscreview'
             : '';
    if (!to || to === r.status) return;
    const ts = new Date().toISOString();
    if (!r.status_log) r.status_log = [];
    r.status_log.push(`${ts} | checkdiscord \u2192 ${to} (MSC was already answered when it was checked in)`);
    r.status = to; r.status_changed_at = ts;
    if (SUPABASE_READY && window.sbClient) {
      updateInSupabase(r.id, { status: to, status_changed_at: ts, status_log: r.status_log });
    }
    out.push({ code: r.rmv_code || '', name: r.name || '', to });
  });
  MSC_MOVED = out;
  return out.length;
}

function mscMovedHtml() {
  if (!MSC_MOVED.length) return '';
  let hidden = false;
  try { hidden = localStorage.getItem('rmv_mscmoved_hide') === '1'; } catch(e) {}
  if (hidden) return '';
  const label = st => (STATUS_LIST.find(x=>x.v===st)||{}).l || st;
  return `<div class="cka slim" style="border-color:color-mix(in srgb,var(--c-green) 38%,transparent);background:color-mix(in srgb,var(--c-green) 6%,transparent)" title="The MSC goes in when the removal is logged, but checking the box in used to overwrite that answer and send the claim back to Check Discord. These have been put where the MSC actually left them.">
    <div class="cka-hd">
      <span class="cka-t" style="color:var(--c-green);flex-shrink:0">${MSC_MOVED.length} moved on \u2014 MSC already answered:</span>
      <span class="mv-chips">${MSC_MOVED.slice(0,8).map(x=>`<span class="mv-chip"><b>${esc(x.code||x.name.slice(0,16))}</b> \u2192 ${esc(label(x.to))}</span>`).join('')}${MSC_MOVED.length>8?`<span class="mv-chip">+${MSC_MOVED.length-8} more</span>`:''}</span>
      <button class="cka-all" style="border-color:color-mix(in srgb,var(--c-green) 40%,transparent);color:var(--c-green);flex-shrink:0" onclick="hideMscMoved()">Got it</button>
    </div>
  </div>`;
}
function hideMscMoved() {
  try { localStorage.setItem('rmv_mscmoved_hide','1'); } catch(e) {}
  MSC_MOVED = []; renderPage(CURRENT_PAGE);
}

function jackWaitingHtml() {
  const daysIn = r => {
    const d = jackWaitDays(r);
    if (d !== null) return d;
    return r.status_changed_at ? Math.floor((Date.now()-new Date(r.status_changed_at))/86400000) : 0;
  };
  const rows = DB.filter(r => REIMB_STATUSES.includes(r.status)
                 && (needsJack(r) || r.status === 'escalated'))   // NOT mdsent — that is Amazon's clock
                 .sort((a,b) => daysIn(b) - daysIn(a));
  if (!rows.length) return '';
  const money = rows.reduce((a,r) => a + claimValue(r), 0);
  const oldest = daysIn(rows[0]) || 0;
  const mine = whoAmI() !== 'sarah';
  return `<div class="cka jw">
    <div class="cka-hd">
      <span class="cka-t">${rows.length} claim${rows.length!==1?'s':''} ${mine?'waiting on you':'waiting on Jack'}
        <span style="font-weight:400;color:var(--text3)">\u00b7 ${fmtMoney(money)} held up \u00b7 oldest ${oldest===0?'today':oldest+' day'+(oldest!==1?'s':'')}</span></span>
      <button class="cka-all" onclick="REIMB_FILTER='needsjack';navTo('reimb')">See them \u2192</button>
    </div>
    ${rows.slice(0,6).map(r => { const n = needsJack(r), d = daysIn(r);
      const ask = n ? n.text : 'Escalated to you \u2014 you have not emailed the MD yet';
      // The one button most likely to help, guessed from her own words. "Open
      // claim" is always there, so a wrong guess costs nothing.
      const ev = liveEvidenceLinks(r);
      const wantsPhoto = /photo|image|picture|pic\b|shot/i.test(ask);
      const extra = (wantsPhoto && ev.length)
        ? `<button class="jw-go" onclick="event.stopPropagation();openDiscordWithLink('${ev[0].url}')">Discord \u2197</button>` : '';
      return `<div class="jw-row" onclick="navToCard('${r.id}')">
        <span class="jw-d">${d===0?'today':d+'d'}</span>
        <span class="jw-m"><span class="jw-n">${r.rmv_code?`<b class="jw-code">${esc(r.rmv_code)}</b> `:''}${esc((r.name||'').slice(0,50))}</span>
          <span class="jw-ask">\u201c${esc((ask||'').slice(0,110))}\u201d</span>
          <span class="jw-st">${esc((STATE_CONFIG[r.status]||{}).label||r.status)}${
            hardDaysLeft(r)!==null?` \u00b7 ${hardDaysLeft(r) < 0 ? `${-hardDaysLeft(r)} days past the window` : `${hardDaysLeft(r)}d left on the claim`}`:''}</span></span>
        <span class="jw-v">${fmtMoney(claimValue(r))}</span>
        <span class="jw-acts">${extra}<button class="jw-go" onclick="event.stopPropagation();navToCard('${r.id}')">Open \u2192</button></span>
      </div>`; }).join('')}
    ${rows.length>6?`<div class="cka-more">and ${rows.length-6} more</div>`:''}
  </div>`;
}

function neverCheckedIn() {
  // "accepted as historic" in the trail is the durable version of the old
  // this-browser-only hide \u2014 accepted once, hidden on every computer.
  return DB.filter(r => REIMB_STATUSES.includes(r.status) && !r.checking_date
    && !(Array.isArray(r.status_log) && r.status_log.some(l => String(l).includes('accepted as historic'))));
}

function jackCheckinAlerts() {
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem('rmv_checkin_ack') || '[]'); } catch(e) {}
  const out = [];
  for (const r of DB) {
    const log = Array.isArray(r.status_log) ? r.status_log : [];
    // Acks written onto the claim — the durable version of "I asked for this".
    const acked = new Set();
    for (const line of log) {
      const a = String(line).match(/\| ack (\S+) \u00b7/) || String(line).match(/\| ack (\S+) ·/);
      if (a) acked.add(r.id + '|' + a[1]);
    }
    for (const line of log) {
      const m = String(line).match(/^(\S+) \| → (\S+) \((.*?)\) \| checked in by (.+)$/)
             || String(line).match(/^(\S+) \| \S+ → (writeoff) \((took the loss: .*?)\) \| by (.+)$/);
      if (!m) continue;
      if (/^Jack$/i.test(m[4])) continue;          // Jack's own actions are the norm
      const key = r.id + '|' + m[1];
      if (seen.includes(key) || acked.has(key)) continue;
      out.push({ r, key, at: m[1], outcome: m[3], by: m[4] });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

function ackCheckin(key) {
  // This browser remembers instantly…
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem('rmv_checkin_ack') || '[]'); } catch(e) {}
  seen.push(key);
  try { localStorage.setItem('rmv_checkin_ack', JSON.stringify(seen.slice(-500))); } catch(e) {}
  // …and the claim itself remembers for every browser. Local storage alone meant
  // Jack cleared these, opened the app elsewhere, and they all marched back.
  const rid = String(key).split('|')[0], ts = String(key).split('|')[1];
  const r = DB.find(x => x.id === rid);
  if (r) {
    if (!r.status_log) r.status_log = [];
    r.status_log.push(`${new Date().toISOString()} | ack ${ts} \u00b7 Jack confirmed this was asked for`);
    if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, { status_log: r.status_log });
  }
  renderPage(CURRENT_PAGE);
}

function ackAllCheckins() {
  const all = jackCheckinAlerts();
  if (!all.length) return;
  appDialog('Clear all ' + all.length + ' from this list? They stay in each claim’s history — this only takes them off your Overview.', {
    tone:'ask', title:'Clear the list', ok:'Clear them', cancel:'Keep them',
    onClose: yes => { if (!yes) return;
      let seen = []; try { seen = JSON.parse(localStorage.getItem('rmv_checkin_ack') || '[]'); } catch(e) {}
      all.forEach(a => {
        seen.push(a.key);
        const rr = a.r;
        if (rr) {
          if (!rr.status_log) rr.status_log = [];
          rr.status_log.push(`${new Date().toISOString()} | ack ${a.at} \u00b7 Jack confirmed this was asked for`);
          if (SUPABASE_READY && window.sbClient) updateInSupabase(rr.id, { status_log: rr.status_log });
        }
      });
      try { localStorage.setItem('rmv_checkin_ack', JSON.stringify(seen.slice(-500))); } catch(e) {}
      renderPage(CURRENT_PAGE); }
  });
}

function neverCheckedInHtml() {
  const rows = neverCheckedIn();
  if (!rows.length) return '';
  let dismissed = false;
  try { dismissed = localStorage.getItem('rmv_nci_hide') === '1'; } catch(e) {}
  if (dismissed) return '';

  // Every one of these carries the date the box arrived. That IS the check-in date
  // for a claim logged before the button existed, so the app can finish the whole
  // list in one press instead of asking twelve times for an answer it already has.
  const fixable = rows.filter(r => r.darr || r.dsub);
  const money   = rows.reduce((sum, r) => sum + cogVal(r) * qtyOf(r), 0);
  const dates   = rows.map(r => String(r.darr || r.dsub || '').slice(0,10)).filter(Boolean).sort();
  const span    = dates.length ? (dates[0] === dates[dates.length-1]
                    ? fmtDate(dates[0])
                    : `${fmtDate(dates[0])} \u2013 ${fmtDate(dates[dates.length-1])}`) : '';

  const row = r => {
    const d = String(r.darr || r.dsub || '').slice(0,10);
    const v = cogVal(r) * qtyOf(r);
    return `<div class="nci-row">
      <span class="nci-st">${esc((STATUS_LIST.find(x=>x.v===r.status)||{}).l || r.status)}</span>
      <span class="nci-nm" title="${esc(r.name||'')}">${esc((r.name||'').slice(0,58))}</span>
      ${v > 0 ? `<span class="nci-v">${fmtMoney(v)}</span>` : `<span class="nci-v none">no COG</span>`}
      <label class="nci-d" title="The date this was checked in. Filled from the arrival date \u2014 change it if you know better.">
        <input type="date" value="${d}" onchange="setCheckinDate('${r.id}', this.value)">
      </label>
    </div>`;
  };

  return `<div class="cka nci">
    <div class="cka-hd" style="flex-wrap:wrap;row-gap:6px">
      <span class="cka-t">${rows.length} claim${rows.length!==1?'s':''} in Reimbursements with no check-in date <span style="font-weight:400;color:var(--text3)">\u00b7 ${fmtMoney(money)} outside the deadline clocks \u2014 they pre-date the check-in button</span></span>
      <span style="flex:1"></span>
      ${fixable.length ? `<button class="cka-all" onclick="fixAllCheckinDates()">Use arrival dates (${fixable.length})</button>` : ''}
      <button class="cka-all" title="They came before the check-in button existed, so there is no real date to give them. This stops the app asking \u2014 on every computer \u2014 and invents nothing." onclick="acceptPreRuleClaims()">Leave them \u2014 stop asking</button>
      <button class="cka-all ghost2" onclick="hideNeverCheckedIn()">Hide</button>
    </div>
    <div class="nci-rows">${rows.slice(0,12).map(row).join('')}</div>
    ${rows.length>12?`<div class="cka-more">and ${rows.length-12} more \u2014 the buttons above cover them too</div>`:''}
  </div>`;
}

// One row, from the date box on the row itself. No dialog: the answer is already
// on screen, and asking twelve times for it is the thing that made this a chore.
function setCheckinDate(id, val) {
  const r = DB.find(x => x.id === id); if (!r || !val) return;
  r.checking_date = val;
  logActivity(r, 'check-in date set by hand (claim pre-dates the check-in button)');
  if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, { checking_date: val, status_log: r.status_log });
  renderPage(CURRENT_PAGE);
  flashSaved('Check-in date saved');
}

function fixAllCheckinDates() {
  const rows = neverCheckedIn().filter(r => r.darr || r.dsub);
  if (!rows.length) return;
  appDialog(`Set the check-in date on ${rows.length} claim${rows.length!==1?'s':''} to the date each box arrived?\n\nThat is the right date for claims logged before the check-in button existed, and it is what starts their deadline clocks. Any single one can still be changed afterwards.`, {
    tone:'ask', title:'Use the arrival dates', ok:`Set all ${rows.length}`, cancel:'Cancel',
    onClose: yes => {
      if (!yes) return;
      rows.forEach(r => {
        const d = String(r.darr || r.dsub).slice(0,10);
        r.checking_date = d;
        logActivity(r, 'check-in date set from the arrival date (bulk fix, claim pre-dates the check-in button)');
        if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, { checking_date: d, status_log: r.status_log });
      });
      renderPage(CURRENT_PAGE);
      flashSaved(`${rows.length} check-in dates set`);
    }
  });
}

// The honest way out. A claim logged before the check-in button existed has no
// true check-in date, and guessing one would put a made-up figure into the
// deadline maths. This records that they are historic and stops the nagging,
// without writing a date nobody can stand behind.
function acceptPreRuleClaims() {
  const rows = neverCheckedIn();
  if (!rows.length) return;
  appDialog(`Leave these ${rows.length} as they are?\n\nThey were logged before the check-in button existed, so there is no honest date to give them. They keep working exactly as now \u2014 they simply will not show a deadline countdown, and the app stops asking about them.\n\nNothing is deleted, and nothing new can join this list.`, {
    tone:'ask', title:'Historic claims \u2014 leave the dates blank', ok:'Leave them, stop asking', cancel:'Cancel',
    onClose: yes => {
      if (!yes) return;
      rows.forEach(r => {
        logActivity(r, 'no check-in date \u2014 pre-dates the check-in button, accepted as historic');
        if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, { status_log: r.status_log });
      });
      try { localStorage.setItem('rmv_nci_hide', '1'); } catch(e) {}
      renderPage(CURRENT_PAGE);
      flashSaved(`${rows.length} left as historic`);
    }
  });
}

function hideNeverCheckedIn() {
  appDialog('Hide this list? The claims stay exactly as they are — this only takes the reminder off your Overview. It comes back if a new one appears.', {
    tone:'ask', title:'Hide the list', ok:'Hide it', cancel:'Keep it',
    onClose: yes => { if (!yes) return;
      try { localStorage.setItem('rmv_nci_hide', '1'); } catch(e) {}
      renderPage(CURRENT_PAGE); }
  });
}

function checkinAlertHtml() {
  const rows = jackCheckinAlerts();
  if (!rows.length) return '';
  const ago = iso => { const d = Math.floor((Date.now() - new Date(iso)) / 86400000);
    return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };
  return `<div class="cka">
    <div class="cka-hd">
      <span class="cka-t">Done by someone other than you — ${rows.length} ${rows.length===1?'claim':'claims'}</span>
      <button class="cka-all" onclick="ackAllCheckins()">Clear all</button>
    </div>
    <div class="cka-sub">Check-ins are yours to make, and closing a claim as a loss is money we stopped chasing. Clear a row once you know it was meant.</div>
    ${rows.slice(0,8).map(a => `<div class="cka-row" onclick="navToCard('${a.r.id}')">
      <span class="cka-by">${esc(a.by)}</span>
      <span class="cka-nm">${esc((a.r.name||'').slice(0,56))}
        <span class="cka-meta">${esc(a.outcome)} · ${ago(a.at)}${a.r.rmv_code?' · '+esc(a.r.rmv_code):''}</span></span>
      <button class="cka-ok" onclick="event.stopPropagation();ackCheckin('${a.key}')" title="I asked her to do this one">I asked for this</button>
    </div>`).join('')}
    ${rows.length>8?`<div class="cka-more">and ${rows.length-8} more</div>`:''}
  </div>`;
}

function jackSectionHtml(escalated, mdSent, escOverdue, escMax) {
  // Three kinds of "only Jack can move this": escalations he must email the MD
  // about, ones already with the MD, and claims still waiting for his photos.
  const money = list => list.reduce((s,r)=>s+cogVal(r)*qtyOf(r), 0);   // per unit x units, never raw cog
  const photos = DB.filter(awaitingJacksPhotos);
  const all = [...escalated, ...mdSent, ...photos];
  const age = r => r.status_changed_at ? Math.floor((Date.now()-new Date(r.status_changed_at))/86400000) : null;
  const row = (r, kind) => {
    // For a claim waiting on photos, "days here" means days since you checked it
    // in — status_changed_at has not moved, so it would have read 0 days.
    const d = kind === 'pic'
      ? (() => { const t = r.checking_date || r.darr || r.dsub;
                 return t ? Math.floor((Date.now() - new Date(t)) / 86400000) : null; })()
      : age(r);
    const late = kind==='esc' && d!==null && d >= escMax;
    const v = cogVal(r)*qtyOf(r);
    return `<div class="jk-row" onclick="navToCard('${r.id}')">
      <span class="jk-kind ${kind}">${kind==='esc'?'Needs you':kind==='md'?'With the MD':'No photos yet'}</span>
      <span class="jk-nm">${(r.name||'').slice(0,58)}
        <span class="jk-meta">${[d!==null?(kind==='pic'?`checked in ${d} day${d!==1?'s':''} ago · nothing posted`:`${d} day${d!==1?'s':''} here`):null, r.rmv_code, r.asin, claimExpired(r)?'60-day window shut':null].filter(Boolean).join(' · ')}</span></span>
      ${late?`<span class="jk-late">over ${escMax} days</span>`:''}
      <span class="jk-val">${v>0?fmtMoney(v):'No COG'}</span>
      ${kind==='esc'
        ? `<button class="jk-do" onclick="event.stopPropagation();markMdSent('${r.id}')" title="You signal this by reacting on Discord — press it here once you have emailed the MD">✉ I have emailed the MD</button>`
        : kind==='md'
        ? `<button class="jk-do md" onclick="event.stopPropagation();openMdResponse('${r.id}')" title="The MD's answer comes back through the Amazon case log — record it here">The MD has replied</button>`
        : `<button class="jk-do pic" onclick="event.stopPropagation();showEvidenceCode(DB.find(x=>x.id==='${r.id}'))" title="Nothing has been posted for this claim yet. Tap for the code to put in Discord.">Show me the code</button>`}
    </div>`;
  };
  return `<div class="jk-sec">
    <div class="jk-head">
      <span class="jk-ico"><svg viewBox="0 0 16 16" fill="none" style="width:15px;height:15px"><path d="M8 13V3M3 8l5-5 5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
      <span class="jk-ttl">On you — escalated to Jack / MD
        <span class="jk-sub">${all.length} claim${all.length!==1?'s':''} · ${fmtMoney(money(all))} at stake${escOverdue.length?` · ${escOverdue.length} sitting over ${escMax} days`:''} — nobody else can move these</span></span>
      <button class="lnkbtn jk-view" onclick="event.stopPropagation();REIMB_FILTER='escalated';setTimeout(()=>navTo('reimb'),0)">Open in Reimbursements →</button>
    </div>
    <div class="jk-list">
      ${escalated.map(r=>row(r,'esc')).join('')}
      ${mdSent.map(r=>row(r,'md')).join('')}
      ${photos.map(r=>row(r,'pic')).join('')}
    </div>
  </div>`;
}
