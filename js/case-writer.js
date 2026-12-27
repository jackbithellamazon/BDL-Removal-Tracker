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
// Reading Jack's note. Two rules, both learned the hard way:
//   1. "no damage" and "nothing missing" are not damage and not missing.
//   2. If the note does not say how many, the app does not guess. It asks.
const CG_NUM = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10, eleven:11, twelve:12 };
const CG_PARTS = 'lids?|tops?|bottoms?|bottem|straws?|cables?|wires?|chargers?|plugs?|remotes?|accessor\\w*|instructions?|filters?|batter(?:y|ies)|bulbs?|parts?|heads?|screws?|spatulas?|icing|holders?|handles?|cups?|adapters?|stands?|straps?|mitts?|mits?|gloves?|manuals?|half|some|pieces?';
const CG_BAD = 'damag\\w*|broken|smashed|cracked|crushed|unsellable|leak\\w*|bent|dented';
function cgPlain(l) {   // for matching only, never for printing
  return String(l).toLowerCase().replace(/[\u2018\u2019]/g, "'")
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, w => CG_NUM[w]);
}
function cgNoNegatives(t) {   // take out what the note says is NOT wrong
  return String(t).split('\n').map(l => l
    .replace(new RegExp(`\\b(?:no|not|nothing|without|isn't|wasn't|aren't|weren't|never)\\s+(?:\\w+\\s+){0,2}?(?:${CG_BAD}|missing|wrong)\\b`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:no|not|nothing)\\s+(?:${CG_BAD}|missing)\\s+(?:or|and|nor)\\s+(?:${CG_BAD}|missing)\\b`, 'g'), ' ')).join('\n');
}
function cgExtract(note, rec) {
  const qty = rec ? qtyOf(rec) : 1;
  const out = { quote:[], issues:[], decisions:[], lpnPresent:null, slipPresent:null,
                ordered:null, arrived:null, claimQty:null,
                missing:null, damaged:null, wrong:null, incomplete:null,
                kind:'', restFine:false, noFault:false, warn:[] };
  const dec = (dot,text,src,undo) => out.decisions.push({dot,text,src,undo:undo||null});
  const lines = String(note||'').split('\n').map(x=>x.trim()).filter(Boolean);
  const negLpn  = /\bno\s+lpn/i, negSlip = /\b(?:but\s+)?no\s+(?:tracking\s+)?sl?k?ip/i;
  const metaOnly = /^(?:lpn'?s?|tracking|sl?k?ips?|labels?|photos?|images?|of|the|box|attached|arrived|included|present|and|but|no|or|with|\+|&|,|\s)+$/i;
  const bad = '(?:' + CG_BAD + '|open(?:ed)?)';

  for (let l of lines) {
    // A private note tucked into the end of a line: "One missing. (Sarah, check the slip)"
    const priv = !/^\(.*\)$/.test(l) && l.match(/\([^()]*\b(?:sarah|jack|check|private|don'?t (?:send|tell))\b[^()]*\)/i);
    if (priv) {
      dec('amber', 'Note for Sarah — kept out of the Amazon message', priv[0], {type:'restore', line:priv[0]});
      l = l.replace(priv[0], ' ').replace(/\s{2,}/g, ' ').trim();
      if (!l) continue;
    }
    // Jack's convention: a line wrapped in ( brackets ) is a note for SARAH.
    // It stays on the claim and shows in the ledger — it never goes to Amazon.
    if (/^\(.*\)$/.test(l)) {
      dec('amber', 'Note for Sarah — kept out of the Amazon message', l, {type:'restore', line:l});
      continue;
    }
    if (/^[-\u2013\u2014_.\s]+$/.test(l)) continue;      // a dash on its own
    if (/^mixed box\.?$/i.test(l)) { dec('grey', 'Mixed box — kept out of the wording, Amazon does not need it', l, {type:'restore', line:l}); continue; }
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
    if (metaOnly.test(l) && /lpn|sl?k?ip|images?|photos?/i.test(l)) {
      if (/\blpn/i.test(l))  out.lpnPresent  = !negLpn.test(l);
      if (/sl?k?ip/i.test(l)) out.slipPresent = !negSlip.test(l);
      continue;   // ledger rows for these are written by the caller, which knows the field states
    }
    if (/^no\s+(?:lpn|tracking slip)/i.test(l) && metaOnly.test(l.replace(/\s*-?\s*this is recalled/i,''))) {
      if (negLpn.test(l)) out.lpnPresent = false;
      if (negSlip.test(l)) out.slipPresent = false;
    }

    // ── How many. Read from every line, in figures or words. ──
    const p = cgPlain(l), f = cgNoNegatives(p);
    let m, only = false;       // only = the line is nothing but numbers
    const set = (k, v, why) => { if (out[k] === null && Number.isInteger(+v)) { out[k] = +v; dec('green', why, l); return true; } return false; };
    if ((m = p.match(/\b(\d+)\s+(?:items?\s+|units?\s+)?(?:was\s+|were\s+)?(?:on\s+(?:the\s+)?(?:tracking\s+)?(?:slip|tracking)|expected|ordered)\b/))) set('ordered', m[1], `${m[1]} on the tracking slip — quantity set`);
    if ((m = p.match(/\b(\d+)\s+(?:units?\s+|items?\s+)?(?:arrived|came|returned|received|in (?:the )?box)(?:\s+back)?\s+(?:out\s+)?of\s+(?:the\s+)?(\d+)\b/))) { set('arrived', m[1], `${m[1]} of ${m[2]} arrived — counts set`); if (out.ordered === null) out.ordered = +m[2]; }
    else if ((m = p.match(/\bout of (?:the )?(\d+)[^\d]{0,20}?(?:only )?(\d+) arrived/))) { set('arrived', m[2], `${m[2]} of ${m[1]} arrived — counts set`); if (out.ordered === null) out.ordered = +m[1]; }
    else if ((m = p.match(new RegExp(`\\b(\\d+)\\s+(?:only\\s+)?(?:units?\\s+|items?\\s+|box(?:es)?\\s+)?(?:only\\s+)?(?:have\\s+|has\\s+)?(?:arrived|returned|came back|received)(?:\\s+back)?(?!\\s+(?:back\\s+)?${bad})(?!\\w)`)))) set('arrived', m[1], `${m[1]} arrived — count set`);
    if ((m = f.match(/\b(\d+)\s+(?:units?\s+|items?\s+|box(?:es)?\s+)?(?:is\s+|are\s+|was\s+|were\s+)?(?:missing|never arrived|didn'?t arrive|not arrived|never came)(?:\s+(?:units?|items?|box(?:es)?))?\s*(?:$|[,.;(]|and\b|but\b)/))
     || (m = f.match(/\bmissing\s+(\d+)\s*(?:units?|items?|box(?:es)?)?\s*(?:$|[,.;])/))) set('missing', m[1], `${m[1]} not in the parcel — the claim covers ${+m[1]===1?'it':'them'}`);
    else if ((m = f.match(/\b(\d+)\s+(?:box\s+|unit\s+)?(?:missing|had|has)\s+(?:an?\s+)?[a-z]/)) && /missing|empty/.test(f)) out.incomplete = (out.incomplete || 0) + (+m[1]);
    if ((m = f.match(/\b(\d+)\s+of\s+(?:the\s+)?(\d+)\s+(?:is|are|was|were)\s+(?:the\s+|a\s+)?(?:wrong|different)/))) { set('wrong', m[1], `${m[1]} of ${m[2]} is a different product`); if (out.ordered === null) out.ordered = +m[2]; }
    else if ((m = f.match(/\b(\d+)\s+(?:is\s+|are\s+)?(?:the\s+)?(?:wrong|different)\s+(?:items?|products?)/))) set('wrong', m[1], `${m[1]} wrong item${+m[1]!==1?'s':''}`);
    if ((m = f.match(new RegExp(`\\b(\\d+)\\s+(?:[a-z']+\\s+){0,3}?${bad}\\b`)))) set('damaged', m[1], `${m[1]} damaged — the claim covers ${+m[1]===1?'it':'those '+m[1]}`);
    if (/^(?:both|all)\b/.test(f)) {
      if (new RegExp(`\\b${bad}\\b`).test(f) && out.damaged === null) { out.damaged = 'all'; dec('green', 'All of them damaged — the claim covers them all', l); }
      else if (/\bmissing\b/.test(f) && out.incomplete === null) { out.incomplete = 'all'; }
    }
    if ((m = p.match(/\bclaiming for\s+(\d+)\b/)) || (m = p.match(/\b(\d+)\s+(?:full\s+)?reimburse?ments?\b/)) || (m = p.match(/\b(\d+)\s+(?:units?\s+)?needs?\s+(?:to be\s+)?reimburs/)))
      set('claimQty', m[1], `claiming for ${m[1]} — request written for ${m[1]} unit${+m[1]!==1?'s':''}`);
    if (/\b(?:fine|good condition|all good|all ok|sellable)\b/.test(p) || /\bno damage\b/.test(p)) out.restFine = true;

    // ── What stays out of the message ──
    only = /^(?:only\s+)?\d+\s+(?:(?:was\s+|were\s+)?on\s+(?:the\s+)?(?:tracking\s+)?(?:slip|tracking)|(?:only\s+)?(?:units?\s+|items?\s+)?(?:arrived|returned|came)(?:\s+back)?(?:\s+out of (?:the )?\d+)?)$/.test(p)
        || /^claiming for\s+\d+$/.test(p) || /^items arrived \d+$/.test(p);
    if (only) continue;
    if (/^(?:so\s+|want\s+|need\s+|needs\s+|looking for\s+(?:a\s+)?)?(?:\d+\s+)?(?:full\s+)?reimburse?ments?(?:\s+(?:needed|please|required))?\.?$/i.test(p)) { dec('grey', 'The request section already asks for this', l); continue; }
    // chatter never goes to Amazon
    if (/accidentall|pressed\s+sent|sent as new|wrong (?:button|option)|this is a test|just a test|checking the bot|^testing\b|^test$|^again$|^-?\s*sarah\b|won'?t get a full|want something for it|\bsent? back out\b/i.test(l)) {
      dec('amber', 'Kept out of the message — reads as chat, not evidence', l, {type:'restore', line:l}); continue;
    }
    out.quote.push(l);        // substance — Jack's words, untouched
  }

  const t = cgPlain(out.quote.join('\n')), F = cgNoNegatives(t);
  const all = cgNoNegatives(cgPlain(lines.filter(l => !/^\(.*\)$/.test(l)).join('\n')));
  const O = out.ordered || qty;
  if (out.damaged === 'all')    out.damaged = O;
  if (out.incomplete === 'all') out.incomplete = O;
  // "1 missing" and "4 arrived" are the same fact said two ways: fill in the other.
  if (out.arrived === null && out.missing !== null && out.missing <= O && O > 1) out.arrived = O - out.missing;
  if (out.missing === null && out.arrived !== null && out.arrived < O && O > 1)  out.missing = O - out.arrived;

  const add = (id, why, src) => { if (!out.issues.some(x=>x.id===id)) out.issues.push({id, why, src}); };
  const src = re => { const hit = out.quote.find(l => re.test(cgNoNegatives(cgPlain(l)))); return hit || ''; };
  const RE_EMPTY = /\bempty (?:\w+ ){0,3}?(?:box|packet|bag)\b|arrived empty|completely empty|nothing (?:left )?(?:inside|in (?:the )?box)(?! other)/;
  const RE_NONE  = /\bno (?!lpn|tracking|slip|label)(?:[\w']+ ){1,5}(?:inside|in (?:the )?box|in it|on it|with it|in them|on them|in sight)\b|\bno (?:actual )?item\b|\bnothing in (?:the )?box other/;
  const RE_MISS  = /\bmissing\b|not returned|wasn'?t in\b/;
  const RE_BAD   = new RegExp(`\\b(?:${CG_BAD})\\b|seal was broken|taped (?:up|together)|arrived open|box (?:was|came) open|bag opened`);
  const RE_WRONG = /wrong item|switcharoo|different (?:item|product)|completely wrong|(?:is|was) (?:the )?wrong\b/;
  const RE_NEVER = /never arrived|didn'?t arrive|has not arrived|not arrived|nothing was delivered|never came/;
  const wholeMissingOnly = out.missing !== null && O > 1 && !/\bmissing\s+(?:the|a|an|both|all|half|every|\w+\s+(?:from|in))\b/.test(F) && out.incomplete === null;
  if (RE_EMPTY.test(F) || RE_NONE.test(F) || (RE_MISS.test(F) && !wholeMissingOnly) || out.incomplete) add('ci-missing', 'item or contents missing', src(/missing|empty|no /));
  const seen = F.split('\n').filter(l => !/\b(?:carrier|courier|warehouse)\b/.test(l)).join('\n');
  out.openOnly = !new RegExp(`\\b(?:${CG_BAD})\\b|taped (?:up|together)|seal was broken`).test(seen);
  if (RE_BAD.test(seen) || out.damaged) add('ci-damaged', 'damage described', src(RE_BAD));
  if (RE_WRONG.test(F) || out.wrong) add('ci-wrong', 'wrong item described', '');
  if (out.arrived !== null && out.arrived > 0 && O > out.arrived) add('ci-partialarr', `${out.arrived} of ${O} arrived`, '');
  // "The main components never arrived" is a part. Only a note that says nothing
  // came at all is a box that never arrived.
  else if (F.split('\n').some(l => RE_NEVER.test(l) && /^(?:it|the (?:box|parcel|removal|order|item)|box|parcel|removal|order|never|nothing|not|has|still|both|all|\d+)?\b[^a-z]*(?:(?:has|have|it|just)\s+)*(?:never|didn|not|nothing|has not|hasn)/.test(l)) && !RE_MISS.test(F) && !out.issues.some(x => x.id === 'ci-missing')) add('ci-notarrived', 'never arrived', '');
  if (out.lpnPresent === false)  add('ci-nolpn', 'no LPN with the return', '');
  if (out.slipPresent === false) add('ci-notrack', 'no tracking slip', '');

  // WHAT is missing. "The product was not inside" is only ever written when the
  // note says so, or names the product itself. A lid is never "the product".
  const part = new RegExp(`\\b(?:${CG_PARTS})\\b`);
  // In a bundle, one product missing is a part missing, not "the main item".
  const bundle = /\b(?:bundle|hamper|gift|set|kit|with|and)\b|[+&]/i.test(rec && rec.name || '');
  const words = bundle ? [] : String(rec && rec.name || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3 && !/^(?:with|pack|from|black|white|blue|green|pink|grey|size|large|small|demo|free|and)$/.test(w));
  const missLines = F.split('\n').filter(l => RE_MISS.test(l) || RE_EMPTY.test(l) || RE_NONE.test(l));
  if (missLines.some(l => RE_EMPTY.test(l) && !part.test(l))) out.kind = 'empty';
  else if (missLines.some(l => /\bmain (?:item|part|unit|shaver|product|thing)\b|\bactual\b|\bno item\b|^missing item$/.test(l)
        && !/\bmain components\b/.test(l))) out.kind = 'main';
  else if (missLines.some(l => { const after = (l.split(/\bmissing\b/)[1] || (RE_NONE.test(l) ? l : '')).split(/\s(?:has|had|have|but|and|or|with|in|from|once)\s/)[0];
        return after && !part.test(after) && !/^\s*\d/.test(after) && words.some(w => new RegExp(`\\b${w.replace(/s$/, '')}s?\\b`).test(after)); })) out.kind = 'main';
  else if (missLines.length) out.kind = 'part';

  const faulty = out.issues.some(i => !['ci-nolpn','ci-notrack'].includes(i.id));
  out.noFault = !faulty && lines.length > 0 && (F !== t || out.restFine);
  const biggest = Math.max(+out.damaged || 0, +out.wrong || 0, +out.incomplete || 0, +out.missing || 0, +out.claimQty || 0);
  if (biggest > O) out.warn.push(`The note talks about ${biggest} units but only ${O} ${O===1?'was':'were'} on this removal`);
  if (out.arrived !== null && out.arrived > O) out.warn.push(`The note says ${out.arrived} arrived but only ${O} ${O===1?'was':'were'} on this removal`);
  return out;
}

// How many units the claim is for, from what is on the screen right now. null
// means it cannot be known, and then Sarah is asked instead of Amazon being told.
let CG_CLAIM_TYPED = false;
function cgClaimUnits(O, A, has) {
  if (O === 1) return 1;
  const x = CG_X || {};
  if (x.claimQty) return x.claimQty;
  if (has('ci-notarrived')) return O;
  const M = A !== null && A < O ? O - A : 0, here = O - M;
  let n = 0;
  for (const [id, k] of [['ci-damaged','damaged'],['ci-wrong','wrong'],['ci-missing','incomplete']]) {
    if (!has(id)) continue;
    if (x[k] > here) return M + x[k];                    // the note does not add up: shown and stopped
    if (x[k]) n += x[k];
    else if (id === 'ci-missing' && M) continue;         // "missing" there IS the units that did not come
    else if (A === 0) continue;
    else return null;
  }
  // One unit can be damaged AND incomplete. It is still one unit.
  n = M + Math.min(n, here);
  return n || null;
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
  const anyIssue = ['ci-damaged','ci-missing','ci-wrong','ci-notarrived','ci-nolpn','ci-notrack','ci-partialarr']
    .some(id => (document.getElementById(id)||{}).checked);
  if (!anyIssue) need.push({t: CG_X && CG_X.noFault ? 'The note describes no fault — check with Jack before claiming anything' : 'Pick the issue — nothing could be read from the message', f:'cg-issues-list'});
  const claim = (document.getElementById('cg-claim')||{value:''}).value;
  if (anyIssue && qty > 1 && claim === '') need.push({t:`How many of the ${qty} are you claiming for? The note does not say`, f:'cg-claim'});
  if (claim !== '' && (+claim > qty || +claim < 1 || !Number.isInteger(+claim))) need.push({t:`Claiming for ${claim} but ${qty} ${qty===1?'was':'were'} on the removal — check the numbers`, f:'cg-claim'});
  if (arr !== '' && (+arr > qty || +arr < 0)) need.push({t:`${arr} arrived but only ${qty} on the removal — check the numbers`, f:'cg-arrived'});
  if (qty === 1 && ['ci-wrong','ci-missing'].every(id => (document.getElementById(id)||{}).checked)) need.push({t:'It cannot be a wrong item AND missing a part — untick one', f:'cg-issues-list'});
  const rec = DB.find(x => x.id == rid);
  const ev  = rec ? liveEvidenceLinks(rec) : [];
  if (rec) (CG_X && CG_X.warn || []).forEach(w => { if (!need.some(n => /check the numbers/.test(n.t))) need.push({t: w + ' — check with Jack', f:'cg-qty', soft:true}); });
  const pics = ev.reduce((n, l) => n + (typeof l.files === 'number' ? l.files : 0), 0);
  const counted = ev.every(l => typeof l.files === 'number');
  const posts = !rec ? '' : ev.length
    ? `<div class="cgp2"><div class="cgs-hd">Jack\u2019s Discord posts \u2014 ${ev.length} post${ev.length!==1?'s':''}${counted ? `, ${pics} photo${pics!==1?'s':''}` : ''}</div>
        ${ev.map((l, i) => { const also = sharedWith(l.url, rec.id);
          return `<a class="cgp2-row" href="#" onclick="event.preventDefault();openDiscordWithLink('${esc(l.url)}')">
            <span class="cgs-n">${i+1}</span><span class="cgs-t"><b>${esc(evChipMeta(l))}</b>
            ${l.files === 0 ? '<i class="warn">words only, no photos in this one</i>' : ''}
            ${l.flag ? `<i class="warn">${esc(l.flag)}</i>` : ''}
            ${also.length ? `<i>whole box, shared with ${esc(also.slice(0,3).join(', '))}: find the photo of this item</i>` : ''}</span>
            <span class="cgs-arrow">open \u2197</span></a>`; }).join('')}
        ${counted && !pics ? '<div class="cgp2-warn">No photos on this claim yet. Ask Jack before opening the case.</div>' : '<div class="cgp2-foot">Open every post, save the photos, and attach them to the Amazon case.</div>'}</div>`
    : `<div class="cgp2"><div class="cgp2-warn">${evidenceNote(rec) ? 'Jack\u2019s wording is here but no Discord post is linked, so there are no photos to open. Look in Unmatched, or ask Jack.' : 'No Discord post on this claim yet.'}</div></div>`;
  const photoStep = '';
  box.innerHTML = need.length
    ? `<div class="cgs need"><div class="cgs-hd">For Sarah — ${need.length} thing${need.length!==1?'s':''} the app cannot fill</div>
        ${need.map((x,i)=>`<button class="cgs-row" onclick="const e=document.getElementById('${x.f}');if(e){e.scrollIntoView({block:'center'});if(e.focus)e.focus();}"><span class="cgs-n">${i+1}</span><span class="cgs-t">${esc(x.t)}</span><span class="cgs-arrow">\u2192</span></button>`).join('')}</div>`
    : `<div class="cgs ok"><div class="cgs-hd">Nothing left to add</div>
        <div class="cgs-ok">Read the message once, press Copy, then paste the Amazon case ID when it comes back.${photoStep}</div></div>`;
  box.innerHTML += posts;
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
  { const h = document.getElementById('cg-lpn-hint'); if (h) h.innerHTML = lpnHint(r); }
  document.getElementById('cg-qty').value      = qtyOf(r);
  document.getElementById('cg-out').style.display = 'none';
  const arrivedEl = document.getElementById('cg-arrived');
  if (arrivedEl) arrivedEl.value = '';
  const claimEl = document.getElementById('cg-claim');
  if (claimEl) claimEl.value = '';
  CG_CLAIM_TYPED = false;
  const picsEl = document.getElementById('cg-photos');
  if (picsEl) picsEl.checked = false;     // Sarah ticks it when the photos really are going on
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
      CG_DECISIONS.push({dot:'amber', text: x.noFault ? 'The note describes no fault, so nothing has been ticked and nothing has been written' : 'Could not read an issue from the message — pick one above', src:'', undo:null});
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
    if (x.arrived !== null && (x.ordered || qtyOf(r)) > 1) { const a = document.getElementById('cg-arrived');
      if (a && !a.value) a.value = x.arrived; }
    x.warn.forEach(w => CG_DECISIONS.push({dot:'amber', text: w, src:'', undo:null}));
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
  const claimEl  = document.getElementById('cg-claim');
  if (claimEl && !CG_CLAIM_TYPED) { const n = cgClaimUnits(ordered, arrived, has); claimEl.value = n === null ? '' : n; }
  const claimQty = claimEl && claimEl.value !== '' ? Number(claimEl.value) : null;
  const units = n => `${n} unit${n===1?'':'s'}`;
  const allGone = has('ci-notarrived') && !(arrived > 0);

  // ── Intro. NEVER a placeholder: no removal ID falls back to the shipment ID,
  // and with neither the message still previews but Copy is gated — "[Missing]"
  // went to Amazon in a real message once, which is once too many.
  let msg = 'Hi,\n\n';
  const what = allGone ? 'was dispatched but has not arrived' : 'has been received back with an issue';
  if (oid)         msg += `I am writing regarding Removal Order ID ${oid}, which ${what}.\n\n`;
  else if (shipid) msg += `I am writing regarding the return from shipment ${shipid}, which ${what}.\n\n`;
  else             msg += `I am writing regarding a removal that ${what}.\n\n`;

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
  if (quote) msg += `\n${allGone ? 'Our note' : 'What we found at check-in'}:\n"${quote}"\n`;

  // ── One short sentence per fact. Missing units, damaged units and a wrong item
  // are separate things and each gets its own number, so the message can never
  // say "all 5 arrived" and "only 4 arrived" in the same breath.
  const say = [];
  let unexplained = 0, faultless = false;
  const kind = (CG_X && CG_X.kind) || 'part';
  const isAre = n => n === 1 ? 'is' : 'are';
  if (allGone) {
    say.push(`${ordered === 1 ? 'The unit was' : `All ${ordered} units were`} dispatched to us but ${ordered === 1 ? 'has' : 'have'} not arrived.`);
    if (tracking) say.push(`Please check the tracking: ${tracking}.`);
  } else if (ordered === 1) {
    if (has('ci-missing')) say.push(arrived === 0 || kind === 'empty' ? 'The box arrived but the product was not inside.'
      : kind === 'main' ? 'The box arrived but the main item was not in it.'
      : 'The unit came back incomplete: what is missing is described above.');
    const opened = CG_X && CG_X.openOnly;
    if (has('ci-damaged')) say.push(has('ci-missing') ? (opened ? 'The packaging had also been opened.' : 'There was also damage, as described above.')
      : opened ? 'The unit arrived with its packaging opened, as described above, and cannot be sold as returned.'
      : 'The unit arrived damaged, as described above, and cannot be sold as returned.');
    if (has('ci-wrong')) say.push('The item returned is not the product we sent to Amazon, as described above.');
    if (has('ci-partialarr') && !has('ci-missing')) say.push('Only part of the unit arrived back, as described above.');
  } else {
    const M = arrived !== null && arrived < ordered ? ordered - arrived : 0;
    const pool = arrived !== null ? arrived : ordered;
    const F = claimQty === null || claimQty - M > pool ? null : claimQty - M;       // arrived, but not right
    const good = arrived !== null && F === 0 && CG_X && CG_X.restFine;
    say.push(`${ordered} units were on this removal.`);
    if (arrived !== null) say.push(arrived === 0 ? 'None of them arrived.' : arrived >= ordered ? `All ${ordered} arrived.`
      : `${arrived} arrived${good ? ' in good condition' : ''} and ${M} ${M===1?'was':'were'} not in the parcel.`);
    const faults = [has('ci-damaged') && (CG_X && CG_X.openOnly ? 'opened' : 'damaged'), has('ci-missing') && (M ? F > 0 && !(has('ci-damaged')||has('ci-wrong')) : true) && 'incomplete', has('ci-wrong') && 'a different product'].filter(Boolean);
    if (faults.length && F !== 0) {
      const from = arrived !== null && arrived < ordered && arrived > 1 ? `Of the ${arrived} that arrived, ` : '';
      const who = arrived === 1 && F === 1 ? 'The one that arrived is' : F === null ? 'Some of them are' : F === pool && pool > 1 ? `${from ? (pool === 2 ? 'both' : `all ${F}`) : (pool === 2 ? 'Both' : `All ${F}`)} are`
        : `${F}${from ? '' : ` of the ${pool}`} ${isAre(F)}`;
      say.push(`${from}${who} ${faults.join(' or ')}, as described above.`);
    }
    if (claimQty !== null && arrived !== null && F >= 0 && arrived - F > 0 && !good)
      say.push(F === 0 ? (arrived === 1 ? 'The one that arrived is not part of this claim.' : `The ${arrived} that arrived are not part of this claim.`)
        : arrived - F === 1 ? 'The other unit is not part of this claim.' : `The other ${arrived - F} units are not part of this claim.`);
    if (F > 0 && !faults.length) unexplained = F;
    faultless = F === 0;
  }
  if (!say.length || (say.length === 1 && ordered > 1)) {
    const no = [has('ci-nolpn') && 'its LPN label', has('ci-notrack') && 'a tracking slip'].filter(Boolean);
    if (no.length) say.push(`The return arrived without ${no.join(' or ')}.`);
  }
  if (!allGone && !faultless && (has('ci-damaged') || has('ci-missing') || has('ci-wrong')))
    say.push(`This is not the condition in which ${ordered === 1 || claimQty === 1 ? 'it was' : 'they were'} sent to Amazon.`);
  msg += `\nIssue\n${say.join(' ')}`;

  msg += `\n\nRequest\n`;
  if (_ok && _ok.cog) {
    // _ok.cog is the TOTAL submitted (units x per-unit), so it must be divided
    // back out before it can be called a per-unit price — this line goes to Amazon.
    const _okPer = +( (_ok.cog || 0) / (_ok.units || 1) ).toFixed(2);
    msg += `A sourcing cost of ${fmtMoney(_okPer)} per unit was approved${_ok.date ? ` on ${fmtDate(_ok.date)}` : ''} in the Manage Your Product Cost tool.\n`;
  }
  const onlyGone = !allGone && ordered > 1 && arrived !== null && claimQty === ordered - arrived;
  msg += ordered === 1 ? 'I request full reimbursement for this unit.'
       : claimQty === null ? 'I request reimbursement for [how many?] units.'
       : onlyGone ? `I request reimbursement for the ${claimQty} missing unit${claimQty===1?'':'s'}.`
       : claimQty === ordered ? `I request reimbursement for ${ordered === 2 ? 'both' : `all ${ordered}`} units.`
       : `I request reimbursement for ${units(claimQty)}.`;

  // Only said when photos really are going with it.
  if (!allGone && (document.getElementById('cg-photos')||{}).checked) msg += `\n\nPhotos of the return are attached to this case.`;
  msg += `\n\nThank you for your assistance.`;

  // Reasons the message must not be copied yet, in plain words.
  const stop = [];
  if (ordered > 1 && claimQty === null) stop.push(`The app does not know how many of the ${ordered} units you are claiming for.\n\nPut the number in \u201cHow many are you claiming for?\u201d, then copy.`);
  else if (claimQty !== null && (claimQty > ordered || claimQty < 1 || !Number.isInteger(claimQty))) stop.push(`The message claims for ${claimQty} but ${ordered} ${ordered===1?'was':'were'} on the removal.\n\nCheck the numbers, then copy.`);
  if (arrived !== null && (arrived > ordered || arrived < 0)) stop.push(`${arrived} arrived, but only ${ordered} on the removal. Check the numbers, then copy.`);
  if (claimQty !== null && arrived !== null && arrived < ordered && claimQty < ordered - arrived) stop.push(`${ordered - arrived} did not arrive but the message only claims for ${claimQty}. Check the numbers, then copy.`);
  if (unexplained) stop.push(`The message claims for ${claimQty} but does not say what is wrong with ${unexplained} of them.\n\nTick what is wrong, or change the number, then copy.`);
  if (ordered === 1 && has('ci-wrong') && has('ci-missing')) stop.push('It is ticked as a wrong item AND as missing something. Only one of those can be true of one unit: untick one, then copy.');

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
  CG_CURRENT = { name, oid: oid||'', shipid: shipid||'', gate, stop, issues, quote, message: msg };
  const cgSt = document.getElementById('cg-stop');
  if (cgSt) { cgSt.style.display = stop.length ? '' : 'none'; cgSt.textContent = stop.length ? stop[0].split('\n')[0] : ''; }
  cgSarahPanel();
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
  if (!anyIssue) { document.getElementById('cg-out').style.display='none';
    if (!CG_EDITED) { const b = document.getElementById('cg-msg'); if (b) b.value = ''; CG_CURRENT = null; }   // nothing stale left behind
    return; }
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

// One entry per case, holding the words that were really in the box, not the app's
// own version of them. Copying writes it; the case ID completes the same entry.
function logCaseMessage(removalId, copied) {
  const box = document.getElementById('cg-msg');
  const text = (box && box.value) || (CG_CURRENT && CG_CURRENT.message) || '';
  const last = [...CASE_LOG].reverse().find(e => e && String(e.removalId||'') === String(removalId||'') && !e.caseId);
  const now = new Date().toISOString();
  if (last && (last.message === text || Date.now() - new Date(last.ts) < 36e5)) {
    if (copied === true && !last.copied) { last.copied = true; last.up = now; saveCaseLog(); }
    if (last.message !== text) { last.message = text; last.issues = CG_CURRENT.issues; last.quote = CG_CURRENT.quote || ''; last.up = now;
      if (CG_GENERATED && CG_GENERATED !== text) last.draft = CG_GENERATED; else delete last.draft;
      saveCaseLog(); }
    return last;
  }
  const e = { id: Date.now(), ts: now, up: now, removalId, removalName: CG_CURRENT.name, removalOid: CG_CURRENT.oid,
    issues: CG_CURRENT.issues, quote: CG_CURRENT.quote || '', message: text, copied: copied === true };
  if (CG_GENERATED && CG_GENERATED !== text) e.draft = CG_GENERATED;
  CASE_LOG.push(e); saveCaseLog(); updateBadges();
  return e;
}
// Called from caseIdLanded, the one door every case ID comes through, so a case
// typed straight onto a claim card is logged as well.
function logCaseRaised(r, caseId) {
  if (!r || !caseId) return;
  if (CASE_LOG.some(e => e && String(e.caseId||'') === String(caseId) && String(e.removalId) === String(r.id))) return;
  const now = new Date().toISOString();
  const onPage = CG_CURRENT && String((document.getElementById('cg-removal')||{}).value||'') === String(r.id)
    && (CURRENT_PAGE === 'case' || (CG_AWAIT && String(CG_AWAIT.id) === String(r.id)));
  let e = onPage ? logCaseMessage(r.id)
    : [...CASE_LOG].reverse().find(x => x && String(x.removalId||'') === String(r.id) && !x.caseId && Date.now() - new Date(x.ts) < 14*864e5);
  if (!e) {
    e = { id: Date.now(), ts: now, removalId: r.id, removalName: r.name || '', removalOid: r.oid || '', issues: [], quote: evidenceNote(r),
      message: 'The case ID was added straight to the claim, so the wording sent to Amazon was not kept here.', noText: true, viaId: true };
    CASE_LOG.push(e);
  }
  e.caseId = String(caseId); e.raised = now; e.up = now;
  saveCaseLog(); updateBadges();
}
function unlogCase(r, caseId) {      // Undo
  const e = CASE_LOG.find(x => x && String(x.caseId||'') === String(caseId) && String(x.removalId) === String(r.id));
  if (!e) return;
  if (e.viaId) return dropCaseLogEntry(e);
  delete e.caseId; delete e.raised; e.caseId = null; e.up = new Date().toISOString();
  saveCaseLog();
}

function copyCase() {
  if (CG_CURRENT && CG_CURRENT.gate) {
    appDialog('This claim has no Removal Order ID and no Shipment ID — Amazon cannot locate the removal without one.\n\nAdd the Removal Order ID above (it saves back to the claim), then copy.',
      { tone:'need', title:'Add the removal ID first' });
    return;
  }
  // Her own edits win: if she has rewritten the message, the number may be in it.
  if (CG_CURRENT && CG_CURRENT.stop && CG_CURRENT.stop.length && !CG_EDITED) {
    appDialog(CG_CURRENT.stop[0], { tone:'need', title:'Check the numbers first' });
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
      logCaseMessage((document.getElementById('cg-removal')||{}).value || null, copied);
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
    unlogCase(r, caseId);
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
        unlogCase(r, id);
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

