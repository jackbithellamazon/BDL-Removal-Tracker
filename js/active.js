// NAVIGATION --
function navToCard(id) {
  const r = DB.find(x=>x.id===id);
  if (!r) return;
  if (REIMB_STATUSES.includes(r.status)) {
    REIMB_FILTER = 'all';
    setTimeout(()=>{
      // A search term left in the box hides every non-matching card with
      // display:none, and a hidden card cannot be scrolled to — the page would
      // change and nothing else would happen at all.
      const sb = document.getElementById('search-reimb');
      if (sb && sb.value) sb.value = '';
      navTo('reimb');
      // navTo -> renderPage -> renderReimb is synchronous, so the card already
      // exists. Two frames though before touching scroll: #page-reimb only just
      // flipped from display:none and its layout is not settled, so a scroll
      // measured in the same tick starts from stale offsets.
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const card = document.querySelector(`[data-id="${id}"]`);
        if (!card) return;
        document.querySelectorAll('.rc-landed').forEach(c=>c.classList.remove('rc-landed'));
        const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion:reduce)').matches;
        card.scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block:'center'});
        card.classList.add('rc-landed');
        setTimeout(()=>card.classList.remove('rc-landed'), 2200);
      }));
    }, 0);
  } else if (ACTIVE_STATUSES.includes(r.status)) {
    navTo('active');
  } else {
    openDetail(id);
  }
}

function navTo(page) {
  CURRENT_PAGE = page;
  const pages = ['overview','active','reimb','case','hist','caselog','pdf','auditlog','settings'];
  pages.forEach(p => {
    // Overview is a flex column so its sections can be re-ordered (queue before tiles)
    document.getElementById(`page-${p}`).style.display = p===page ? (p==='overview'?'flex':'block') : 'none';
    document.getElementById(`nav-${p}`)?.classList.toggle('active', p===page);
  });
  const titles = {
    overview:['Overview','Your removals at a glance'],
    active:['Active Removals','In transit and arrived at BDL'],
    reimb:['Reimbursements','Case tracking, MSC status, claim updates'],
    case:['Case Generator','Build and copy Amazon Seller Support message'],
    hist:['History','Reimbursed, sent back out, written off'],
    caselog:['Case Log','Every generated case message -- review and improve'],
    pdf:['PDF Builder','Bundle Discord photos into one PDF for Seller Central'],
    auditlog:['Audit Log','Every status change across all removals — full history'],
    settings:['Settings','Deadlines, timings, data and appearance']
  };
  navMore(false);
  const t = titles[page];
  document.getElementById('page-title').textContent = t[0];
  document.getElementById('page-sub').textContent = t[1];
  renderPage(page);
  if (page === 'active') setTimeout(readyToScan, 0);
}

function renderPage(page) {
  if (page==='overview') renderOverview();
  if (page==='active')   renderActive();
  if (page==='reimb')    renderReimb();
  if (page==='hist')     renderHist();
  if (page==='case')   { loadCaseDropdown(); renderCgAwait(); }   // an unfinished case ID survives leaving the page
  if (page==='caselog')  renderCaseLog();
  if (page==='pdf')      loadPdfDropdown();
  if (page==='auditlog') renderAuditLog();
  if (page==='settings') renderSettings();
  updateBadges();
}

function updateBadges() {
  document.getElementById('nb-active').textContent = DB.filter(r=>ACTIVE_STATUSES.includes(r.status)).length;
  const reimbCount = DB.filter(r=>REIMB_STATUSES.includes(r.status)).length;
  document.getElementById('nb-reimb').textContent  = reimbCount;
  document.getElementById('nb-hist').textContent   = DB.filter(r=>HIST_STATUSES.includes(r.status)).length;
  const nbLog = document.getElementById('nb-caselog');
  if(nbLog) nbLog.textContent = CASE_LOG.length;
  const today = new Date().toISOString().split('T')[0];
  const overdue = DB.filter(r=>r.reupdate&&r.reupdate<=today&&!HIST_STATUSES.includes(r.status)).length;
  const alertDot = document.getElementById('reimb-alert');
  if(alertDot) alertDot.style.display = (reimbCount > 0 && overdue > 0) ? 'inline-block' : 'none';
}

// ACTIVE PAGE --
function renderActive() {
  // Say plainly what this page is and whose it is. Sarah went looking here for
  // claims she could not find in Reimbursements and checked two in to reach
  // them — including one that had not arrived, which would have told us we were
  // holding a box we have never seen.
  const purpose = document.getElementById('active-purpose');
  if (purpose) {
    purpose.innerHTML = whoAmI() === 'sarah'
      ? `<div class="act-note sarah">
           <b>These have not arrived at BDL yet.</b>
           Add removals here, and log the MSC when you do. Jack checks each box in when it physically turns up \u2014 that is what moves it to Reimbursements and puts it on your list. Nothing here needs anything else from you.
         </div>`
      : `<div class="act-note">
           <b>Removals on their way, or arrived and waiting on you.</b>
           Check a box in when it is in front of you \u2014 that is what starts the claim clock and hands it to Sarah.
         </div>`;
  }
  // Preserve search value before rebuilding DOM
  const searchEl = document.getElementById('search-active');
  const currentSearch = searchEl ? searchEl.value : '';

  const active = DB.filter(r => ACTIVE_STATUSES.includes(r.status));
  const today = new Date().toISOString().split('T')[0];

  // By how long ago it shipped, which is what decides whether to go looking for it.
  const shipAge = r => { const on = shippedOn(r); return on ? daysSince(on) : null; };
  const filterDefs = [{v:'all',l:'All active',f:()=>true}, ...(SF_LINES.length ? [
    {v:'coming',l:'On the way',f:r=>shipAge(r)!==null&&shipAge(r)<LATE_DAYS},
    {v:'late',l:'Late, find these',f:r=>shipAge(r)>=LATE_DAYS&&shipAge(r)<=NEW_DAYS},
    {v:'old',l:`Over ${NEW_DAYS} days`,f:r=>shipAge(r)>NEW_DAYS},
    {v:'noship',l:'No ship date',f:r=>shipAge(r)===null}] : ACTIVE_STATUSES.map(s=>({v:s,l:SL[s],f:r=>r.status===s})))];
  if (!filterDefs.some(f=>f.v===ACTIVE_FILTER)) ACTIVE_FILTER = 'all';
  document.getElementById('filter-row').innerHTML = filterDefs.map(f=>
    `<button class="chip${ACTIVE_FILTER===f.v?' on':''}" onclick="setActiveFilter('${f.v}')">${f.l}<span class="chip-n">${active.filter(f.f).length}</span></button>`
  ).join('');
  paintNew(); paintParcels();

  let rows = active.filter(filterDefs.find(f=>f.v===ACTIVE_FILTER).f);
  
  // Sort by date based on ACTIVE_SORT_DESC flag
  rows.sort((a, b) => {
    const dateA = new Date(a.dsub || '9999-12-31');
    const dateB = new Date(b.dsub || '9999-12-31');
    return ACTIVE_SORT_DESC ? dateB - dateA : dateA - dateB;
  });
  
  // Table shows numeric day/month on top with the month name wrapped underneath
  // (full date incl. year lives in the Details popup)
  const formatDate = (dateStr, isOld) => {
    if (!dateStr) return '<span style="color:var(--text3)">--</span>';
    const d = new Date(dateStr + 'T00:00:00');
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const monthName = d.toLocaleString('en-GB', { month: 'long' });
    const col = isOld ? ' style="color:var(--red)"' : '';
    return `<div class="ad-date"${col}><span class="ad-dm">${dd}/${mm}</span><span class="ad-mo"${col}>${monthName}</span></div>`;
  };
  // "Already reimbursed?" — a per-row flag for the rare case where Amazon paid
  // out before the stock was returned. Click to toggle.
  const reimbCell = (r) => {
    const on = !!r.already_reimbursed;
    return `<span class="yn ${on?'yn-yes':'yn-no'}" style="cursor:pointer" title="Was this already reimbursed before the removal? Click to toggle." onclick="event.stopPropagation();toggleAlreadyReimb('${r.id}',event)">${on?'Yes':'No'}</span>`;
  };
  // Red RET SKU under the SKU. When one can't be built, say why instead of
  // rendering an empty gap (previously it looked like the RET SKU was missing).
  const retSkuCell = (r) => {
    if (!r.sku) return '';
    const ret = generateRetSku(r.sku);
    if (ret) return `<div style="font-family:var(--mono);font-size:10px;color:var(--red);cursor:pointer;margin-top:2px;font-weight:600" onclick="event.stopPropagation();copyText('${ret}')" title="Click to copy RET SKU">${ret}</div>`;
    const isRet = /_Ret(_|$)/i.test(r.sku);
    const msg = isRet ? 'already a RET SKU' : 'no RET — check SKU format';
    return `<div style="font-size:9.5px;color:var(--text2);margin-top:2px;font-style:italic" title="${isRet?'This SKU is already a return SKU, so there is nothing to generate.':'Expected format: Channel_BuyCost_Date_SellPrice_Source_Qty'}">${msg}</div>`;
  };
  // Quick audit notes — writes to `mscnotes`, the same field shown as "General notes"
  // in the Details modal, so nothing new is needed in the Supabase schema.
  const noteCell = (r) => {
    const v = (r.mscnotes||'').replace(/"/g,'&quot;');
    // The evidence code sits here rather than in its own column: this is the
    // cell Jack's eye is already on while working down the arrivals, and it is
    // the number he has to carry to his phone.
    const code = r.rmv_code
      ? `<div class="ar-code" onclick="event.stopPropagation();copyText('${r.rmv_code}');flashSaved('${r.rmv_code} copied')" title="Evidence code \u2014 click to copy, then put it at the top of your Discord post">${r.rmv_code}</div>`
      : '';
    return code + `<input class="note-inp${v?' has':''}" value="${v}" placeholder="+ note"
      title="${v?v.replace(/"/g,'&quot;'):'Add an audit note (e.g. arrived / not arrived)'}"
      onclick="event.stopPropagation()"
      onchange="upd('${r.id}','mscnotes',this.value);this.classList.toggle('has',!!this.value.trim());this.title=this.value||'Add an audit note'">`;
  };
  
  const dateColor = (dateStr) => {
    return 'var(--text)'; // White text
  };
  
  const lpn4 = lpn => { if(!lpn) return '<em style="color:var(--text3);font-size:11px">--</em>'; const m=lpn.match(/\d+/g); if(!m) return lpn; const digits=m.join(''); return `<span title="${lpn}" style="cursor:help;font-family:var(--mono);font-size:11px">${digits.slice(-4)}</span>`; };
  const statusBadge = r => {
    const s = STATUS_LIST.find(x=>x.v===r.status);
    return `<span class="sbadge sb-${r.status}">${s?.l||r.status}</span>${mscChip(r)}`;
  };
  // The claim runs on its own clock now that the MSC goes in before the box
  // arrives, so the Active row has to show both.
  function mscChip(r) {
    const att = r.msc_attempts || [];
    if (!att.length) return '';
    const last = att[att.length-1];
    const w = mscWaitState(r);
    let txt, col;
    if (w && !w.ready)       { txt = `MSC wait ${w.daysLeft}d`;  col = 'var(--c-blue)'; }
    else if (w && w.ready)   { txt = `MSC #${w.nextNo} due`;     col = 'var(--c-amber)'; }
    else if (last.outcome==='approved')          { txt = 'MSC approved'; col = 'var(--c-green)'; }
    else if (last.outcome==='approved-reduced')  { txt = 'MSC reduced';  col = 'var(--c-amber)'; }
    else if (last.outcome==='review'||last.outcome==='pending') {
      const d = daysApart(last.date, new Date().toISOString().slice(0,10));
      const sla = SETTINGS.mscResultDays || 5;
      const late = d !== null && d >= sla;
      txt = late ? `MSC overdue by ${d-sla}d`
          : d === null ? 'MSC with Amazon'
          : d === 0 ? 'MSC sent today'
          : `MSC result in ${sla-d}d`;
      col = late ? 'var(--c-amber)' : 'var(--c-cyan)';
    } else { txt = `MSC \u00d7${att.length}`; col = 'var(--text3)'; }
    return `<span class="msc-chip" title="Attempt ${att.length}${last.date?' submitted '+fmtDate(last.date):''} \u2014 the claim clock runs whether or not the box has landed" style="--mc:${col}">${txt}</span>`;
  }
  document.getElementById('tbl-body').innerHTML = rows.length ? rows.map(r=>{
    const daysOld = daysApart(r.dsub||'2099-01-01', new Date().toISOString().slice(0,10));
    const isOld = daysOld > 60;
    const stc = r.status==='arrived' ? 'var(--amber)' : 'var(--blue)';
    const stb = r.status==='arrived' ? 'var(--amber-bg)' : 'var(--blue-bg)';
    const spine = isOld ? 'var(--red)' : stc;
    // Full searchable text — the visible product name is truncated to 30 chars, so
    // searching the rendered DOM text missed matches later in long names (e.g. "Lavarion").
    const searchBlob = [r.name, r.asin, r.fnsku, r.sku, r.oid, r.reason, r.lpn, SL[r.status], r.mscnotes, ...codeAliases(r.rmv_code)]
      .filter(Boolean).join(' ').toLowerCase().replace(/"/g,'&quot;');
    const _d60 = deadline60(r);
    const expired = _d60 !== null && _d60 <= 0;
    return `<tr data-id="${r.id}" class="ar-row${isOld?' ar-old':''}${expired?' ar-expired':''}" data-search="${searchBlob}"
      onclick="if(!event.target.closest('button,a,input,select,textarea,label')) openDetail('${r.id}')" style="cursor:pointer">
    <td style="box-shadow:inset 3px 0 0 ${spine}">${formatDate(r.dsub, isOld)}</td>
    <td>
      <div class="ar-name" style="color:${isOld?'var(--red)':'var(--blue)'}" onclick="openDetail('${r.id}')" title="${esc(r.name||'')}">${esc(r.name||'')}</div>
      <div class="ar-sub">${r.src==='amazon'?'Amazon auto':'Seller-initiated'}</div>${sfLineHtml(r)}<div class="ar-trk">${trackLinks(r)}</div>
    </td>
    <td style="max-width:130px">${r.reason?reasonPill(r.reason):'<span style="color:var(--text3)">--</span>'}</td>
    <td style="font-weight:600;color:var(--cyan);text-align:center">${r.qord||'--'}</td>
    <td style="font-family:var(--mono);font-size:11px;color:var(--text2);cursor:pointer" onclick="event.stopPropagation();copyText('${r.asin}')" title="Click to copy">${r.asin}</td>
    <td style="font-family:var(--mono);font-size:11px;color:var(--text2)">${r.fnsku||'--'}</td>
    <td>
      <div style="font-family:var(--mono);font-size:11px;color:var(--text2);cursor:pointer" onclick="event.stopPropagation();copyText('${r.sku}')" title="Click to copy">${r.sku||'--'}</div>
      ${retSkuCell(r)}
    </td>
    <td style="font-family:var(--mono);font-size:11px">${r.oid?`<a href="https://sellercentral.amazon.co.uk/recoveryui/removal-order/detail?sourceRemovalOrderId=${r.oid}" target="_blank" style="color:var(--blue);text-decoration:none">${r.oid} ↗</a>`:'--'}</td>
    <td>${(()=>{const c=cogVal(r);const fromSku=!(r.cog>0)&&c>0;return c>0?`<span style="font-weight:600;color:var(--amber)"${fromSku?' title="Auto-derived from SKU"':''}>${fmtMoney(c)}</span>`:`<span style="color:var(--text3)">--</span>`;})()}</td>
    <td>
      <div style="display:inline-flex;align-items:center;gap:7px">
        <span class="st-dot" style="background:${isOld?'var(--red)':stc}"></span>
        <select class="status-sel" onchange="changeStatus('${r.id}',this.value,'active')" onclick="event.stopPropagation()" style="color:${stc};background:${stb}">
          ${STATUS_LIST.filter(s=>ACTIVE_STATUSES.includes(s.v)||s.v===r.status).map(s=>`<option value="${s.v}"${r.status===s.v?' selected':''}>${s.l}</option>`).join('')}
        </select>
      </div>
      ${mscChip(r)}
    </td>
    <td>${deadlineCell(r)}${amazonDayHtml(r)}</td>
    <td>${noteCell(r)}</td>
    <td>
      <div style="display:flex;gap:4px">
        <button class="btn btn-sm" onclick="openDetail('${r.id}')">Details</button>
        <button class="btn btn-sm btn-green" ${canCheckIn()?'':'title="Jack\u2019s job normally — you\u2019ll be asked whether he told you to"'} onclick="openCheckin('${r.id}')">Check in</button>
      </div>
    </td>
  </tr>`;
  }).join('') : `<tr class="empty-row"><td colspan="13">No removals in this status</td></tr>`;

  // Restore search value and re-apply filter if user was searching
  if (currentSearch) {
    const el = document.getElementById('search-active');
    if (el) { el.value = currentSearch; filterActiveTable(); }
  }
}

function setActiveFilter(f) { ACTIVE_FILTER = f; renderActive(); }

function toggleDateSort() {
  ACTIVE_SORT_DESC = !ACTIVE_SORT_DESC;
  document.getElementById('sort-indicator').textContent = ACTIVE_SORT_DESC ? '↓' : '↑';
  renderActive();
}

