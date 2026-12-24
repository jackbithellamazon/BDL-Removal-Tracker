// MODAL UTILS --
function closeModal(id) { document.getElementById(id).classList.add('h'); }
function closeBg(e, id) { if (e.target===document.getElementById(id)) closeModal(id); }

// Every route a case ID can arrive by funnels through here. It deduplicates —
// the same ID logged twice through different doors is ONE case — and it moves
// the claim to Case opened, because an ID existing IS the case being open.
// Nobody should have to tell the app a second time.
// An Amazon case ID is a plain number, around 10-13 digits. Anything with
// spaces, letters or real length is the case message pasted by mistake.
function caseIdProblem(v) {
  const c = String(v == null ? '' : v).trim();
  if (!c) return null;
  if (/\s/.test(c) || c.length > 24)
    return 'That looks like the case MESSAGE, not the case ID.\n\nThe case ID is the number Amazon gives you once the case exists \u2014 about 11 digits, like 13187139462. You will find it at the top of the case in Seller Central, or in their confirmation email.\n\nPaste the message into Amazon, then come back for the number.';
  const digits = c.replace(/[^0-9]/g, '');
  if (!/^[0-9][0-9\-]*$/.test(c) || digits.length < 8 || digits.length > 14)
    return `\u201c${c}\u201d does not look like an Amazon case ID.\n\nIt should be a number of about 11 digits, like 13187139462 \u2014 this one has ${digits.length} digit${digits.length===1?'':'s'}. Check you have copied the case ID and not the removal order or the shipment ID.`;
  return null;
}

function caseIdLanded(r, caseId, extra, opts) {
  const _bad = caseIdProblem(caseId);
  if (_bad) {
    appDialog(_bad, { tone:'stop', title:'That is not the case ID', ok:'Got it' });
    if (typeof track === 'function') track('case_id_rejected', { len: String(caseId||'').length });
    return false;
  }
  const c = String(caseId || '').trim();
  if (!r || !c) return false;
  opts = opts || {};
  // Cases come AFTER the MSC answer. An ID arriving while the MSC is still
  // unanswered is usually a mix-up — so it asks, explains, and lets the VA
  // overrule. Never a silent jump, never a hard block.
  const _at = (r.msc_attempts || []).filter(a => a && a.outcome);
  const _lt = _at.length ? _at[_at.length - 1] : null;
  const _mscAnswered = _lt && (_lt.outcome === 'approved' || _lt.outcome === 'approved-reduced');
  if (!opts.force && !_mscAnswered && ['checkdiscord','mscsubmit','mscreview'].includes(r.status)) {
    appDialog(`The MSC on this claim has not been answered yet${_lt ? ` \u2014 attempt ${_lt.num || _at.length} is ${_lt.outcome === 'needsdoc' ? 'waiting on the invoice' : 'still with Amazon'}` : ' \u2014 no MSC result is logged'}. Cases normally come after the MSC is agreed.\n\nSave case ${c} anyway? The claim will move to Case opened.`, {
      tone:'ask', title:'Case before the MSC answer?', ok:'Save it anyway', cancel:'Cancel',
      onClose: yes => { if (yes) caseIdLanded(r, caseId, extra, { ...opts, force: true }); }
    });
    return false;
  }
  if (!r.cases) r.cases = [];
  const e = extra || {};
  const existing = r.cases.find(x => x && String(x.id).trim() === c);
  if (existing) {
    // Same case, second door — update, never duplicate.
    if (e.outcome) existing.outcome = e.outcome;
    if (e.note) existing.note = ((existing.note||'') + (existing.note?' \u00b7 ':'') + e.note).slice(0,500);
    if (e.type) existing.type = existing.type || e.type;
  } else {
    // A blank entry waiting for its ID takes this one; otherwise it is new.
    const blank = r.cases.find(x => x && !String(x.id||'').trim());
    if (blank) { blank.id = c; if (e.outcome) blank.outcome = e.outcome; if (e.note) blank.note = e.note; if (e.type) blank.type = e.type; }
    else r.cases.push({ id: c, date: e.date || new Date().toISOString().split('T')[0],
                        type: e.type || 'case', outcome: e.outcome || 'review', note: e.note || '' });
  }
  const updates = { cases: r.cases };
  // The flip. A claim with a live case is at Case opened, not still queuing to open one.
  const PRE_CASE = ['checkdiscord','mscsubmit','mscreview','mscapproved','mscreduced'];
  if (PRE_CASE.includes(r.status)) {
    const ts = new Date().toISOString();
    if (!r.status_log) r.status_log = [];
    r.status_log.push(`${ts} | ${r.status} \u2192 caseopen (case ${c} opened)`);
    r.status = 'caseopen'; r.status_changed_at = ts;
    updates.status = 'caseopen'; updates.status_changed_at = ts; updates.status_log = r.status_log;
    flashSaved(`Case ${c} logged \u2014 moved to Case opened`);
  }
  if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, updates);
  renderPage(CURRENT_PAGE); renderReimb();
  if (opts.onSaved) { try { opts.onSaved(); } catch(e){} }
  return true;
}

function saveCaseId(removalId, caseIdValue) {
  const r = DB.find(x => x.id === removalId);
  if (!r) return;
  // On a rejection the box still holds the pasted essay — put the card back the
  // way it was so nothing looks half-saved.
  if (!caseIdLanded(r, caseIdValue) && caseIdProblem(caseIdValue)) renderPage(CURRENT_PAGE);
}

// Returns a promise of true/false. execCommand first: no permission prompt, and
// it is the only thing that works on a file:// page.
function copyToClipboard(text) {
  const str = String(text == null ? '' : text);
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    const sel = document.getSelection();
    const prev = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    ta.select();
    ta.setSelectionRange(0, str.length);
    const ok = document.execCommand('copy');
    ta.remove();
    if (prev && sel) { sel.removeAllRanges(); sel.addRange(prev); }
    if (ok) return Promise.resolve(true);
  } catch (e) { /* fall through */ }
  if (navigator.clipboard && navigator.clipboard.writeText)
    return navigator.clipboard.writeText(str).then(()=>true).catch(()=>false);
  return Promise.resolve(false);
}

function copyText(text, btn) {
  copyToClipboard(text).then(ok=>{
    if (!ok && btn) { btn.textContent = 'select it'; setTimeout(()=>{ btn.textContent = '\u29c9'; }, 1500); return; }
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = '✓';
      btn.style.color = 'var(--green)';
      btn.style.borderColor = 'var(--green)';
      setTimeout(()=>{ btn.textContent = orig; btn.style.color = ''; btn.style.borderColor = ''; }, 1200);
    } else {
      const el = document.createElement('div');
      el.className = 'copy-flash';
      el.textContent = 'Copied: ' + text;
      document.body.appendChild(el);
      setTimeout(()=>el.remove(), 1800);
    }
  });
}

function generateRetSku(sku) {
  if (!sku) return '';
  
  // Pattern: [Channel]_[BuyCost]_[DATE-4digits]_[SellPrice]_[Source]_[Qty]
  // RET SKU: [Channel]_[BuyCost]_[SellPrice]_[Source]_01_Ret
  
  // Already a return SKU — nothing to generate
  if (/_Ret(_|$)/i.test(sku)) return '';

  const parts = sku.split('_');
  if (parts.length < 5) return ''; // Not enough segments to work with

  // Date segment is normally DDMM (4 digits) but real SKUs also carry 5- and
  // 6-digit variants (e.g. 23066, 080626). Accept 4–6 digits — it's dropped anyway.
  if (!/^\d{4,6}$/.test(parts[2])) return ''; // 3rd segment isn't a date

  // General rule: drop the date segment and the trailing quantity, keep everything
  // else in order, then append the return quantity. This covers the standard
  // 6-part SKU and the shorter 5-part variants that omit the sell price or source.
  const kept = parts.slice(0, 2).concat(parts.slice(3, parts.length - 1));
  return kept.join('_') + '_01_Ret';
}

// SEARCH & FILTER FUNCTIONS
function filterActiveTable() {
  const query = document.getElementById('search-active').value.toLowerCase().trim();
  const rows = document.querySelectorAll('#tbl-body tr');

  rows.forEach(row => {
    // Match against the row's full data (data-search), falling back to visible text.
    // The product name is truncated on screen, so DOM text alone misses later words.
    const hay = row.getAttribute('data-search') || row.textContent.toLowerCase();
    row.style.display = hay.includes(query) ? '' : 'none';
  });
}

function filterReimbCards() {
  const query = document.getElementById('search-reimb').value.toLowerCase().trim();
  const cards = document.querySelectorAll('#reimb-cards > div');
  let shown = 0;
  cards.forEach(card => {
    // data-search carries the record's own fields, including the ones rendered
    // into inputs. textContent stays as a fallback for anything without it.
    const hay = card.getAttribute('data-search') || card.textContent.toLowerCase();
    const match = !query || hay.includes(query);
    card.style.display = match ? '' : 'none';
    if (match) shown++;
  });
  const note = document.getElementById('reimb-search-note');
  if (note) note.textContent = query ? `${shown} of ${cards.length} shown` : '';
}

