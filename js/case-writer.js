let CG_EDITED = false;      // true once the message has been edited by hand
let CG_GENERATED = '';      // the app's own version, kept so it can be restored
function cgEditedChip() {
  const el = document.getElementById('cg-edited'); if (!el) return;
  el.innerHTML = CG_EDITED
    ? `<span>You have edited this message, so the app has stopped rewriting it. Ticking a box will not change it now.</span>
       <button onclick="cgResetMessage()">Back to the app\u2019s wording</button>`
    : '';
}
function cgResetMessage() {
  CG_EDITED = false;
  genCaseMsg();
  const b = document.getElementById('cg-msg'); if (b) b.value = CG_GENERATED;
  cgEditedChip();
  flashSaved('Message rebuilt');
}

let CG_X = null;            // last extraction, read by genCaseMsg
let CG_DECISIONS = [];      // ledger rows {dot,text,src,undo:{type,...}}
function cgExtract(note, rec) {
  const qty = rec ? qtyOf(rec) : 1;
  const out = { quote:[], issues:[], decisions:[], lpnPresent:null, slipPresent:null,
                ordered:null, arrived:null, claimQty:null };
  const dec = (dot,text,src,undo) => out.decisions.push({dot,text,src,undo:undo||null});
  const lines = String(note||'').split('\n').map(x=>x.trim()).filter(Boolean);
  const negLpn  = /\bno\s+lpn/i, negSlip = /\b(?:but\s+)?no\s+(?:tracking\s+)?slip/i;
  const metaOnly = /^(?:lpn'?s?|tracking|slips?|labels?|photos?|attached|arrived|included|present|and|but|no|with|\+|&|,|\s)+$/i;

  for (const l of lines) {
    // Jack's convention: a line wrapped in ( brackets ) is a note for SARAH.
    // It stays on the claim and shows in the ledger — it never goes to Amazon.
    if (/^\(.*\)$/.test(l)) {
      dec('amber', 'Note for Sarah — kept out of the Amazon message', l, {type:'restore', line:l});
      continue;
    }
    // "LPN WE 43628 5297" — the digits are ON the label he photographed, so the
    // last 4 go straight into the LPN field instead of being retyped from the photo.
    let lm;
    // Must be the WHOLE line — "LPN WE 4362 5297", not "Missing the LPN cover 2",
    // which is a fault description and belongs in the message.
    if ((lm = l.match(/^lpn'?s?\b[\s:\-]*[a-z]{0,3}[\s:\-]*(\d[\d\s-]{2,})\s*$/i))) {
      const digits = lm[1].replace(/\D/g,'');
      if (digits.length >= 4) { out.lpnDigits = digits.slice(-4); out.lpnPresent = true;
        dec('green', `LPN ends ${out.lpnDigits} \u2014 filled from the message, kept out of the wording`, l,
            {type:'restore', line:l}); continue; }
    }
    // the evidence code itself — never part of the wording
    const cp = codePattern();
    if (cp.test(l) && l.replace(codePattern('ig'),'').trim()==='') {
      dec('grey', `Evidence code ${l} — kept out of the wording`, l); continue;
    }
    // pure evidence-meta line: sets LPN / tracking-slip state, leaves the quote
    if (metaOnly.test(l) && /lpn|slip/i.test(l)) {
      if (/\blpn/i.test(l))  out.lpnPresent  = !negLpn.test(l);
      if (/slip/i.test(l))   out.slipPresent = !negSlip.test(l);
      continue;   // ledger rows for these are written by the caller, which knows the field states
    }
    // bare counts — numbers with no product words attached
    let m;
    if ((m = l.match(/^(\d+)\s+on\s+(?:the\s+)?slip$/i)))            { out.ordered = +m[1]; dec('green', `${m[1]} on the tracking slip — quantity set`, l); continue; }
    if ((m = l.match(/^(\d+)\s+arrived(?:\s+back)?$/i)))             { out.arrived = +m[1]; dec('green', `${m[1]} arrived — count set`, l); continue; }
    if ((m = l.match(/^only\s+(\d+)\s+(?:unit[s]?\s+)?(?:arrived|returned|came)(?:\s+back)?$/i))) { out.arrived = +m[1]; dec('green', `only ${m[1]} arrived — count set`, l); continue; }
    if ((m = l.match(/out of (?:the )?(\d+)[^\d]{0,20}?(?:only )?(\d+) arrived/i))) { out.ordered=+m[1]; out.arrived=+m[2]; dec('green', `${m[2]} of ${m[1]} arrived — counts set`, l); continue; }
    if ((m = l.match(/^(\d+)\s+arrived\s+(?:open|damaged|broken|crushed|smashed)$/i))) { out.damagedCount = +m[1];
      dec('green', `${m[1]} arrived damaged — the claim covers those ${m[1]}`, l); out.quote.push(l); continue; }
    if ((m = l.match(/^claiming for\s+(\d+)$/i)))                    { out.claimQty = +m[1]; dec('green', `claiming for ${m[1]} — request written for ${m[1]} unit${+m[1]!==1?'s':''}`, l); continue; }
    if (/^(?:so\s+)?(?:full\s+)?reimburse?ment\s+(?:needed|please|required)\.?$/i.test(l)) { dec('grey', 'Full reimbursement — the Request section already asks for it', l); continue; }
    // chatter never goes to Amazon
    if (/accidentall|pressed\s+sent|sent as new|wrong (?:button|option)|this is a test|just a test|checking the bot|^testing\b|^test$/i.test(l)) {
      dec('amber', 'Kept out of the message — reads as chat, not evidence', l, {type:'restore', line:l}); continue;
    }
    out.quote.push(l);        // substance — Jack's words, untouched
  }

  const t = out.quote.join('\n');
  // arrived for the whole message, from substance the line pass could not carry
  if (out.arrived === null) {
    // Explicit emptiness — the box itself came back with nothing usable in it.
    if (/empty (?:box|packet|bag)|nothing (?:inside|arrived|in the box)|arrived empty|no item arrived|completely empty|\bno \w+ (?:in it|inside|in the box)\b/i.test(t)) out.arrived = 0;
    // A one-unit removal where the item is missing AND nothing is described as
    // having arrived. If parts DID come back ("instructions came with it and the
    // body but no shaver") this stays null and the message says "incomplete"
    // instead of "the product was not inside" — the old builder called every one
    // of these an empty box, which overclaims to Amazon.
    else if (qty === 1
      && /\bmissing\b(?!\s+(?:lid|top|straw|cable|wire|charger|remote|accessor|instruction|filter|battery|bulb|part))/i.test(t)
      && !(/\b(?:arrived|came|got the|received)\b/i.test(t) && !/never arrived|didn'?t arrive/i.test(t))) out.arrived = 0;
  }
  const add = (id, why, src) => { if (!out.issues.some(x=>x.id===id)) out.issues.push({id, why, src}); };
  if (/\bmissing\b|empty box|arrived empty|nothing inside|no item\b|not returned|wasn'?t in/i.test(t)) add('ci-missing','item or contents missing', (t.match(/^.*(?:missing|empty|no item).*$/im)||[''])[0]);
  if (/\bdamag|broken|smashed|cracked|seal was broken|taped (?:up|together)|unsellable|arrived open/i.test(t)) add('ci-damaged','damage described', (t.match(/^.*(?:damag|broken|seal|open).*$/im)||[''])[0]);
  if (/wrong item|switcharoo|different item|completely wrong/i.test(t)) add('ci-wrong','wrong item described','');
  if (/never arrived|didn'?t arrive|nothing was delivered/i.test(t)) add('ci-notarrived','never arrived','');
  if (out.lpnPresent === false)  add('ci-nolpn','no LPN with the return','');
  if (out.slipPresent === false) add('ci-notrack','no tracking slip','');
  if (out.arrived !== null && out.arrived > 0 && (out.ordered||qty) > out.arrived) add('ci-partialarr', `${out.arrived} of ${out.ordered||qty} arrived`,'');
  if (/only (?:the )?(?:top|lid|straw|accessor|charger|remote|head|screws|instructions|cups?|lids?|spatula)/i.test(t)) add('ci-partialarr','only parts arrived','');
  return out;
}
// The app fills everything it can; this panel names what it CANNOT — the only
// jobs left that are genuinely Sarah's. Each row focuses the field it names.
function cgSarahPanel() {
  const box = document.getElementById('cg-sarah'); if (!box) return;
  const rid = (document.getElementById('cg-removal')||{}).value;
  if (!rid) { box.innerHTML=''; return; }
  const need = [];
  const oid = (document.getElementById('cg-oid')||{value:''}).value.trim();
  const shipid = (document.getElementById('cg-shipid')||{value:''}).value.trim();
  if (!oid && !shipid) need.push({t:'Removal Order ID — Amazon cannot find the claim without it', f:'cg-oid'});
  const lp = document.getElementById('cg-lpn4');
  if (CG_X && CG_X.lpnPresent === true && lp && !lp.disabled && !lp.value.trim())
    need.push({t:'LPN last 4 — Jack says it is with the return, read it off the photo', f:'cg-lpn4'});
  const qty = parseInt((document.getElementById('cg-qty')||{}).value)||1;
  const arr = (document.getElementById('cg-arrived')||{value:''}).value;
  if (qty > 1 && arr === '') need.push({t:'How many arrived — the maths sentence writes itself from this', f:'cg-arrived'});
  const anyIssue = ['ci-damaged','ci-missing','ci-wrong','ci-notarrived','ci-nolpn','ci-notrack','ci-partialarr']
    .some(id => (document.getElementById(id)||{}).checked);
  if (!anyIssue) need.push({t:'Pick the issue — nothing could be read from the message', f:'cg-issues-list'});
  const rec = DB.find(x => x.id == rid);
  const ev  = rec ? liveEvidenceLinks(rec) : [];
  const photoStep = ev.length
    ? ` Then attach Jack\u2019s photos to the Amazon case \u2014 <a class="cgs-link" href="#" onclick="event.preventDefault();openDiscordWithLink('${esc(ev[0].url)}')">open the Discord post \u2197</a> and save them from there.`
    : '';
  box.innerHTML = need.length
    ? `<div class="cgs need"><div class="cgs-hd">For Sarah — ${need.length} thing${need.length!==1?'s':''} the app cannot fill</div>
        ${need.map((x,i)=>`<button class="cgs-row" onclick="const e=document.getElementById('${x.f}');if(e){e.scrollIntoView({block:'center'});if(e.focus)e.focus();}"><span class="cgs-n">${i+1}</span><span class="cgs-t">${esc(x.t)}</span><span class="cgs-arrow">\u2192</span></button>`).join('')}</div>`
    : `<div class="cgs ok"><div class="cgs-hd">Nothing left to add</div>
        <div class="cgs-ok">Read the message once, press Copy, then paste the Amazon case ID when it comes back.${photoStep}</div></div>`;
}
function renderCgDecisions() {
  const box = document.getElementById('cg-decisions'); if (!box) return;
  if (!CG_DECISIONS.length) { box.innerHTML=''; return; }
  box.innerHTML = `<div class="cgd">
    <div class="cgd-hd">Decided from the Discord message — every line below can be undone.</div>
    ${CG_DECISIONS.map((d,i)=>`<div class="cgd-row">
      <span class="cgd-dot ${d.dot}"></span>
      <span class="cgd-t">${esc(d.text)}${d.src?`<span class="cgd-src">from: “${esc(String(d.src).slice(0,60))}”</span>`:''}</span>
      ${d.undo?`<button class="cgd-undo" onclick="cgUndoDecision(${i})">Undo</button>`:''}
    </div>`).join('')}
  </div>`;
}
function cgUndoDecision(i) {
  const d = CG_DECISIONS[i]; if (!d || !d.undo) return;
  const u = d.undo;
  if (u.type==='tick')    { const cb=document.getElementById(u.id); if(cb) cb.checked=false; }
  if (u.type==='restore') { const q=document.getElementById('cg-quote'); if(q) q.value=(q.value.trim()?q.value.trim()+'\n':'')+u.line; }
  if (u.type==='arrived') { const a=document.getElementById('cg-arrived'); if(a) a.value=''; }
  CG_DECISIONS.splice(i,1); renderCgDecisions(); cgLive();
}
// 21 removals were cased more than once — one of them seven times — with nothing
// on screen to say so.
// A logged case belongs to a CLAIM, not to a box. One removal order routinely
// carries several different products; matching on the order alone told Sarah a
// product was already cased when its case had never been written.
function caseLogFor(r) {
  if (!r) return [];
  const nm = String(r.name || '').trim().toLowerCase();
  return (CASE_LOG || []).filter(c => {
    if (!c) return false;
    if (c.removalId) return String(c.removalId) === String(r.id);
    if (!c.removalOid || !r.oid) return false;
    if (String(c.removalOid) !== String(r.oid)) return false;
    // Legacy entries carry no claim id — fall back to the product name, which
    // is what separates two items that came back in the same box.
    return String(c.removalName || '').trim().toLowerCase() === nm;
  });
}

function cgPriorCases(r) {
  const box = document.getElementById('cg-prior');
  if (!box || !r) return;
  const prior = caseLogFor(r);
  const raised = (r.cases || []).filter(c => c && c.id);
  if (!prior.length && !raised.length) { box.innerHTML = ''; return; }

  // Cases Amazon ACTUALLY has. This is the only thing that makes another one a
  // duplicate — the raw count of times wording was generated never did.
  const raisedRows = raised.slice().reverse().map(c => `
    <div class="cgp-row live">
      <span class="cgp-dot"></span>
      <span class="cgp-main"><b>Case ${esc(c.id)}</b><em>raised with Amazon${c.date?' \u00b7 '+fmtDate(c.date):''}</em></span>
      <a class="cgp-go" href="${SC_CASE(c.id)}" target="_blank" rel="noopener">Open \u2197</a>
    </div>`).join('');

  // Then the drafts. The old panel said "5 cases" and listed 4, hiding one.
  const SHOW = 5;
  const shown = prior.slice(-SHOW).reverse();
  const hidden = prior.length - shown.length;
  const draftRows = shown.map(c => {
    const when = c.ts ? new Date(c.ts).toLocaleDateString('en-GB') : '';
    const iss = (c.issues||[]).map(i => (i && i.label) ? i.label : '').filter(Boolean).join(' \u00b7 ');
    return `<div class="cgp-row">
      <span class="cgp-dot draft"></span>
      <span class="cgp-main"><b>${esc(when)}</b><em>${esc(iss || 'wording generated')}</em></span>
    </div>`;
  }).join('');

  const dup = raised.length > 0;
  box.innerHTML = `<div class="cgp ${dup?'warn':'info'}">
    <div class="cgp-hd">
      <span>${dup
        ? `Already raised with Amazon \u2014 ${raised.length} case${raised.length!==1?'s':''} on this claim`
        : `Wording generated ${prior.length} time${prior.length!==1?'s':''} \u2014 no case raised yet`}</span>
      <button class="cgp-log" onclick="navTo('caselog')">Case Log \u2192</button>
    </div>
    ${raisedRows}
    ${draftRows}
    ${hidden > 0 ? `<div class="cgp-more">and ${hidden} earlier draft${hidden!==1?'s':''} \u2014 see the Case Log</div>` : ''}
    <div class="cgp-note">${dup
      ? 'Amazon already has this one. A second case on the same claim weakens both \u2014 chase the existing case unless it was refused.'
      : 'The wording has been written before but never sent. Copying it again is fine.'}</div>
  </div>`;
}

// The process is MSC first, then a case. Worth a quiet word if that is skipped.
function cgMscWarning(r) {
  const box = document.getElementById('cg-mscwarn');
  if (!box || !r) return;
  const att = r.msc_attempts || [];
  const approved = att.some(a => a.outcome === 'approved' || a.outcome === 'approved-reduced');
  if (approved || !att.length) { box.innerHTML = ''; return; }
  const last = att[att.length-1];
  box.innerHTML = `<div class="cg-warn">No approved MSC on this claim yet — latest attempt is
    <b>${last.outcome === 'denied' ? 'denied' : last.outcome === 'review' ? 'under review' : last.outcome}</b>.
    Amazon usually wants the cost agreed before the case.</div>`;
}

function onCgRemovalChange() {
  const rid = document.getElementById('cg-removal').value;
  // Changing claim abandons any half-finished case-ID bar. It belonged to the
  // PREVIOUS claim, and leaving it on screen meant the next ID typed into it
  // was saved against the wrong removal.
  if (typeof CG_AWAIT !== 'undefined' && CG_AWAIT && String(CG_AWAIT.id) !== String(rid)) {
    CG_AWAIT = null;
    try { renderCgAwait(); } catch(e) {}
  }
  if(!rid) return;
  const r = DB.find(x=>x.id==rid); if(!r) return;
  track('cg_open', { rid });
  document.getElementById('cg-name').value     = r.name||'';
  document.getElementById('cg-asin').value     = r.asin||'';
  document.getElementById('cg-fnsku').value    = r.fnsku||'';
  document.getElementById('cg-oid').value      = r.oid||'';
  document.getElementById('cg-shipid').value   = r.shipid||'';
  document.getElementById('cg-tracking').value = r.tracking||'';
  // cogVal, not the raw field — the SKU carries the cost on most records.
  document.getElementById('cg-cog').value      = cogVal(r)||'';
  document.getElementById('cg-lpn4').value     = r.lpn||'';
  document.getElementById('cg-qty').value      = qtyOf(r);
  document.getElementById('cg-out').style.display = 'none';
  const arrivedEl = document.getElementById('cg-arrived');
  if (arrivedEl) arrivedEl.value = '';
  const quoteEl = document.getElementById('cg-quote');
  if (quoteEl) quoteEl.value = '';
  cgPriorCases(r);
  cgMscWarning(r);
  ['ci-damaged','ci-missing','ci-wrong','ci-notarrived','ci-nolpn','ci-notrack','ci-partialarr'].forEach(id=>{
    const cb=document.getElementById(id); if(cb) cb.checked=false;
  });
  CG_DECISIONS = []; CG_X = null;
  CG_EDITED = false; cgEditedChip();   // a new claim gets a fresh message

  // Jack's Discord wording on THIS claim, else the last case on the same ASIN.
  const note = evidenceNote(r);
  let source = note ? 'discord' : '';
  let text = note;
  let asinHint = '';
  if (!text) {
    const sameAsin = (CASE_LOG || []).filter(c => {
      const rec = DB.find(x => String(x.oid||'') === String(c.removalOid||''));
      return rec && rec.asin === r.asin && rec.id !== r.id;
    });
    const last = sameAsin[sameAsin.length - 1];
    // New entries carry the quote; the issue-textarea text only exists on old ones.
    const prev = last && (last.quote || (last.issues||[]).map(i => i && i.txt).filter(Boolean)[0]);
    // NOT used as this claim's wording. It describes a DIFFERENT unit, and
    // quoting it to Amazon as "what we found at check-in" would be a fabrication.
    // It is shown as a hint instead, and the quote box stays empty until Jack's
    // real message arrives.
    if (prev) asinHint = String(prev).split('\n')[0].slice(0, 80);
  }
  if (text) {
    const x = cgExtract(text, r);
    CG_X = x; CG_DECISIONS = x.decisions.slice();

    // Issues: tick what was read; if nothing was read, tick NOTHING — a message
    // the reader cannot understand must never default to "empty box, full
    // reimbursement". Sarah picks by hand instead.
    if (x.issues.length) {
      x.issues.forEach(is => { const cb = document.getElementById(is.id);
        if (cb && !cb.checked) { cb.checked = true;
          CG_DECISIONS.push({dot:'green', text:`Ticked ${({'ci-missing':'Missing item / arrived empty','ci-damaged':'Damaged / unsellable','ci-wrong':'Wrong item returned','ci-notarrived':'Never arrived','ci-nolpn':'No LPN on product','ci-notrack':'No tracking slip','ci-partialarr':'Partial arrival'})[is.id]||is.id} — ${is.why}`,
            src: is.src||'', undo:{type:'tick', id:is.id}}); } });
    } else {
      CG_DECISIONS.push({dot:'amber', text:'Could not read an issue from the message — pick one above', src:'', undo:null});
    }
    // LPN / tracking-slip states, lifted out of the wording
    if (x.lpnDigits) {
      const lp = document.getElementById('cg-lpn4');
      if (lp && !lp.value.trim()) lp.value = x.lpnDigits;
    }
    if (x.lpnPresent === true && !(x.lpnDigits)) {
      const lp = document.getElementById('cg-lpn4');
      if (lp && !lp.value.trim()) { lp.classList.add('cg-needs-you');
        CG_DECISIONS.push({dot:'amber', text:'LPN is with the return — type the last 4 digits from the photo', src:'LPN attached', undo:null}); }
      else CG_DECISIONS.push({dot:'green', text:'LPN is with the return — kept out of the wording', src:'LPN attached', undo:null});
    }
    if (x.lpnPresent === false)  CG_DECISIONS.push({dot:'green', text:'No LPN — box ticked, “LPN: Not present on returned unit” added to the message', src:"No LPN's", undo:{type:'tick', id:'ci-nolpn'}});
    if (x.slipPresent === true)  CG_DECISIONS.push({dot:'green', text:'Tracking slip is with the return — kept out of the wording', src:'Tracking slip attached', undo:null});
    if (x.slipPresent === false) CG_DECISIONS.push({dot:'green', text:'No tracking slip — box ticked, line added to the message', src:'no tracking slip', undo:{type:'tick', id:'ci-notrack'}});
    // counts
    if (x.ordered !== null) { const q = document.getElementById('cg-qty'); if (q) q.value = x.ordered; }
    if (x.arrived !== null) { const a = document.getElementById('cg-arrived');
      if (a && !a.value) { a.value = x.arrived;
        if (!CG_DECISIONS.some(d=>/count set|arrived/i.test(d.text))) CG_DECISIONS.push({dot:'green', text:`${x.arrived} of ${x.ordered||qtyOf(r)} arrived — quantity sentence written`, src:'', undo:{type:'arrived'}}); } }
    // the wording itself
    if (quoteEl) quoteEl.value = x.quote.join('\n');
    setTimeout(cgLive, 50);
  }
  if (asinHint) {
    CG_DECISIONS.push({dot:'amber',
      text:'No Discord wording on this claim yet. The last case on this ASIN said the line below \u2014 read it, but it describes a different unit, so nothing has been filled in from it.',
      src: asinHint, undo:null});
  }
  renderCgDecisions();
  cgSarahPanel();
  cgProvenance();
}

// Green edge = the app filled it from the record; amber = Sarah's to add.
function cgProvenance() {
  [['cg-name'],['cg-asin'],['cg-fnsku'],['cg-oid'],['cg-shipid'],['cg-tracking'],['cg-cog'],['cg-lpn4'],['cg-qty']]
    .forEach(([id]) => { const e = document.getElementById(id); if (!e) return;
      e.classList.toggle('cg-auto', !!e.value.trim() && !e.classList.contains('cg-needs-you')); });
}

function genCaseMsg() {
  const name     = document.getElementById('cg-name').value.trim();
  const asin     = document.getElementById('cg-asin').value.trim();
  const shipid   = document.getElementById('cg-shipid').value.trim();
  if(!name||!asin){return;}   // silent — cgLive calls this constantly
  const fnsku    = document.getElementById('cg-fnsku').value.trim();
  const oid      = document.getElementById('cg-oid').value.trim();
  const tracking = document.getElementById('cg-tracking').value.trim();
  const lpn4     = document.getElementById('cg-lpn4').value.trim();
  const quote    = (document.getElementById('cg-quote')||{value:''}).value.trim();

  const issues = [];
  const addIssue = (id, label) => { const cb = document.getElementById(id);
    if (cb && cb.checked) issues.push({id, label, txt:''}); };
  addIssue('ci-missing',    'Missing item / arrived empty');
  addIssue('ci-damaged',    'Damaged / unsellable');
  addIssue('ci-wrong',      'Wrong item returned (Switcharoo)');
  addIssue('ci-notarrived', 'Dispatched but never arrived');
  addIssue('ci-nolpn',      'No LPN on product');
  addIssue('ci-notrack',    'No tracking slip');
  addIssue('ci-partialarr', 'Partial arrival');
  if(!issues.length){document.getElementById('cg-out').style.display='none';return;}

  const has = id => issues.some(i=>i.id===id);
  const primary = has('ci-missing') ? 'missing' : has('ci-damaged') ? 'damaged'
                : has('ci-wrong') ? 'wrong' : has('ci-notarrived') ? 'notarrived'
                : has('ci-partialarr') ? 'partial' : 'other';

  // The MSC agreement is the strongest card in the email and it was never
  // played: Amazon has already agreed a number, so the case cites it — value,
  // date, and reduced-or-full — instead of asking cold.
  const _rid = (document.getElementById('cg-removal')||{}).value;
  const _rec = DB.find(x => x.id == _rid);
  const _att = (_rec && _rec.msc_attempts) || [];
  const _ok  = [..._att].reverse().find(a => a.outcome === 'approved' || a.outcome === 'approved-reduced');
  const ordered  = parseInt(document.getElementById('cg-qty').value) || 1;
  const arrRaw   = (document.getElementById('cg-arrived')||{}).value;
  const arrived  = arrRaw === '' ? null : parseInt(arrRaw);
  const _rawClaim = CG_X && (CG_X.claimQty || CG_X.damagedCount) || null;
  // Never ask Amazon for more units than the removal covers.
  const claimQty = _rawClaim ? Math.min(_rawClaim, parseInt(document.getElementById('cg-qty').value) || 1) : null;

  // ── Intro. NEVER a placeholder: no removal ID falls back to the shipment ID,
  // and with neither the message still previews but Copy is gated — "[Missing]"
  // went to Amazon in a real message once, which is once too many.
  let msg = 'Hi,\n\n';
  if (oid)         msg += `I am writing regarding Removal Order ID ${oid}, which has been received back with an issue.\n\n`;
  else if (shipid) msg += `I am writing regarding the return from shipment ${shipid}, which has been received back with an issue.\n\n`;
  else             msg += `I am writing regarding a removal that has been received back with an issue.\n\n`;

  // ── Header: a line with nothing after the colon is never printed.
  msg += `Product: ${name}\n`;
  msg += `ASIN: ${asin}\n`;
  if (fnsku)    msg += `FNSKU: ${fnsku}\n`;
  if (oid)      msg += `Removal Order ID: ${oid}\n`;
  if (shipid)   msg += `Shipment ID: ${shipid}\n`;
  if (lpn4)     msg += `LPN (last 4 digits): ${lpn4}\n`;
  else if (has('ci-nolpn'))  msg += `LPN: Not present on returned unit\n`;
  if (tracking) msg += `Tracking number: ${tracking}\n`;
  if (has('ci-notrack'))     msg += `Tracking slip: Not included with the return\n`;

  // ── Jack's words, quoted whole — never spliced into template prose, never
  // spell-fixed, never trimmed. The extractor already lifted out codes, LPN and
  // slip notes, counts and chat, so what is left is the fault in his words.
  if (quote) msg += `\nWhat we found at check-in:\n"${quote}"\n`;

  // ── The typed lead-in is chosen by the FACTS and never claims more than they
  // support. The old builder sent every non-component claim as "returned as an
  // empty box" — including damaged units that had arrived fine.
  msg += `\nIssue\n`;
  if (primary === 'missing') {
    if (arrived === 0) {
      msg += `The return arrived, but the product itself was not inside. This is not the condition in which the item was sent to Amazon, and the unit cannot be relisted or recovered.`;
    } else if (arrived !== null && arrived > 0) {
      msg += `The unit came back incomplete — key components are missing, as described above. This is not the condition in which it was sent to Amazon, and it cannot be relisted.`;
    } else {
      msg += `The unit was not returned complete, as described above. This is not the condition in which it was sent to Amazon, and it cannot be relisted.`;
    }
  } else if (primary === 'damaged') {
    if (ordered > 1 && claimQty) {
      msg += `All ${ordered} units on the removal arrived back. ${claimQty} of them arrived damaged and are unsellable as returned, as described above. This claim covers those ${claimQty} units. This is not the condition in which they were sent to Amazon, and they cannot be relisted.`;
    } else {
      msg += `The unit arrived back damaged and unsellable, as described above. This is not the condition in which it was sent to Amazon, and it cannot be relisted.`;
    }
  } else if (primary === 'partial') {
    msg += `Only part of this removal arrived back, as described above. The units that did not arrive are unaccounted for while under Amazon's control.`;
  } else if (primary === 'wrong') {
    msg += `The returned unit is not the same product as originally fulfilled, as described above. As the returned item cannot be verified as matching the original inventory, it is unsellable and cannot be relisted.`;
  } else if (primary === 'notarrived') {
    msg += `The removal was dispatched to our facility but never arrived, as described above. This represents inventory that is missing and unaccounted for while under Amazon's control.`;
  } else {
    msg += `The unit was not returned in the condition in which it was sent to Amazon, as described above, and cannot be relisted.`;
  }

  // The arithmetic is never Sarah's to do — the sentence goes in by itself.
  // One-unit claims carry the fact in the lead-in, so no extra line there.
  if (ordered > 1 && arrived !== null && arrived >= 0 && arrived < ordered) {
    msg += `\n\nOut of ${ordered} units removed, only ${arrived} arrived back — ${ordered-arrived} ${ordered-arrived===1?'unit is':'units are'} missing.`;
  }

  msg += `\n\nRequest\n\n`;
  if (_ok && _ok.cog) {
    // _ok.cog is the TOTAL submitted (units x per-unit), so it must be divided
    // back out before it can be called a per-unit price — this line goes to Amazon.
    const _okUnits = _ok.units || 1;
    const _okPer   = +( (_ok.cog || 0) / _okUnits ).toFixed(2);
    msg += _okUnits > 1
      ? `A reimbursement value of ${fmtMoney(_okPer)} per unit (${fmtMoney(_ok.cog)} for ${_okUnits} units) has already been agreed${_ok.date ? ` on ${fmtDate(_ok.date)}` : ''} via the Manage Your Product Cost tool${_ok.outcome==='approved-reduced' ? ' (reduced figure accepted)' : ''}.\n`
      : `The reimbursement value of ${fmtMoney(_okPer)} per unit has already been agreed${_ok.date ? ` on ${fmtDate(_ok.date)}` : ''} via the Manage Your Product Cost tool${_ok.outcome==='approved-reduced' ? ' (reduced figure accepted)' : ''}.\n`;
  }
  if (claimQty) {
    msg += `I request reimbursement for the ${claimQty} affected unit${claimQty!==1?'s':''}.`;
  } else if (primary === 'wrong') {
    msg += `As the returned item does not match the original inventory and cannot be verified or resold, I request full reimbursement for this unit.`;
  } else if (primary === 'notarrived') {
    msg += `As the inventory was lost during transit under Amazon's control, I request full reimbursement for this removal.`;
  } else {
    msg += `As the unit${ordered>1?'s were':' was'} not returned in a sellable condition, I request full reimbursement.`;
  }

  msg += `\n\nPhotos have been attached clearly showing the condition of the returned item.\n\nThank you for your assistance.`;

  // no removal ID and no shipment ID → preview stands, Copy is gated
  const warnEl = document.getElementById('cg-noid');
  const gate = !oid && !shipid;
  if (warnEl) warnEl.style.display = gate ? '' : 'none';

  // Never clobber a message the user has edited by hand.
  const _box = document.getElementById('cg-msg');
  if (!CG_EDITED) _box.value = msg;
  CG_GENERATED = msg;
  cgEditedChip();
  document.getElementById('cg-out').style.display = 'block';
  CG_CURRENT = { name, oid: oid||'', shipid: shipid||'', gate, issues, quote, message: msg };
}

// What the Copy button logs — set fresh on every rebuild.
let CG_CURRENT = null;

// Rebuilds the preview silently as she works. Same builder, no alerts: if the
// form is not ready yet it simply keeps the preview hidden.
function cgLive() {
  cgSarahPanel(); cgProvenance();
  const emptyEl = document.getElementById('cg-empty');
  if (emptyEl) emptyEl.style.display = (document.getElementById('cg-removal')||{}).value ? 'none' : '';
  const lp = document.getElementById('cg-lpn4'), nl = document.getElementById('ci-nolpn');
  if (lp && nl) { lp.disabled = nl.checked; if (nl.checked) lp.classList.remove('cg-needs-you'); }
  const name = (document.getElementById('cg-name')||{value:''}).value.trim();
  const asin = (document.getElementById('cg-asin')||{value:''}).value.trim();
  if (!name || !asin) return;
  const anyIssue = ['ci-damaged','ci-missing','ci-wrong','ci-notarrived','ci-nolpn','ci-notrack','ci-partialarr']
    .some(id => (document.getElementById(id)||{}).checked);
  if (!anyIssue) { document.getElementById('cg-out').style.display='none'; return; }
  genCaseMsg();
}
let CG_LIVE_T = null;
// One delegated listener covers every field and checkbox on the page — typed
// edits, ticks, pastes — with no per-input wiring to forget.
setTimeout(() => {
  const page = document.getElementById('page-case');
  if (!page) return;
  ['input','change'].forEach(ev => page.addEventListener(ev, () => {
    clearTimeout(CG_LIVE_T); CG_LIVE_T = setTimeout(cgLive, 350);
  }));
}, 800);

function copyCase() {
  if (CG_CURRENT && CG_CURRENT.gate) {
    appDialog('This claim has no Removal Order ID and no Shipment ID — Amazon cannot locate the removal without one.\n\nAdd the Removal Order ID above (it saves back to the claim), then copy.',
      { tone:'need', title:'Add the removal ID first' });
    return;
  }
  track('cg_copy', { oid: CG_CURRENT && CG_CURRENT.oid });
  // Jack believed this already happened. It did not — she had to find the link.
  try { window.open('https://sellercentral.amazon.co.uk/help/center?redirectSource=HelpHub', '_blank', 'noopener'); } catch(e) {}
  const _done = (copied) => {
    const b = document.querySelector('#page-case .btn-blue');
    if (b) {
      const o = b.getAttribute('data-label') || b.textContent;
      b.setAttribute('data-label', o);
      b.textContent = copied ? '\u2713 Copied!' : '\u26a0 Copy it by hand';
      setTimeout(()=>{ b.textContent = o; }, 2000);
    }
    if (!copied) {
      // Select the message so Cmd-C works, and say so plainly.
      const ta = document.getElementById('cg-msg');
      if (ta) { ta.focus(); ta.select(); }
      flashSaved('The browser blocked the copy \u2014 the message is selected, press Cmd-C');
    }
    // The log entry happens HERE, once — not on every regenerate. Copying is
    // the moment a case actually exists.
    if (CG_CURRENT) {
      const dupe = CASE_LOG.length && CASE_LOG[CASE_LOG.length-1].message === CG_CURRENT.message;
      if (!dupe) {
        CASE_LOG.push({ id: Date.now(), ts: new Date().toISOString(),
          removalId: (document.getElementById('cg-removal')||{}).value || null,
          removalName: CG_CURRENT.name, removalOid: CG_CURRENT.oid,
          issues: CG_CURRENT.issues, quote: CG_CURRENT.quote || '',
          message: CG_CURRENT.message });
        saveCaseLog(); updateBadges();
      }
    }
    const rid = document.getElementById('cg-removal').value;
    const r = DB.find(x => x.id == rid);
    if (r) cgAwaitCaseId(r);
  };
  try {
    copyToClipboard(document.getElementById('cg-msg').value)
      .then(ok=>_done(ok)).catch(()=>_done(false));
  } catch(e) { _done(false); }
}

// After the case ID is saved, go back to the Reimbursements list she came from,
// on the SAME filter — jumping to the claim card was measured as useless (she
// never touched it) and navToCard resets the filter to All, throwing away the
// queue she was working.
function backToTheList() {
  try { navTo('reimb'); } catch(e) {}
}

// After the case ID is saved on the generator page, the work moves back to the
// list, after a 3-second window to stay or undo.
let CASE_TOAST_TIMER = null;
function caseSavedToast(r, caseId, snap) {
  document.querySelectorAll('.case-toast').forEach(x => x.remove());
  if (CASE_TOAST_TIMER) clearTimeout(CASE_TOAST_TIMER);
  const el = document.createElement('div');
  el.className = 'case-toast';
  el.innerHTML = `<span class="ct-t">Case ${esc(caseId)} saved \u2014 opening the claim\u2026</span>
    <button class="ct-b" id="ct-stay">Stay here</button>
    <button class="ct-b ct-undo" id="ct-undo">Undo</button>`;
  document.body.appendChild(el);
  const done = () => { el.remove(); if (CASE_TOAST_TIMER) clearTimeout(CASE_TOAST_TIMER); CASE_TOAST_TIMER = null; };
  el.querySelector('#ct-stay').onclick = done;
  el.querySelector('#ct-undo').onclick = () => {
    r.status = snap.status; r.status_changed_at = snap.changed;
    r.cases = snap.cases; r.status_log = (r.status_log||[]).slice(0, snap.logLen);
    if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, { status: r.status, status_changed_at: r.status_changed_at, cases: r.cases, status_log: r.status_log });
    renderPage(CURRENT_PAGE);
    flashSaved('Undone \u2014 case removed');
    done();
  };
  CASE_TOAST_TIMER = setTimeout(() => { done(); backToTheList(); }, 3000);
}

// Sits under the Copy button and does not go anywhere until the case ID is in
// or she says it was not raised. Survives leaving the page and coming back.
let CG_AWAIT = null;
function cgAwaitCaseId(r) {
  // A second Copy on the SAME claim must not wipe a half-typed case ID.
  const typed = (document.getElementById('cg-await-in') || {}).value || '';
  if (CG_AWAIT && String(CG_AWAIT.id) === String(r.id) && typed.trim()) return;
  CG_AWAIT = { id: r.id, at: new Date().toISOString() };
  renderCgAwait();
}
function renderCgAwait() {
  const box = document.getElementById('cg-await');
  if (!box) return;
  if (!CG_AWAIT) { box.innerHTML = ''; return; }
  const r = DB.find(x => x.id === CG_AWAIT.id);
  if (!r) { CG_AWAIT = null; box.innerHTML = ''; return; }
  const t = new Date(CG_AWAIT.at);
  const hh = String(t.getHours()).padStart(2,'0') + ':' + String(t.getMinutes()).padStart(2,'0');
  box.innerHTML = `
    <div class="cg-await">
      <div class="cg-await-hd">
        <span class="cg-await-tick">&#10003;</span>
        <span>Message copied at <b>${hh}</b> and Amazon opened in a new tab \u2014 paste it there, then bring the case ID back here.</span>
      </div>
      <div class="cg-await-nm">${esc((r.name||'').slice(0,72))}</div>
      <div class="cg-await-row">
        <input id="cg-await-in" class="dlg-pick" placeholder="Case ID, e.g. 13187139462" autocomplete="off"
          style="font-family:var(--mono);margin:0;flex:1"
          onkeydown="if(event.key==='Enter'){event.preventDefault();cgSaveAwait()}">
        <button class="btn btn-green btn-sm" onclick="cgSaveAwait()">Save case ID</button>
        <a class="btn btn-blue btn-sm" style="text-decoration:none" target="_blank" rel="noopener"
           href="https://sellercentral.amazon.co.uk/help/center?redirectSource=HelpHub">Amazon &#8599;</a>
        <button class="btn btn-sm" onclick="CG_AWAIT=null;renderCgAwait()">Not raised it</button>
      </div>
    </div>`;
  setTimeout(()=>{ const i=document.getElementById('cg-await-in'); if(i) i.focus(); }, 40);
}
function cgSaveAwait() {
  if (!CG_AWAIT) return;
  const r = DB.find(x => x.id === CG_AWAIT.id); if (!r) return;
  const el = document.getElementById('cg-await-in');
  const id = el ? el.value.trim() : '';
  if (!id) { if (el) el.focus(); return; }
  const bad = caseIdProblem(id);
  if (bad) { appDialog(bad, { tone:'stop', title:'That is not the case ID', ok:'Let me fix it',
    onClose: () => setTimeout(()=>{ const i=document.getElementById('cg-await-in'); if(i){i.select();i.focus();} }, 60) });
    return; }
  const snap = { status:r.status, changed:r.status_changed_at,
                 cases: JSON.parse(JSON.stringify(r.cases||[])), logLen:(r.status_log||[]).length };
  caseIdLanded(r, id, null, { onSaved: () => {
    logActivity(r, `case ${id} logged from the case generator`);
    CG_AWAIT = null; renderCgAwait();
    caseSavedToast(r, id, snap);
  }});
}

function askForCaseId(r) {
  document.querySelectorAll('.dlg-back').forEach(el => { if (typeof el._dlgDismiss === 'function') el._dlgDismiss(); else el.remove(); });
  const back = document.createElement('div');
  back.className = 'dlg-back';
  back.style.setProperty('--dc', 'var(--c-blue)');
  back.innerHTML = `
    <div class="dlg" role="dialog" aria-modal="true">
      <div class="dlg-accent"></div>
      <div class="dlg-body">
        <div class="dlg-ico">?</div>
        <div style="flex:1;min-width:0">
          <div class="dlg-h">Case opened?</div>
          <div class="dlg-msg">Message copied. Open the case on Amazon, paste it, then put the case ID here \u2014 the claim moves itself to Case opened.</div>
          <input id="cg-caseid-in" class="dlg-pick" placeholder="e.g. 12974722172" autocomplete="off">
          <a href="https://sellercentral.amazon.co.uk/help/center?redirectSource=HelpHub" target="_blank" rel="noopener"
             class="ca-casebtn cb-green cb-inline">Open Amazon \u2192 new case \u2197</a>
          <div id="cg-savedbar"></div>
        </div>
      </div>
      <div class="dlg-foot">
        <button class="dlg-cancel" id="cg-notyet">Not yet</button>
        <button class="dlg-ok" id="cg-save">Save case ID</button>
      </div>
    </div>`;
  document.body.appendChild(back);
  const kill = () => back.remove();
  back._dlgDismiss = kill;
  back.addEventListener('mousedown', e => { if (e.target === back) kill(); });
  back.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); kill(); } });
  document.getElementById('cg-notyet').onclick = kill;
  const input = document.getElementById('cg-caseid-in');
  let timer = null;
  const doSave = () => {
    const id = input.value.trim();
    if (!id) { input.focus(); return; }
    const bad = caseIdProblem(id);
    if (bad) { appDialog(bad, { tone:'stop', title:'That is not the case ID', ok:'Let me fix it',
      onClose: () => setTimeout(()=>{ const i=document.getElementById('cg-caseid-in'); if(i){ i.select(); i.focus(); } },60) });
      return; }
    const snap = { status: r.status, changed: r.status_changed_at,
                   cases: JSON.parse(JSON.stringify(r.cases||[])), logLen: (r.status_log||[]).length };
    caseIdLanded(r, id, null, { onSaved: () => {
      logActivity(r, `case ${id} logged from the case generator`);
      const bar = document.getElementById('cg-savedbar');
      // If caseIdLanded had to warn (MSC not answered yet), its dialog replaced
      // this one \u2014 fall back to the floating toast so nothing is lost.
      if (!bar || !back.isConnected) { caseSavedToast(r, id, snap); return; }
      input.disabled = true;
      const sv = document.getElementById('cg-save'); if (sv) { sv.disabled = true; sv.style.opacity = .45; }
      const ny = document.getElementById('cg-notyet'); if (ny) ny.style.display = 'none';
      bar.innerHTML = `<span class="ct-t">\u2713 Case ${esc(id)} saved \u2014 opening the claim\u2026</span>
        <button class="ct-b" id="cg-stay">Stay here</button>
        <button class="ct-b ct-undo" id="cg-undo">Undo</button>`;
      timer = setTimeout(() => {
        // Dissolve rather than blink out — the eye follows it to the card.
        back.classList.add('dlg-closing');
        setTimeout(() => { kill(); backToTheList(); }, 170);
      }, 3000);
      document.getElementById('cg-stay').onclick = () => { clearTimeout(timer); kill(); };
      document.getElementById('cg-undo').onclick = () => {
        clearTimeout(timer);
        r.status = snap.status; r.status_changed_at = snap.changed; r.cases = snap.cases;
        r.status_log = (r.status_log||[]).slice(0, snap.logLen);
        if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, { status:r.status, status_changed_at:r.status_changed_at, cases:r.cases, status_log:r.status_log });
        renderPage(CURRENT_PAGE); kill(); flashSaved('Undone \u2014 case removed');
      };
    }});
  };
  document.getElementById('cg-save').onclick = doSave;
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); doSave(); } });
  setTimeout(() => input.focus(), 60);
}

function openCaseGenModal(id) { navTo('case'); setTimeout(()=>prefillCase(id), 150); }
function copyCaseModal(){} // legacy stub
function updateCaseModal(){} // legacy stub
function buildCaseMsg(){} // legacy stub

// PDF BUILDER --
// PDF_IMAGES items: {kind:'image'|'pdf', dataUrl, name, bytes(for pdf), pageCount(for pdf)}
function handlePdfDrop(e) {
  e.preventDefault();
  document.getElementById('pdf-drop').classList.remove('drag');
  handlePdfFiles(e.dataTransfer.files);
}

function handlePdfFiles(files) {
  const allowedImg = ['image/jpeg','image/png','image/webp','image/gif'];
  Array.from(files).forEach(f=>{
    if (allowedImg.includes(f.type)) {
      // Image file — read as data URL
      const reader = new FileReader();
      reader.onload = ev => {
        PDF_IMAGES.push({kind:'image', dataUrl:ev.target.result, name:f.name, type:f.type});
        renderPdfThumbs();
      };
      reader.readAsDataURL(f);
    } else if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
      // PDF file — read as ArrayBuffer; we'll embed pages directly
      const reader = new FileReader();
      reader.onload = async ev => {
        const bytes = new Uint8Array(ev.target.result);
        // Try to count pages so we can show it in the thumb
        let pageCount = '?';
        try {
          if (window.PDFLib) {
            const doc = await PDFLib.PDFDocument.load(bytes, {ignoreEncryption:true});
            pageCount = doc.getPageCount();
          }
        } catch(e) { /* ignore */ }
        PDF_IMAGES.push({kind:'pdf', bytes, name:f.name, pageCount});
        renderPdfThumbs();
      };
      reader.readAsArrayBuffer(f);
    }
  });
  // Reset input so the same file can be re-selected
  const inp = document.getElementById('pdf-file-input');
  if (inp) inp.value = '';
}

function renderPdfThumbs() {
  const wrap = document.getElementById('pdf-thumbs');
  wrap.innerHTML = PDF_IMAGES.map((item,i)=>{
    if (item.kind === 'image') {
      return `<div class="pdf-thumb" title="${item.name}">
        <img src="${item.dataUrl}" alt="${item.name}">
        <button class="pdf-thumb-rm" onclick="removePdfImg(${i})">×</button>
      </div>`;
    } else {
      // PDF thumb — icon + page count
      return `<div class="pdf-thumb" title="${item.name} (${item.pageCount} page${item.pageCount===1?'':'s'})" style="background:var(--red-bg);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:4px">
        <svg viewBox="0 0 24 24" fill="none" style="width:26px;height:26px;color:var(--red)"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" stroke="currentColor" stroke-width="1.5"/><path d="M14 2v6h6" stroke="currentColor" stroke-width="1.5"/><text x="12" y="17" text-anchor="middle" fill="currentColor" style="font-size:5px;font-weight:bold;font-family:sans-serif">PDF</text></svg>
        <div style="font-size:9.5px;color:var(--red);font-weight:700;margin-top:1px;line-height:1">${item.pageCount}p</div>
        <button class="pdf-thumb-rm" onclick="removePdfImg(${i})">×</button>
      </div>`;
    }
  }).join('');
  document.getElementById('pdf-actions').style.display = PDF_IMAGES.length ? 'flex' : 'none';
  // Counter shows breakdown
  const imgCount = PDF_IMAGES.filter(x=>x.kind==='image').length;
  const pdfCount = PDF_IMAGES.filter(x=>x.kind==='pdf').length;
  const totalPages = PDF_IMAGES.reduce((s,x)=>s+(x.kind==='pdf'?(typeof x.pageCount==='number'?x.pageCount:1):1), 0);
  const parts = [];
  if (imgCount) parts.push(`${imgCount} image${imgCount!==1?'s':''}`);
  if (pdfCount) parts.push(`${pdfCount} PDF${pdfCount!==1?'s':''}`);
  document.getElementById('pdf-status').textContent = parts.length ? `${parts.join(' + ')} · ${totalPages} page${totalPages!==1?'s':''} total` : '';
}

function removePdfImg(i) {
  PDF_IMAGES.splice(i,1);
  renderPdfThumbs();
}

function clearPdfImages() {
  PDF_IMAGES=[];
  renderPdfThumbs();
}

async function buildPdf() {
  if (!PDF_IMAGES.length) { alert('Add at least one file first'); return; }
  if (!window.PDFLib) { alert('PDF library not loaded yet — please wait a second and try again'); return; }

  const statusEl = document.getElementById('pdf-status');
  statusEl.textContent = 'Building PDF…';

  const rid = document.getElementById('pdf-removal').value;
  const r = rid ? DB.find(x=>x.id==rid) : null;
  const filename = r ? `${r.oid||r.asin}_removal.pdf` : 'removal_photos.pdf';

  try {
    const { PDFDocument } = PDFLib;
    const outDoc = await PDFDocument.create();

    for (let i=0; i<PDF_IMAGES.length; i++) {
      const item = PDF_IMAGES[i];
      statusEl.textContent = `Building PDF… ${i+1}/${PDF_IMAGES.length}`;

      if (item.kind === 'image') {
        // Embed image (auto-detect PNG vs JPEG)
        const isPng = item.type === 'image/png' || /\.png$/i.test(item.name);
        // Convert dataUrl to bytes
        const b64 = item.dataUrl.split(',')[1];
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let j=0; j<bin.length; j++) bytes[j] = bin.charCodeAt(j);

        // PDF-lib supports JPG and PNG natively. WEBP/GIF need converting to PNG first via canvas.
        let img;
        if (isPng) {
          img = await outDoc.embedPng(bytes);
        } else if (item.type === 'image/jpeg') {
          img = await outDoc.embedJpg(bytes);
        } else {
          // Convert other formats (webp, gif) to PNG via canvas
          const pngBytes = await convertImageToPng(item.dataUrl);
          img = await outDoc.embedPng(pngBytes);
        }
        const page = outDoc.addPage([img.width, img.height]);
        page.drawImage(img, { x:0, y:0, width:img.width, height:img.height });
      } else if (item.kind === 'pdf') {
        // Copy all pages from the source PDF into the output
        const srcDoc = await PDFDocument.load(item.bytes, {ignoreEncryption:true});
        const pageIdxs = srcDoc.getPageIndices();
        const copied = await outDoc.copyPages(srcDoc, pageIdxs);
        copied.forEach(p => outDoc.addPage(p));
      }
    }

    const outBytes = await outDoc.save();
    const blob = new Blob([outBytes], {type:'application/pdf'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
    const totalPages = outDoc.getPageCount();
    statusEl.textContent = `✓ ${filename} downloaded (${totalPages} page${totalPages!==1?'s':''})`;
  } catch (err) {
    console.error('PDF build error:', err);
    statusEl.textContent = `Error: ${err.message || 'failed to build PDF'}`;
  }
}

// Convert any image data URL (webp/gif/etc) to PNG bytes via canvas
function convertImageToPng(dataUrl) {
  return new Promise((res, rej)=>{
    const im = new Image();
    im.onload = ()=>{
      const cv = document.createElement('canvas');
      cv.width = im.naturalWidth; cv.height = im.naturalHeight;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0,0,cv.width,cv.height);
      ctx.drawImage(im,0,0);
      cv.toBlob(async b=>{
        const ab = await b.arrayBuffer();
        res(new Uint8Array(ab));
      }, 'image/png');
    };
    im.onerror = rej;
    im.src = dataUrl;
  });
}

function loadPdfDropdown(){
  const sel=document.getElementById('pdf-removal');
  if(!sel) return;
  sel.innerHTML=`<option value="">No removal selected</option>`+
    DB.filter(r=>!HIST_STATUSES.includes(r.status)).map(r=>`<option value="${r.id}">${r.name} -- ${r.oid||r.asin}</option>`).join('');
}

