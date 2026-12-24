// ADD MODAL --
function onAddReasonChange(){
  const sel=document.getElementById('a-reason'), other=document.getElementById('a-reason-other');
  if(!sel||!other) return;
  other.style.display = sel.value==='__other' ? 'block' : 'none';
  if(sel.value==='__other') other.focus();
}

// The SKU already carries the cost of one unit inc VAT, so nobody should be
// typing it in again. It is filled in as the SKU is entered and stays editable —
// a typed figure is treated as an override and is never overwritten afterwards.
function onAddSkuInput(){
  const skuEl = document.getElementById('a-sku');
  const cogEl = document.getElementById('a-cog');
  const hint  = document.getElementById('a-cog-hint');
  if(!skuEl || !cogEl || !hint) return;
  const derived = cogFromSku(skuEl.value.trim());
  if(cogEl.dataset.manual === '1'){
    // They typed their own figure, so it stands — but the SKU has changed, so the
    // figure being overridden has too. Saying the old one would be a lie.
    hint.className = 'am-hint am-hint-warn';
    hint.innerHTML = derived != null
      ? `Overriding the SKU, which says ${fmtMoney(derived)}`
      : 'Typed in by hand';
    return;
  }
  if(derived != null){
    cogEl.value = derived;
    cogEl.dataset.auto = '1';
    hint.className = 'am-hint am-hint-ok';
    hint.innerHTML = `&check; ${fmtMoney(derived)} read from the SKU &mdash; type over it to override`;
  } else {
    if(cogEl.dataset.auto === '1'){ cogEl.value = ''; delete cogEl.dataset.auto; }
    hint.className = 'am-hint';
    hint.innerHTML = skuEl.value.trim()
      ? 'This SKU does not carry a cost &mdash; type it in'
      : 'Filled from the SKU automatically &mdash; type over it to override';
  }
}
function onAddCogTyped(){
  const cogEl = document.getElementById('a-cog');
  const hint  = document.getElementById('a-cog-hint');
  if(!cogEl || !hint) return;
  const derived = cogFromSku((document.getElementById('a-sku')||{}).value || '');
  const typed   = parseFloat(cogEl.value);
  if(derived != null && Math.abs(typed - derived) < 0.005){   // typed back to the SKU figure
    delete cogEl.dataset.manual; cogEl.dataset.auto = '1';
    hint.className = 'am-hint am-hint-ok';
    hint.innerHTML = `&check; ${fmtMoney(derived)} read from the SKU &mdash; type over it to override`;
    return;
  }
  cogEl.dataset.manual = '1'; delete cogEl.dataset.auto;
  hint.className = 'am-hint am-hint-warn';
  hint.innerHTML = derived != null
    ? `Overriding the SKU, which says ${fmtMoney(derived)}`
    : 'Typed in by hand';
}

// Amazon's denial date drives the 30-day wait, so it is only asked for when it
// is actually needed rather than sitting on the form as one more thing to skip.
function onAddMscStatusChange(){
  const sel = document.getElementById('a-msc_check_status');
  const fld = document.getElementById('a-denied-field');
  const hint = document.getElementById('a-msc-status-hint');
  if(!sel || !fld) return;
  const denied = sel.value === 'denied';
  fld.style.display = denied ? '' : 'none';
  if(denied && !document.getElementById('a-msc_denied_on').value){
    document.getElementById('a-msc_denied_on').value = document.getElementById('a-msc_submitted').value || '';
  }
  if(hint){
    hint.className = 'am-hint' + (denied ? ' am-hint-warn' : '');
    hint.innerHTML = {
      review:   'Amazon answers in about a minute \u2014 don\u2019t sit and wait, log it and check back later. It stays in Active until the box arrives.',
      approved: '<b style="color:var(--c-green)">Approved \u2014 the money is agreed.</b> It stays in Active until the box turns up. The moment Jack checks it in, it lands on the Reimbursements page ready for Sarah to open the Seller Support case \u2014 no second MSC needed.',
      denied:   'A denial starts a 30-day wait before it can be resubmitted. It stays in Active until the box arrives.',
      needsdoc: 'Amazon wants proof of value \u2014 the supplier invoice goes on the claim later. It stays in Active until the box arrives.'
    }[sel.value] || 'Copy the Update Status straight off the MSC tool';
  }
}

function openAdd() {
  document.getElementById('a-dsub').value = new Date().toISOString().split('T')[0];
  const cogEl = document.getElementById('a-cog');
  if(cogEl){ delete cogEl.dataset.manual; delete cogEl.dataset.auto; }
  const hint = document.getElementById('a-cog-hint');
  if(hint){ hint.className = 'am-hint'; hint.innerHTML = 'Filled from the SKU automatically &mdash; type over it to override'; }
  document.getElementById('add-overlay').classList.remove('h');
}
function saveAdd() {
  const name = document.getElementById('a-name').value.trim();
  const asin = document.getElementById('a-asin').value.trim();
  const qord = +document.getElementById('a-qord').value;
  let reason = document.getElementById('a-reason').value.trim();
  if (reason === '__other') reason = document.getElementById('a-reason-other').value.trim();
  const mscStatus = document.getElementById('a-msc_check_status').value;
  const alreadyReimb = document.getElementById('a-already-reimb').value === 'yes';
  const mscSubmitted = document.getElementById('a-msc_submitted').value;

  if (!name || !asin) { alert('Product name and ASIN are required'); return; }
  if (!qord || qord < 1) { alert('Unit Quantity is required (minimum 1)'); return; }
  if (!reason) { alert('Reason for removal is required'); return; }
  // The MSC goes in at this point, not after check-in — the 60-day window and any
  // rejection wait both run from here, so a submission put off is time thrown away.
  if (!mscStatus) { alert('Answer "What does Amazon say?" — copy the Update Status off the MSC tool'); return; }
  if (!mscSubmitted) {
    alert('MSC submitted on is required \u2014 open the MSC tool, submit the cost, then put the date here.');
    document.getElementById('a-msc_submitted').focus(); return;
  }
  // A denial carries Amazon's own date, because the 30-day wait counts from the day
  // they denied it \u2014 not from the day the removal happened to get logged.
  const mscDeniedOn = document.getElementById('a-msc_denied_on').value;
  if (mscStatus === 'denied' && !mscDeniedOn) {
    alert('Denied on is required \u2014 the 30-day wait counts from the date Amazon denied it.');
    document.getElementById('a-msc_denied_on').focus(); return;
  }
  // A submission with no figure leaves an attempt reading "No amount" and the claim
  // showing no value on any page.
  if (mscSubmitted && !(parseFloat(document.getElementById('a-cog').value) > 0)) {
    alert('COG is required when you log an MSC submission \u2014 it is the amount being claimed.');
    document.getElementById('a-cog').focus(); return;
  }
  
  const newRemoval = {
    id: crypto.randomUUID(), name, asin,
    fnsku: document.getElementById('a-fnsku').value.trim(),
    sku:   document.getElementById('a-sku').value.trim(),
    oid:   document.getElementById('a-oid').value.trim(),
    dsub:  document.getElementById('a-dsub').value,
    qord:  qord,
    src:   document.getElementById('a-src').value,
    reason: reason,
    msc_check_status: mscStatus,
    dmsc_checked: '',   // reserved for the MSC rejection date — see setMscRejectionDate
    already_reimbursed: alreadyReimb,
    status:'transit',
    msku:'',ean:'',shipid:'',tracking:'',amid:'',qdis:0,qcan:0,qpen:1,
    cog: parseFloat(document.getElementById('a-cog').value)||0,lpn:'',disp:'Unsellable',cond:'Damaged',
    darr:'',ddeliv:'',dreim:'',checking_date:'',cases:[],reimbid:'',ramt:0,mscnotes:'',damage:'',reupdate:'',discord_photos_link:'',invoice_link:'',invoice_notes:'',
    // Attempt 1 is logged here rather than after check-in. The 60-day window and,
    // if Amazon rejects it, the 30-day wait both run from the submission date — so
    // waiting for the box to arrive before submitting throws that time away.
    // The outcome is whatever Amazon actually says, not a hardcoded 'review'.
    // Hardcoding it is what let a record claim no submission was possible while
    // showing attempt 1 sitting in review directly underneath.
    msc_attempts: mscSubmitted
      ? [{ num:1, date:mscSubmitted, cog:parseFloat(document.getElementById('a-cog').value)||0,
           outcome: mscStatus,
           ...(mscStatus === 'denied' ? { denial_date: mscDeniedOn } : {}),
           note:'Submitted at the point the removal was logged' }]
      : [],
    status_log: [
      new Date().toISOString().split('T')[0] + ' ' + new Date().toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'}) + ' — Added to system'
    ]
  };
  
  DB.unshift(newRemoval);
  ['a-name','a-asin','a-fnsku','a-sku','a-oid','a-reason','a-reason-other','a-cog','a-msc_submitted'].forEach(id=>{const e=document.getElementById(id); if(e) e.value='';});
  document.getElementById('a-msc_check_status').value='review';
  document.getElementById('a-msc_denied_on').value='';
  document.getElementById('a-denied-field').style.display='none';
  document.getElementById('a-already-reimb').value='no';
  document.getElementById('a-reason-other').style.display='none';
  document.getElementById('a-qord').value='1';
  document.getElementById('a-cog').closest('.field').classList.remove('am-req');
  closeModal('add-overlay');
  renderPage(CURRENT_PAGE);
  
  // Save to Supabase async (don't block UI)
  if (SUPABASE_READY && window.sbClient) {
    saveToSupabase(newRemoval);
  }
}

// The eligibility check is a different thing to a submission: it is the one-off
// "will Amazon entertain an MSC on this at all" look-up done before the removal is
// logged. It was required on the intake form, saved, and then displayed nowhere —
// so an item Amazon had already declared ineligible looked like any other claim.
function mscEligibilityLine(r) {
  const v = r.msc_check_status || '';
  // These mirror Amazon's own Update Status values so nothing has to be translated
  // in her head. "Not eligible" is gone \u2014 every SKU in the MSC tool carries a
  // status, and that invented option is what let a claim say no submission was
  // possible while an attempt sat in review underneath it.
  const M = {
    review:    {c:'var(--c-blue)',  t:'<b>Under review</b> \u2014 Amazon usually answers within a minute or two. Check back rather than waiting on it.'},
    approved:  {c:'var(--c-green)', t:'<b>Approved</b> \u2014 Amazon accepted the cost. Open a Seller Support case to claim it.'},
    denied:    {c:'var(--red)',     t:'<b>Denied</b> \u2014 Amazon rejected the figure. A 30-day wait runs before it can go in again.'},
    needsdoc:  {c:'var(--c-amber)', t:'<b>Documentation required</b> \u2014 Amazon wants proof of value. Attach the supplier invoice and resubmit.'},
    eligible:  {c:'var(--c-green)', t:'<b>Submitted</b> \u2014 logged under the old wording, before the statuses matched Amazon\u2019s.'},
  };
  const m = M[v] || {c:'var(--c-amber)', t:'<b>Not recorded.</b> Open the MSC tool and copy the Update Status across \u2014 then nobody has to look it up again.'};
  return `<div class="msc-elig" style="--ec:${m.c}">
    <div class="msc-elig-row">
      <span class="msc-elig-lbl">What Amazon says</span>
      <select class="msc-elig-in" onchange="upd('${r.id}','msc_check_status',this.value);flashSaved(this);openDetail('${r.id}')" title="The Update Status shown against this SKU in the MSC tool">
        <option value=""${!v?' selected':''}>Not recorded</option>
        <option value="review"${v==='review'?' selected':''}>Under review</option>
        <option value="approved"${v==='approved'?' selected':''}>Approved</option>
        <option value="denied"${v==='denied'?' selected':''}>Denied</option>
        <option value="needsdoc"${v==='needsdoc'?' selected':''}>Documentation required</option>
        ${v==='eligible'?'<option value="eligible" selected>Submitted (old wording)</option>':''}
      </select>
      <a class="msc-elig-go" href="https://sellercentral.amazon.co.uk/inventory-reimbursement/cost-management" target="_blank" rel="noopener">Open MSC tool \u2197</a>
    </div>
    <div class="msc-elig-txt">${m.t}</div>
  </div>`;
}

function renderDetailCases(id) {
  const r = DB.find(x=>x.id===id); if(!r) return;
  const el = document.getElementById(`dm-cases-${id}`); if(!el) return;
  const cases = r.cases||[];
  if(!cases.length){ el.innerHTML=`<div style="font-size:12px;color:var(--text3);padding:8px 0">No attempts logged yet.</div>`; return; }

  const TYPE_LABELS = {
    'msc':'MSC Submit','msc-resubmit':'MSC Re-submit','case':'Amazon Case',
    'escalation':'Escalation','update':'Update','doc':'Doc Sent',''  :'Attempt'
  };
  const OUTCOME_STYLE = {
    'approved':  {col:'var(--green)',  label:'✓ Approved'},
    'denied':    {col:'var(--red)',    label:'✗ Denied'},
    'needsdoc':  {col:'var(--purple)', label:'📄 Needs doc'},
    'resubmit':  {col:'var(--amber)',  label:'↩ Resubmit'},
    'escalated': {col:'var(--pink)',   label:'⬆ Escalated'},
    'mdsent':    {col:'var(--c-purple-alt)',       label:'✉ Awaiting MD'},
    'pending':   {col:'var(--text2)',  label:'⏳ Pending'},
    'review':    {col:'var(--cyan)',   label:'⏳ Review'},
  };

  el.innerHTML = `<div style="position:relative;padding-left:20px">
    <div style="position:absolute;left:7px;top:0;bottom:0;width:2px;background:var(--border2);border-radius:2px"></div>
    ${cases.map((c,i)=>{
      const os = OUTCOME_STYLE[c.outcome||'review'] || {col:'var(--text3)',label:c.outcome||'--'};
      const typeLabel = TYPE_LABELS[c.type||''] || (c.type||'Attempt');
      return `<div style="position:relative;margin-bottom:12px;padding:8px 10px;background:var(--bg3);border:1px solid var(--border);border-radius:6px">
        <div style="position:absolute;left:-17px;top:12px;width:10px;height:10px;border-radius:50%;background:${os.col};border:2px solid var(--bg)"></div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap">
          <span style="font-size:10px;font-weight:700;color:var(--text2);background:var(--bg4);padding:2px 6px;border-radius:4px">${typeLabel}</span>
          <span style="font-size:11px;font-weight:700;color:${os.col}">${os.label}</span>
          <span style="font-size:10px;color:var(--text3);margin-left:auto">${c.date||'--'}</span>
          <button onclick="removeCase('${id}',${i})" class="iconbtn" style="font-size:14px" title="Remove">×</button>
        </div>
        ${c.id?`<div style="font-size:10px;color:var(--text3);margin-bottom:3px">Case: <a href="https://sellercentral.amazon.co.uk/cu/case-dashboard/view-case?ref=sc_cd_lobby_vc_v3&ie=UTF&caseID=${c.id}" target="_blank" style="color:var(--blue)">${c.id} ↗</a></div>`:''}
        ${c.cog?`<div style="font-size:10px;color:var(--amber);margin-bottom:3px">COG submitted: ${fmtMoney(c.cog)}</div>`:''}
        ${c.note?`<div style="font-size:11px;color:var(--text2)">${c.note}</div>`:''}
      </div>`;
    }).join('')}
  </div>`;
}

function removeCase(rid, idx) {
  const r = DB.find(x=>x.id===rid); if(!r||!r.cases) return;
  r.cases.splice(idx,1);
  
  // Save to Supabase
  if (SUPABASE_READY && window.sbClient) {
    updateInSupabase(rid, { cases: r.cases });
  }
  
  renderDetailCases(rid);
  renderPage(CURRENT_PAGE);
}

function openDiscordWithLink(webLink) {
  if (!webLink) return;
  // Convert https://discord.com/channels/... to discord://discord.com/channels/...
  const discordLink = webLink.replace('https://', 'discord://');
  window.location.href = discordLink;
}

