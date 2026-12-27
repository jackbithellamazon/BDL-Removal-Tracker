// DETAIL MODAL --

// ── What to do with this claim, as numbered steps ────────────────────────────
// One source of truth. The claim card and the Details popup both render this, so
// the two can never say different things. Each step names the action, where it
// happens and — where there is one — carries the button that takes you there.
const SC_MSC  = 'https://sellercentral.amazon.co.uk/inventory-reimbursement/cost-management';
const SC_CASE = id => 'https://sellercentral.amazon.co.uk/cu/case-dashboard/view-case?caseID=' + id;
const SC_REIMB = id => 'https://sellercentral.amazon.co.uk/reportcentral/REIMBURSEMENTS/0/%7B%22filters%22:[%22%22,%22%22,%22'+id+'%22,%22%22],%22pageOffset%22:1,%22searchDays%22:365%7D';

function claimSteps(r) {
  if (!r) return {steps:[]};
  const today = new Date().toISOString().slice(0,10);
  const att   = r.msc_attempts || [];
  const last  = att.length ? att[att.length-1] : null;
  const nextNo = att.length + 1;
  const prev  = last?.cog ? fmtMoney(last.cog) : null;
  const cse   = (r.cases||[]).slice(-1)[0];
  const days  = r.status_changed_at ? Math.floor((Date.now() - new Date(r.status_changed_at))/86400000) : null;
  const sla   = SETTINGS.mscResultDays || 5;
  const cog   = cogVal(r);
  const S = [], out = {steps:S};

  // What is missing *for the step you are on*. Naming things the claim has long
  // since moved past turned this into a warning on 51 of 60 cards, which is noise.
  const gaps = [];
  const PRE_MSC = ['arrived','checkdiscord','mscsubmit','mscreview','mscdenied'];
  if (!cog && PRE_MSC.includes(r.status)) gaps.push('cost of goods');
  if (!hasDiscordLink(r.discord_photos_link) && ['arrived','checkdiscord'].includes(r.status)) gaps.push('Discord evidence link');
  if (r.status==='mscneedsdoc' && !r.invoice_link) gaps.push('supplier invoice link');
  if (gaps.length) out.blocked = gaps.join(' · ');

  const wait = () => { out.waiting = true; return out; };


  // An overdue re-update outranks whatever the status says.
  if (r.reupdate && r.reupdate < today && !HIST_STATUSES.includes(r.status)) {
    S.push({t:`Decide the figure for attempt #${nextNo}.${prev?` Attempt ${att.length} went in at ${prev} — the new one is your call, not the app's.`:''}`});
    S.push({t:'Submit the updated MSC in Seller Central.', go:{l:'MSC tool ↗', h:SC_MSC}});
    S.push({t:'Log it here so the clock resets.', go:{l:'+ MSC', c:`openAddMsc('${r.id}')`}});
    return out;
  }

  switch (r.status) {
    case 'transit': {
      // The box being in transit does not mean the claim is idle — the MSC may
      // already be in with Amazon and running its own clock.
      const sub = last && (last.outcome==='review'||last.outcome==='pending') ? last : null;
      if (sub) {
        const d = daysApart(sub.date, today);
        if (d !== null && d >= sla) {
          S.push({t:`The MSC has been with Amazon ${d} days and they answer within ${sla}. Open the MSC tool and read the result.`, go:{l:'MSC tool \u2197', h:SC_MSC}});
          S.push({t:'Log it here. If it is rejected the 30-day wait starts straight away, whether or not the box has landed.', go:{l:'+ MSC', c:`openAddMsc('${r.id}')`}});
        } else {
          S.push({t:`MSC submitted${sub.date?` on ${fmtDate(sub.date)}`:''} and with Amazon. Nothing to do on the claim${d!==null?` for ${sla-d} more day${sla-d!==1?'s':''}`:''}.`});
          S.push({t:'Check the box in on the Active page when it lands.'});
          wait();
        }
      } else if (!att.length) {
        S.push({t:'Submit the MSC now \u2014 do not wait for the box to arrive. Any rejection starts a 30-day wait, so the earlier it goes in the earlier that is over.', go:{l:'MSC tool \u2197', h:SC_MSC}});
        S.push({t:'Log the submission here.', go:{l:'+ MSC', c:`openAddMsc('${r.id}')`}});
        S.push({t:'Check the box in on the Active page when it lands.'});
      } else {
        S.push({t:'Check the box in on the Active page when it lands \u2014 the MSC side is up to date.'});
        wait();
      }
      break;
    }

    case 'arrived':
      S.push({t:'Open the Active page and press Check in on this row.'});
      S.push({t:'Record how many units arrived and what condition they are in. The claim cannot start until that is done.'});
      break;

    case 'checkdiscord': {
      // Once the bot has attached the message there is nothing to go and fetch —
      // the card was still saying "Open Discord for Jack's photos" next to the
      // very evidence it had already pulled in, which reads as a job not done.
      if (hasEvidencePhotos(r)) {
        S.push({t:'Evidence is in \u2014 the photos and Jack\u2019s wording arrived from Discord automatically. Read them below.', done:true});
      } else {
        S.push({t:"Open Discord #removals for Jack's photos, LPN and damage notes.",
                go: r.discord_photos_link ? {l:'Open Discord ↗', c:`openDiscordWithLink('${r.discord_photos_link}')`} : null});
      }
      // Only ask for a cost that isn't already known — most SKUs carry it.
      if (!(cogVal(r) > 0)) {
        S.push({t:'Enter the cost of goods below. Without it we cannot tell what this claim is worth.'});
      }
      // Since the MSC goes in when the removal is logged, most records arriving
      // here already have an attempt. Telling her to submit one again would have
      // her duplicate it — what is actually owed is reading the result.
      const _atts = (r.msc_attempts || []).filter(a => a && a.outcome);
      const _lastA = _atts.length ? _atts[_atts.length-1] : null;
      const _answered = _lastA && ['approved','approved-reduced','denied','error'].includes(_lastA.outcome);
      if (_answered || (_lastA && _lastA.outcome === 'needsdoc')) {
        const _word = !_lastA ? '' : _lastA.outcome === 'approved' ? 'APPROVED' : _lastA.outcome === 'approved-reduced' ? 'APPROVED at a reduced figure' : _lastA.outcome === 'needsdoc' ? 'answered \u2014 they want the supplier invoice' : 'denied';
        S.push({t:`The MSC is already ${_word} — nothing to log. Once the photos above are in, this claim moves itself to the next step.`, done: hasEvidencePhotos(r)});
      } else if (_atts.length || (r.msc_attempts||[]).length) {
        S.push({t:`MSC attempt ${(r.msc_attempts||[]).length} is in and waiting on Amazon — open the MSC tool, read the answer, then log it here.`, go:{l:'MSC tool ↗', h:SC_MSC}});
      } else {
        S.push({t:'Submit the MSC in Seller Central, then log the attempt here.', go:{l:'MSC tool ↗', h:SC_MSC}});
      }
      break;
    }

    case 'mscsubmit':
    case 'mscreview': {
      if (days === null) {
        S.push({t:'Open the MSC tool, read the result, then log it here.', go:{l:'MSC tool ↗', h:SC_MSC}});
        S.push({t:'Log approved, reduced or rejected.', go:{l:'+ MSC', c:`openAddMsc('${r.id}')`}});
      } else if (days < sla) {
        S.push({t:`Nothing to do yet — Amazon answers within ${sla} days, so check back in ${sla-days} day${sla-days!==1?'s':''}.`});
        S.push({t:'Then open the MSC tool and log whatever it says.', go:{l:'MSC tool ↗', h:SC_MSC}});
        wait();
      } else {
        S.push({t:`It is day ${days} — the result should be there. Open the MSC tool.`, go:{l:'MSC tool ↗', h:SC_MSC}});
        S.push({t:'Log approved, reduced or rejected.', go:{l:'+ MSC', c:`openAddMsc('${r.id}')`}});
      }
      break;
    }

    case 'mscapproved':
      // The generator logs every copy, so the app knows the wording is done.
      const _worded = caseLogFor(r).length > 0;
      S.push(_worded
        ? {t:'Case wording generated and copied \u2014 done.', done:true}
        : {t:'Amazon has agreed the money. Generate the case wording.', go:{l:'Case msg', c:`openCaseGenModal('${r.id}')`}});
      S.push({t:'Open a Seller Support case and paste it in.', go:{l:'Seller Support \u2197', h:'https://sellercentral.amazon.co.uk/cu/contact-us'}});
      S.push({t:'Paste the case ID here \u2014 the claim moves itself to Case opened.', go:{l:'+ Case', c:`openAddCase('${r.id}')`}});
      break;

    case 'mscreduced':
      S.push({t:`Amazon agreed less than we claimed${cog&&r.ramt?` — ${fmtMoney(cog*qtyOf(r)-r.ramt)} short`:''}. Generate the case wording.`, go:{l:'Case msg', c:`openCaseGenModal('${r.id}')`}});
      S.push({t:'Open a Seller Support case with it and put the shortfall to them.', go:{l:'Seller Support ↗', h:'https://sellercentral.amazon.co.uk/cu/contact-us'}});
      S.push({t:'Log the case ID here.', go:{l:'+ Case', c:`openAddCase('${r.id}')`}});
      break;

    case 'mscdenied': {
      const w = mscWaitState(r);
      if (!w) {
        S.push({t:'Enter the date Amazon rejected it, below.'});
        S.push({t:`Everything else — the ${SETTINGS.mscWaitDays||30}-day wait and the date you can try again — is worked out from that.`});
      } else if (w.windowClosed) {
        S.push({t:'The 60-day window has gone, so a new MSC will not be accepted.'});
        S.push({t:'Escalate to Jack or write it off. Do not spend time resubmitting this one.'});
      } else if (w.ready) {
        S.push({t:`Decide the figure for attempt #${w.nextNo}.${prev?` Attempt ${att.length} went in at ${prev} — your call, and going lower is not the answer.`:''}`});
        S.push({t:'Submit the updated MSC in Seller Central.', go:{l:'MSC tool ↗', h:SC_MSC}});
        S.push({t:'Log it here.', go:{l:'+ MSC', c:`openAddMsc('${r.id}')`}});
      } else {
        S.push({t:`Nothing to do until ${fmtDate(w.eligibleOn)} — ${w.daysLeft} day${w.daysLeft!==1?'s':''} away. Amazon will not accept an updated MSC before the wait is over.`});
        S.push({t:`It comes back into your list on the day.${prev?` Attempt ${att.length} went in at ${prev}; you choose the new figure then.`:''}`});
        wait();
      }
      break;
    }

    case 'mscneedsdoc':
      // Amazon wants proof of value. The invoice hunt is the whole job here:
      // her own account on the site it was bought from, or Jack pulls it from
      // Amazon. Supplying it continues THIS attempt — it is not a new one.
      if (r.invoice_link) {
        S.push({t:'Invoice attached \u2014 done.', done:true, go:{l:'Open invoice \u2197', h:r.invoice_link}});
      } else {
        S.push({t:'Get the supplier invoice: log into the site it was bought from and download it \u2014 or ask Jack to pull it from Amazon.'});
        S.push({t:'Attach it here with + Invoice link (Google Drive).'});
      }
      S.push({t:'Send it to Amazon in the MSC tool \u2014 they will not look at this claim without it.', go:{l:'MSC tool \u2197', h:SC_MSC}});
      S.push({t:'Then log their answer here \u2014 that closes this step and updates this attempt, not a new one.', go:{l:'Log their answer', c:`openMscUpdateLast('${r.id}')`}});
      break;

    case 'caseopen':
      const _wait = SETTINGS.caseOpenMaxDays || 5;
      if (days !== null && days < _wait) {
        // Amazon has the case and has not had time to answer. Nothing is owed.
        S.push({t:`Waiting on Amazon \u2014 nothing to do yet. Cases are usually answered in 3\u20135 days.`, done:true});
        S.push({t:`Day ${days} of ${_wait}. If nothing is logged by day ${_wait}, this comes back into your list by itself to be chased.`});
        if (cse?.id) S.push({t:'Amazon replied already? Press this and say what they said:', go:{l:'Amazon answered \u2192', c:`caseAnswered('${r.id}')`, primary:true}});
      } else {
        S.push({t:`Open the case in Seller Central${cse?.id?` (${cse.id})`:''} and read the latest reply.`,
                go: cse?.id ? {l:'Open case \u2197', h:SC_CASE(cse.id)} : null});
        S.push({t:'Log the outcome \u2014 three buttons, nothing to type.', go:{l:'Amazon answered \u2192', c:`caseAnswered('${r.id}')`}});
      }
      if (days !== null && days >= (SETTINGS.caseOpenMaxDays||5))
        S.push({t:`It has been ${days} days with nothing logged. Chase it, or hold it back for ${SETTINGS.caseSnoozeDays||3} more days.`, go:{l:'Snooze', c:`snoozeCase('${r.id}')`}});
      break;

    case 'escalated':
      S.push({t:'Check Discord for a reaction from Jack on this item — that is how he signals he has emailed the MD.'});
      S.push({t:'Check the message to the MD. It is written from this claim.', go:{l:'MD message', c:`openMdMessage('${r.id}')`}});
      S.push({t:'Mark it here once he has.', go:{l:'Jack has emailed MD', c:`markMdSent('${r.id}')`}});
      break;

    case 'mdsent':
      S.push({t:"Watch the Amazon case log for the MD's reply.", go: cse?.id ? {l:'Open case ↗', h:SC_CASE(cse.id)} : null});
      S.push({t:'It comes back either reimbursed or rejected — log which.', go:{l:'MD replied', c:`openMdResponse('${r.id}')`}});
      wait();
      break;

    case 'reimbpending': {
      const _rw = SETTINGS.reimbVerifyDays || 5;
      if (days !== null && days < 3) {
        S.push({t:`Amazon is paying — the money usually shows in 3–5 days. Nothing to do until day 3.`, done:true});
        S.push({t:`Day ${days} of ${_rw}. From day 3, check the reimbursements report:`, go:{l:'Reimb report ↗', h: r.reimbid ? SC_REIMB(r.reimbid) : 'https://sellercentral.amazon.co.uk/reportcentral/REIMBURSEMENTS/0'}});
      } else {
        S.push({t:`Open the Amazon reimbursements report and search the ${r.reimbid ? 'ID ' + r.reimbid : 'ASIN or product name'}.`,
                go:{l:'Reimb report ↗', h: r.reimbid ? SC_REIMB(r.reimbid) : 'https://sellercentral.amazon.co.uk/reportcentral/REIMBURSEMENTS/0'}});
        S.push({t: r.reimbid
                ? 'Money showing? Press this — the amount and Reimbursement ID are already filled in.'
                : 'Money showing? Copy the Reimbursement ID off the report, then press this — the amount is already filled in, paste the ID, done.',
                go:{l:'Mark reimbursed', c:`markReimbursed('${r.id}')`, primary:true}});
        if (days !== null && days >= _rw)
          S.push({t:`It has been ${days} days and Amazon normally pays within ${_rw}. If nothing is showing, chase it on the case.`,
                  go: cse?.id ? {l:'Open case ↗', h:SC_CASE(cse.id)} : null});
      }
      break;
    }

    case 'reimbursed':
      S.push({t:'Finished — nothing more to do on this one.'});
      return wait();

    default:
      if (HIST_STATUSES.includes(r.status)) { S.push({t:'Closed — nothing more to do on this one.'}); return wait(); }
      S.push({t:'No step set for this status yet. Move it on with the status chip at the top of the card.'});
  }
  return out;
}

// Steps as a plain sentence, for anywhere that only has room for one line.
function stepsSentence(r) {
  const S = claimSteps(r).steps || [];
  return S.map(x=>x.t).join(' ');
}

// Numbered rendering shared by the claim card and the Details popup.
function renderSteps(r, opts) {
  const o = claimSteps(r);
  const S = o.steps || [];
  if (!S.length) return '';
  const one = S.length === 1;
  const li = S.map((st,i)=>{
    // The first undone step with a button is THE thing to do — it dresses loud.
    const pri = st.go && !st.done && (st.go.primary || i === S.findIndex(x => !x.done && x.go));
    const go = st.go ? (st.go.h
      ? `<a class="rc-stepgo${pri?' primary':''}" href="${st.go.h}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${st.go.l}</a>`
      : `<button class="rc-stepgo${pri?' primary':''}" onclick="event.stopPropagation();${st.go.c}">${st.go.l}</button>`) : '';
    // A done step gets a green tick instead of a number — a finished job must
    // not read as an instruction still owed.
    const marker = st.done
      ? `<span class="rc-stepn rc-stepdone">\u2713</span>`
      : (one ? '' : `<span class="rc-stepn">${i+1}</span>`);
    return `<li class="rc-stepli${one?' solo':''}${st.done?' is-done':''}">${marker}<span class="rc-stept">${st.t}</span>${go}</li>`;
  }).join('');
  const blocked = o.blocked ? `<div class="rc-blocked"><b>Still needed:</b> ${o.blocked}</div>` : '';
  return `<ol class="rc-steplist${o.waiting?' is-waiting':''}${opts&&opts.big?' big':''}">${li}</ol>${blocked}`;
}

// One source of truth for "what do I do with this claim". The detail popup shows
// it as a banner; the claim card shows the same sentence in its status row, so the
// two can never drift apart.
function buildDetailBanner(r) {
  const d = detailState(r);
  if (!d.message) return '';
  const {color, icon, message, nextStep, lastAttempt, attempts} = d;
  return `<div style="background:${withAlpha(color,'18')};border:2px solid ${withAlpha(color,'66')};border-radius:8px;padding:12px 16px;margin-bottom:16px">
    <div style="display:flex;align-items:flex-start;gap:10px">
      <span style="font-size:18px;flex-shrink:0">${icon}</span>
      <div style="flex:1">
        <div style="font-size:13px;font-weight:700;color:${color};margin-bottom:4px">${message}</div>
        <div class="rc-right-label" style="margin:8px 0 5px">Do this next</div>
        ${renderSteps(r,{big:true}) || `<div style="font-size:12px;color:var(--text2)">${nextStep}</div>`}
        ${lastAttempt ? `<div style="font-size:11px;color:var(--text3);margin-top:4px">MSC: ${attempts.length} attempt${attempts.length!==1?'s':''} logged \u00b7 Last: ${lastAttempt.outcome} on ${fmtDate(lastAttempt.date)}${lastAttempt.cog?' \u00b7 COG \u00a3'+Number(lastAttempt.cog).toFixed(2):''}</div>` : ''}
      </div>
    </div>
  </div>`;
}

function detailState(r) {
  const today = new Date().toISOString().split('T')[0];
  const nowMs = Date.now();
  const attempts = r.msc_attempts || [];
  const lastAttempt = attempts.length ? attempts[attempts.length-1] : null;
  const nextAttemptNum = attempts.length + 1;
  // Jack's rule: never nudge a lower COG to get a faster approval. Show what was
  // already tried so Sarah decides the new figure herself.
  const prevCog = lastAttempt?.cog ? fmtMoney(lastAttempt.cog) : null;
  const daysSinceStatus = r.status_changed_at ? Math.floor((nowMs - new Date(r.status_changed_at))/86400000) : null;

  let banner = '', color = '', icon = '', message = '', nextStep = '';

  if (r.status === 'transit') {
    color='var(--blue)'; icon='🚚';
    message = 'Item is in transit to BDL.';
    nextStep = 'Nothing to do yet. When the box lands, check it in on the Active page and say what condition the stock is in.';

  } else if (r.status === 'arrived') {
    color='var(--amber)'; icon='📦';
    message = 'Item has arrived at BDL — needs checking in.';
    nextStep = 'Open the Active page, press Check in on this row, and record how many units arrived and in what condition. Until that is done the claim cannot start.';

  } else if (r.status === 'checkdiscord') {
    color='var(--purple)'; icon='📱';
    message = 'Check Discord #removals for photos, LPN and damage notes.';
    nextStep = 'Enter the cost of goods below, then submit the MSC in Seller Central and press + MSC to log it. Without a COG we cannot tell what this claim is worth.';

  } else if (r.status === 'mscsubmit') {
    const days = daysSinceStatus;
    if (days !== null && days >= 5) {
      color='var(--amber)'; icon='⏰';
      message = `MSC submitted ${days} days ago — result should be ready.`;
      nextStep = 'Open the MSC tool in Seller Central, read the result, then press + MSC and log it here.';
    } else {
      color='var(--blue)'; icon='⏳';
      message = `MSC submitted${days!==null?' '+days+' days ago':''} — waiting for result (up to 5 days).`;
      nextStep = 'Amazon answers within 5 days. Check the MSC tool on day 5 and log whatever it says.';
    }

  } else if (r.status === 'mscreview') {
    const days = daysSinceStatus;
    if (days !== null && days >= 5) {
      color='var(--amber)'; icon='⏰';
      message = `MSC under review for ${days} days — should have a result by now.`;
      nextStep = 'The result should be there now. Open the MSC tool, then press + MSC to log approved, reduced or rejected.';
    } else {
      color='var(--blue)'; icon='⏳';
      message = `MSC under review${days!==null?' — day '+days+' of 5':''}.`;
      nextStep = `Nothing to do yet \u2014 Amazon answers within 5 days${days!==null?', so check back in '+(5-days)+' day'+((5-days)===1?'':'s'):''}. Then open the MSC tool and log the result.`;
    }

  } else if (r.status === 'mscdenied') {
    const denialDate = r.dmsc_checked;
    if (denialDate) {
      const appealDeadline = new Date(denialDate);
      appealDeadline.setDate(appealDeadline.getDate() + 30);
      const daysLeft = Math.ceil((appealDeadline - new Date()) / 86400000);
      if (daysLeft < 0) {
        color='var(--red)'; icon='🔴';
        message = `30-day appeal window EXPIRED ${Math.abs(daysLeft)} days ago.`;
        nextStep = 'The 60-day window has gone, so a new MSC will not be accepted. Escalate to Jack or write it off — do not spend time resubmitting.';
      } else if (daysLeft <= 7) {
        color='var(--red)'; icon='⚠';
        message = `MSC denied — only ${daysLeft} days left in appeal window!`;
        nextStep = `Resubmit MSC attempt #${nextAttemptNum} URGENTLY.${prevCog?' Last submitted '+prevCog+' \u2014 you choose the new figure.':''}`;
      } else {
        color='var(--amber)'; icon='🔄';
        message = `MSC denied — ${daysLeft} days until resubmission window (${fmtDate(appealDeadline.toISOString().split('T')[0])}).`;
        nextStep = `Nothing to do until then \u2014 Amazon will not accept an updated MSC before the wait is over. It will come back into your list on the day.${prevCog?' Last submitted '+prevCog+', and you choose the new figure.':''}`;
      }
    } else {
      color='var(--red)'; icon='✗';
      message = 'MSC denied — enter the denial date below to calculate your 30-day resubmission window.';
      nextStep = 'Enter the date Amazon rejected it below. Everything else — the 30-day wait and the date you can try again — is worked out from that.';
    }

  } else if (r.status === 'escalated') {
    color='var(--pink)'; icon='⬆';
    message = 'Escalated to Jack / MD — awaiting their response.';
    nextStep = 'Jack reacts on Discord once he has emailed the MD. Check for his reaction, mark it here, then watch the Amazon case for the reply.';

  } else if (r.status === 'mscapproved' || r.status === 'mscreduced') {
    color='var(--green)'; icon='✓';
    message = r.status === 'mscapproved' ? 'MSC Approved — open a Seller Support case to claim.' : 'MSC Approved (reduced amount) — open a case to claim.';
    nextStep = 'Amazon has agreed the money. Press Case msg to generate the wording, open a Seller Support case with it, then press + Case to log the case ID. Nothing gets paid until a case is open.';

  } else if (r.status === 'mscneedsdoc') {
    color='var(--purple)'; icon='📄';
    message = 'Document required — Amazon needs an invoice or evidence.';
    nextStep = 'Find the supplier invoice in Google Drive and paste its link into Evidence below. Amazon will not look at this claim without it.';

  } else if (r.status === 'caseopen') {
    const days = daysSinceStatus;
    color='var(--cyan)'; icon='📋';
    message = `Case open${days!==null?' — day '+days:''}.`;
    nextStep = 'Amazon has the case. Check the case log in Seller Central for a reply and log the outcome here — if it goes quiet past the chase limit it will come back into your list.';

  } else if (r.status === 'reimbpending') {
    const days = daysSinceStatus;
    if (days !== null && days >= 5) {
      color='var(--cyan)'; icon='💰';
      message = `Reimbursement pending for ${days} days — should have reflected by now.`;
      nextStep = r.reimbid
        ? `Check the Amazon reimbursements report for ID ${r.reimbid}. If the money has landed, press Mark reimbursed and this claim is finished.`
        : 'Check the Amazon reimbursements report. If the money has landed, press Mark reimbursed and this claim is finished.';
    } else {
      color='var(--cyan)'; icon='⏳';
      message = `Reimbursement pending${days!==null?' — day '+days+' of 5':''} — Amazon processing.`;
      nextStep = 'Check the Amazon reimbursements report. If the money has landed, press Mark reimbursed and this claim is finished.';
    }

  } else if (r.status === 'reimbursed') {
    color='var(--green)'; icon='✅';
    message = 'Reimbursement confirmed and received.';
    nextStep = 'Finished — nothing more to do on this one.';
  }

  // Overdue reupdate override (always show if overdue, regardless of status)
  if (r.reupdate && r.reupdate < today && !['reimbursed','sentnew','sentused','sentout','writeoff','cancelled'].includes(r.status)) {
    const daysOverdue = Math.ceil((new Date() - new Date(r.reupdate)) / 86400000);
    color='var(--red)'; icon='⏰';
    message = `MSC reupdate overdue by ${daysOverdue} day${daysOverdue!==1?'s':''} — was due ${fmtDate(r.reupdate)}.`;
  }
  // The steps are the source of truth; this is the same content on one line.
  nextStep = stepsSentence(r) || nextStep;

  return {color, icon, message, nextStep, lastAttempt, attempts};
}

function openDetail(id) {
  const r = DB.find(x=>x.id===id);
  if (!r) return;

  // RET SKU auto-generator — removes 4-digit date suffix, converts to return format
  // Jack, 29 Aug: "ret sku should be 1 unit not 5 even if the og was 5."
  //
  // This modal had its own private RET SKU built from two regexes, and it agreed
  // with generateRetSku() on NONE of the 207 records where both produced one. It
  // kept the original quantity (Bosch_..._TFTJ_03 instead of _01_Ret), never added
  // the _Ret suffix, and only stripped 4-digit dates — so a 5-digit one like
  // 16066 came through untouched. On the 125 Amazon-style SKUs it echoed the SKU
  // back unchanged and labelled it RET, including ones that were already returns.
  //
  // One implementation now. A return is always one unit, and generateRetSku is
  // the thing that knows that.
  const retSku = generateRetSku(r.sku);
  // Wider than generateRetSku's own already-a-return test, which accepts _Ret
  // exactly. Real SKUs carry _RetU too, and calling one of those a format problem
  // sends you hunting a fault that is not there. This picks the wording only —
  // it never decides whether a RET SKU gets generated.
  const retNote = (!retSku && r.sku)
    ? (/_Ret[A-Za-z]?(_|$)/i.test(r.sku) ? 'already a RET SKU' : 'no RET — check SKU format')
    : '';

  // Next MSC submit date from last denied attempt
  const lastDeniedAttempt = (r.msc_attempts||[]).slice().reverse().find(a=>a.outcome==='denied'&&a.next_date);
  // Only chase the next MSC submission while the claim is still open — once an item
  // is reimbursed / sent back / closed there is nothing left to resubmit, but the
  // date lingers in the MSC attempt history so the banner used to show regardless.
  const stillOpen = !HIST_STATUSES.includes(r.status);
  const nextMscDate = stillOpen ? (r.reupdate || lastDeniedAttempt?.next_date || '') : '';
  const nextMscDaysLeft = nextMscDate ? Math.ceil((new Date(nextMscDate)-new Date())/86400000) : null;
  const today = new Date().toISOString().split('T')[0];
  const nextMscOverdue = nextMscDate && nextMscDate < today;

  document.getElementById('detail-modal').innerHTML = `
    <div style="display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:12px;gap:12px">
      <div style="flex:1;min-width:0">
        <div class="modal-title" style="margin-bottom:2px;font-size:14px;line-height:1.3">${r.name}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
          ${r.asin?`<span class="dm-chip" onclick="copyText('${r.asin}',this)" title="Click to copy ASIN">${r.asin}</span>`:''}
          ${r.fnsku?`<span class="dm-chip" onclick="copyText('${r.fnsku}',this)" title="Click to copy FNSKU">${r.fnsku}</span>`:''}
          ${r.sku?`<span class="dm-chip blue" onclick="copyText('${r.sku}',this)" title="Click to copy SKU">${r.sku}</span>`:''}
          ${retSku?`<span class="dm-chip red" onclick="copyText('${retSku}',this)" title="Click to copy RET SKU — always 1 unit, whatever the original quantity">RET: ${retSku}</span>`
                  :retNote?`<span class="dm-chip" style="opacity:.6;font-style:italic" title="${retNote==='already a RET SKU'?'This SKU is already a return SKU, so there is nothing to generate.':'Expected format: Channel_BuyCost_Date_SellPrice_Source_Qty'}">RET: ${retNote}</span>`:''}
          ${r.oid?`<span class="dm-chip" onclick="copyText('${r.oid}',this)" title="Click to copy Removal ID">${r.oid}</span>`:''}
          ${r.reimbid?`<span class="dm-chip green" onclick="copyText('${r.reimbid}',this)" title="Click to copy Reimbursement ID">${r.reimbid}</span>`:''}
          <span class="dm-chip static">${SL[r.status]||r.status}</span>
        </div>
      </div>
      <button onclick="closeModal('detail-overlay');renderPage(CURRENT_PAGE)" style="background:none;border:none;color:var(--text3);cursor:pointer;font-size:22px;padding:0;line-height:1;flex-shrink:0" title="Close">×</button>
    </div>

    ${buildDetailBanner(r)}

    ${nextMscDate ? `
    <div style="background:${nextMscOverdue?'var(--red-bg)':'var(--amber-bg)'};border:1px solid ${nextMscOverdue?'var(--red)':'var(--amber)'};border-radius:8px;padding:10px 14px;margin-bottom:12px;display:flex;align-items:center;gap:12px">
      <span style="font-size:20px">${nextMscOverdue?'🔴':'⏰'}</span>
      <div style="flex:1">
        <div style="font-size:12px;font-weight:700;color:${nextMscOverdue?'var(--red)':'var(--amber)'}">${nextMscOverdue?`Next MSC submission overdue by ${Math.abs(nextMscDaysLeft)} days`:`Next MSC submission in ${nextMscDaysLeft} days`}</div>
        <div style="font-size:11px;color:var(--text2);margin-top:2px">Due: ${fmtDate(nextMscDate)}${lastDeniedAttempt?.cog?` \u00b7 Last submitted ${fmtMoney(lastDeniedAttempt.cog)} and rejected`:''}</div>
      </div>
      <button onclick="openAddMsc('${r.id}')" style="background:${nextMscOverdue?'var(--red)':'var(--amber)'};border:none;color:white;border-radius:6px;padding:6px 12px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap">+ Log MSC now</button>
    </div>` : ''}

    <div class="modal-sub">Product info</div>
    <div class="fg g3">
      <div class="field"><label>Product name</label><input value="${r.name||''}" onchange="upd('${r.id}','name',this.value)"></div>
      <div class="field"><label>ASIN</label><input value="${r.asin||''}" onchange="upd('${r.id}','asin',this.value)"></div>
      <div class="field"><label>FNSKU</label><input value="${r.fnsku||''}" onchange="upd('${r.id}','fnsku',this.value)"></div>
    </div>
    <div class="fg g3" style="margin-top:10px">
      <div class="field"><label>SKU</label><input value="${r.sku||''}" onchange="upd('${r.id}','sku',this.value)"></div>
      <div class="field"><label>LPN <span style="color:var(--text3);font-size:10px">(from the Discord photo \u2014 available after check-in)</span></label><input value="${r.lpn||''}" placeholder="e.g. 2825" data-lpn="${r.id}" onchange="upd('${r.id}','lpn',this.value);flashSaved(this)">${lpnHint(r)}</div>
      <div class="field"><label>Quantity</label><input type="number" value="${r.qord||1}" onchange="upd('${r.id}','qord',+this.value)"></div>
    </div>

    <div class="modal-sub">Order details</div>
    <div class="fg g3">
      <div class="field"><label>Removal Order ID</label><input value="${r.oid||''}" onchange="upd('${r.id}','oid',this.value)">
        ${r.oid?`<div style="margin-top:4px"><a href="https://sellercentral.amazon.co.uk/recoveryui/removal-order/detail?sourceRemovalOrderId=${r.oid}" target="_blank" style="font-size:11px;color:var(--blue)">Open in Seller Central ↗</a></div>`:''}
      </div>
      <div class="field"><label>Shipment ID</label><input value="${r.shipid||''}" onchange="upd('${r.id}','shipid',this.value)"></div>
      <div class="field"><label>Tracking number</label><input value="${r.tracking||''}" onchange="upd('${r.id}','tracking',this.value)"></div>
    </div>
    <div class="fg g3" style="margin-top:10px">
      <div class="field"><label>Date Amazon removed</label><input type="date" value="${r.dsub||''}" onchange="upd('${r.id}','dsub',this.value)" title="From Seller Central — starts the 60-day MSC countdown"></div>
      <div class="field"><label>Date Delivered</label><input type="date" value="${r.ddeliv||''}" onchange="upd('${r.id}','ddeliv',this.value)"></div>
      <div class="field"><label>COG £ (inc VAT)</label><input type="number" step="0.01" value="${r.cog||''}" onchange="upd('${r.id}','cog',+this.value)"></div>
      <div class="field"><label>Already reimbursed by Amazon? <span class="am-lbl-note">before removal</span></label>
        <select onchange="if((this.value==='yes')!==!!DB.find(x=>x.id==='${r.id}').already_reimbursed){toggleAlreadyReimb('${r.id}')}" title="Moved here from the Active table — it had been set on 0 of 285 records. Sarah's check-in verdict covers the real cases.">
          <option value="no"${r.already_reimbursed?'':' selected'}>No</option>
          <option value="yes"${r.already_reimbursed?' selected':''}>Yes — Amazon paid before the removal</option>
        </select></div>
    </div>
    <div class="fg g2" style="margin-top:10px">
      <div class="field"><label>Order source</label><select onchange="upd('${r.id}','src',this.value)"><option value="seller"${r.src==='seller'?' selected':''}>Seller-initiated</option><option value="amazon"${r.src==='amazon'?' selected':''}>Amazon auto</option></select></div>
      <div class="field"><label>Reason for removal</label><input value="${r.reason||''}" onchange="upd('${r.id}','reason',this.value)"></div>
    </div>

    <div class="sep"></div>
    <div class="modal-sub">Damage / condition notes</div>
    <div class="field"><textarea onchange="upd('${r.id}','damage',this.value)" placeholder="Describe damage, missing parts, condition from Discord check-in..." style="min-height:70px">${r.damage||''}</textarea></div>

    <div class="sep"></div>
    <div class="modal-sub" style="color:var(--purple)">📄 Invoice / Documents</div>
    <div class="fg g1" style="margin-bottom:10px">
      <div class="field">
        <label>Google Drive / Invoice Link</label>
        <div style="display:flex;gap:8px;align-items:center">
          <input value="${r.invoice_link||''}" placeholder="Paste Google Drive link to invoice..." onchange="upd('${r.id}','invoice_link',this.value)" style="flex:1">
          ${r.invoice_link?`<a href="${r.invoice_link}" target="_blank" style="background:var(--blue-bg);border:1px solid color-mix(in srgb, var(--blue) 33%, transparent);color:var(--blue);border-radius:6px;padding:6px 10px;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap;flex-shrink:0">Open ↗</a>`:''}
        </div>
        ${invoiceHint(r)}
      </div>
    </div>
    <div class="field">
      <label>Invoice / document notes</label>
      <textarea onchange="upd('${r.id}','invoice_notes',this.value)" placeholder="e.g. Invoice from supplier dated 15/04/2026 — use for MSC appeal. File: HP300PET-INV.pdf" style="min-height:60px">${r.invoice_notes||''}</textarea>
    </div>

    <div class="sep"></div>
    <div class="modal-sub" style="color:var(--amber)">MSC Submissions</div>
    ${mscEligibilityLine(r)}
    <div style="font-size:11px;color:var(--text3);margin-bottom:8px">Every submission is kept, never overwritten. Amazon enforces a ${SETTINGS.mscWaitDays||30}-day wait between attempts. The figure you resubmit at is your call.</div>
    <div id="dm-msc-${r.id}"></div>
    <button class="btn btn-sm" style="margin-top:8px;background:var(--amber-bg);border-color:var(--amber);color:var(--amber);font-weight:700" onclick="openAddMsc('${r.id}')">+ Log MSC Submission</button>

    <div class="sep"></div>
    <div class="modal-sub">Amazon Case Attempts</div>
    <div style="font-size:11px;color:var(--text3);margin-bottom:8px">Log after MSC is approved — open Seller Support case to claim.</div>
    <div id="dm-cases-${r.id}"></div>
    <button class="btn btn-sm" style="margin-top:8px" onclick="openAddCase('${r.id}')">+ Log Case Attempt</button>

    <div class="sep"></div>
    <div class="modal-sub">Reimbursement</div>
    <div class="fg g3">
      <div class="field"><label>Amount reimbursed £</label><input type="number" step="0.01" value="${r.ramt||''}" onchange="upd('${r.id}','ramt',+this.value)"></div>
      <div class="field"><label>Reimbursement ID</label><input value="${r.reimbid||''}" placeholder="e.g. 8318367312" onchange="upd('${r.id}','reimbid',this.value)">
        ${r.reimbid?`<div style="margin-top:4px"><a href="https://sellercentral.amazon.co.uk/reportcentral/REIMBURSEMENTS/0/%7B%22filters%22:[%22%22,%22%22,%22${r.reimbid}%22,%22%22],%22pageOffset%22:1,%22searchDays%22:365%7D" target="_blank" style="font-size:11px;color:var(--green)">Check in Amazon ↗</a></div>`:''}</div>
      <div class="field"><label>Date reimbursed</label><input type="date" value="${r.dreim||''}" onchange="upd('${r.id}','dreim',this.value)"></div>
    </div>

    <div class="sep"></div>
    <div class="modal-sub">Status & scheduling</div>
    <div class="fg g2" style="margin-bottom:10px">
      <div class="field"><label>Status</label>
        <select onchange="changeStatus('${r.id}',this.value,'${CURRENT_PAGE}')">
          ${STATUS_LIST.map(s=>{
            const isReimb = REIMB_STATUSES.includes(s.v);
            const blocked = isReimb && !r.checking_date;
            return `<option value="${s.v}"${r.status===s.v?' selected':''}${blocked?' disabled title="Item not checked in yet"':''}>
              ${blocked?'🔒 ':''}${s.l}${blocked?' (check in first)':''}
            </option>`;
          }).join('')}
        </select>
        ${!r.checking_date?`<div style="font-size:10px;color:var(--amber);margin-top:4px">⚠ Reimbursement statuses locked until item is checked in</div>`:''}
      </div>
      <div class="field"><label>Next MSC reupdate</label>
        <input type="date" value="${r.reupdate||''}" onchange="upd('${r.id}','reupdate',this.value)"
          style="${r.reupdate&&r.reupdate<today?'border-color:var(--red);color:var(--red)':r.reupdate===today?'border-color:var(--amber);color:var(--amber)':''}">
        ${r.reupdate&&r.reupdate<today?`<div style="font-size:10px;color:var(--red);margin-top:3px;font-weight:600">⚠ Overdue by ${Math.ceil((new Date()-new Date(r.reupdate))/86400000)} days</div>`:''}
        ${r.reupdate===today?`<div style="font-size:10px;color:var(--amber);margin-top:3px;font-weight:600">📅 Due today</div>`:''}
      </div>
    </div>
    <div class="field" style="margin-bottom:10px">
      <label>Checking Date <span style="font-weight:400;color:var(--text3)">(date Jack physically checked this in)</span></label>
      <input type="date" value="${r.checking_date||''}" ${ACTIVE_STATUSES.includes(r.status)?'disabled title="Set by the Check in button on Active — typing a date here used to unlock the reimbursement statuses without a real check-in"':''} onchange="upd('${r.id}','checking_date',this.value)"
        style="${!r.checking_date?'border-color:var(--amber)':''}">
      ${!r.checking_date?`<div style="font-size:10px;color:var(--amber);margin-top:3px">Not checked in yet — use <b>Check in</b> on the Active page. The clock starts from that date.</div>`:`<div style="font-size:10px;color:var(--green);margin-top:3px">✓ Checked in ${fmtDate(r.checking_date)} · 55-day deadline: ${fmtDate(new Date(new Date(r.checking_date).getTime()+55*864e5).toISOString().split('T')[0])}</div>`}
    </div>

    <div class="modal-sub" style="margin-top:0">Audit Log</div>
    <div style="background:var(--bg3);border:1px solid var(--border);border-radius:6px;padding:10px;max-height:120px;overflow-y:auto;font-size:11px;font-family:var(--mono);color:var(--text3);line-height:1.6">
      ${r.status_log && r.status_log.length ? r.status_log.slice().reverse().map(log => {
        const parts = log.split(' | ');
        const ts = parts[0] ? new Date(parts[0]).toLocaleString('en-GB', {year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}) : '';
        const change = parts[1] || log;
        return `<div>${ts?ts+' — ':''}${esc(change)}</div>`;
      }).join('') : '<div style="color:var(--text3)">No status changes yet</div>'}
    </div>

    <div class="sep"></div>
    <div class="field"><label>General notes</label><textarea onchange="upd('${r.id}','mscnotes',this.value)" style="min-height:60px">${r.mscnotes||''}</textarea></div>
    <div class="modal-foot">
      <button class="btn btn-primary" onclick="closeModal('detail-overlay');renderPage(CURRENT_PAGE)">Save & close</button>
      <button class="btn btn-blue" onclick="closeModal('detail-overlay');openCaseGenModal('${r.id}')">Generate case message</button>
      <button class="btn btn-sm" style="margin-left:auto" onclick="openOffQueue('${r.id}')"
        title="Duplicate, or already paid? Take it off the queue and keep the record.">Take off the queue</button>
      <button class="btn btn-red btn-sm" onclick="delR('${r.id}')">Delete</button>
    </div>`;
  document.getElementById('detail-overlay').classList.remove('h');
  renderDetailMsc(r.id);
  renderDetailCases(r.id);
}

