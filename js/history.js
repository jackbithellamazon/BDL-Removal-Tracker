// HISTORY PAGE — rebuilt
let HIST_FILTER  = 'month';     // period: all | month | lastmonth | 30 | 60 | custom (default = this month)
let HIST_SORT    = 'newest';    // newest | oldest | plhigh | pllow
let HIST_BASIS   = 'outcome';   // which date drives period + grouping: outcome | reimb | removal
let HIST_GROUP   = 'outcome';   // outcome | month
let HIST_OUTCOME = 'all';       // all | reimbursed | sentnew | sentused | other
let HIST_QUALITY = 'all';       // all | below | above  (table sub-filter from insight cards)
let HIST_REASON  = 'all';       // all | <reason label> (table sub-filter from insight cards)
let HIST_MONTH   = '';          // 'YYYY-MM' when a specific month is picked from the dropdown
let HIST_COL     = null;        // {key,dir} when a column header is used to sort          // 'YYYY-MM' when a specific month is picked from the dropdown
let HIST_VIEW    = [];          // the rows currently on screen — what Export writes out

function setHistFilter(f){ HIST_FILTER=f; HIST_MONTH=''; HIST_QUALITY='all'; HIST_REASON='all'; renderHist(); }
function setHistMonth(v){
  HIST_MONTH = v || '';
  if(HIST_MONTH){ HIST_FILTER='pickmonth'; }
  else if(HIST_FILTER==='pickmonth'){ HIST_FILTER='month'; }
  HIST_QUALITY='all'; HIST_REASON='all';
  renderHist();
}
function setHistBasis(b){ HIST_BASIS=b; renderHist(); }
function setHistGroup(g){ HIST_GROUP=g; renderHist(); }
function setHistSort(mode){ HIST_SORT=mode; HIST_COL=null; renderHist(); }
// Click a column header to sort by it; click again to flip direction.
function setHistCol(key){
  HIST_COL = (HIST_COL && HIST_COL.key===key)
    ? {key, dir: HIST_COL.dir==='asc' ? 'desc' : 'asc'}
    : {key, dir:'asc'};
  renderHist();
}
function histColValue(r,key){
  switch(key){
    case 'dsub':    return r.dsub||'';
    case 'd2':      return (r.status==='reimbursed'?r.dreim:histClosedDate(r))||'';
    case 'name':    return (r.name||'').toLowerCase();
    case 'asin':    return (r.asin||'').toLowerCase();
    case 'sku':     return (r.sku||'').toLowerCase();
    case 'oid':     return (r.oid||'').toLowerCase();
    case 'reimbid': return (r.reimbid||'').toLowerCase();
    // sort by what the column actually displays, so the order always looks right
    case 'cog':     return cogVal(r)*qtyOf(r);
    case 'ramt':    return Number(r.ramt||0);
    case 'qord':    return qtyOf(r);
    case 'net':     return r.status==='reimbursed' ? Number(r.ramt||0)-cogVal(r)*qtyOf(r) : -Infinity;
    default:        return '';
  }
}
function histColSort(rows){
  if(!HIST_COL) return rows;
  const {key,dir}=HIST_COL, m = dir==='asc'?1:-1;
  return rows.slice().sort((a,b)=>{
    const x=histColValue(a,key), y=histColValue(b,key);
    if(typeof x==='number'&&typeof y==='number') return (x-y)*m;
    return String(x).localeCompare(String(y))*m;
  });
}
function histTh(key,label,extra){
  const on = HIST_COL && HIST_COL.key===key;
  const arrow = on ? (HIST_COL.dir==='asc'?'▲':'▼') : '';
  return `<th class="${extra||''} h-sortable${on?' on':''}" onclick="setHistCol('${key}')" title="Sort by ${label}">${label}<span class="h-sortarrow">${arrow}</span></th>`;
}
function histPL(r){ return r.status==='reimbursed' ? (Number(r.ramt||0) - cogVal(r)) : null; }
function setHistOutcome(o){ HIST_OUTCOME=o; HIST_QUALITY='all'; HIST_REASON='all'; renderHist(); }
function setHistQuality(qv){ HIST_QUALITY = (HIST_QUALITY===qv?'all':qv); HIST_REASON='all'; renderHist(); scrollToHistTable(); }
function setHistReason(rv){ HIST_REASON = (HIST_REASON===rv?'all':rv); HIST_QUALITY='all'; renderHist(); scrollToHistTable(); }
function scrollToHistTable(){ setTimeout(()=>{ const b=document.getElementById('hist-body'); if(b) b.scrollIntoView({behavior:'smooth',block:'start'}); }, 40); }
function syncSeg(id, activeIdx){ const el=document.getElementById(id); if(!el) return; [...el.children].forEach((b,i)=>b.classList.toggle('on', i===activeIdx)); }

// Date that drives the period filter + month grouping.
//  outcome = when this removal was actually finished (reimbursed items use the
//            reimbursement date; sent-back / N/A items use when they were closed).
//            Without this, sent-back items only had a removal date — often a
//            previous month — so they vanished from "this month" views.
//  reimb   = strictly the reimbursement date (blank for anything never reimbursed)
//  removal = the original removal date
function histClosedDate(r){
  const s = r.status_changed_at ? String(r.status_changed_at).slice(0,10) : '';
  return s || r.checking_date || r.darr || '';
}
function histBasisDate(r){
  if(HIST_BASIS==='reimb')   return r.dreim || '';
  if(HIST_BASIS==='removal') return r.dsub || '';
  // outcome
  if(r.status==='reimbursed') return r.dreim || histClosedDate(r) || r.dsub || '';
  return histClosedDate(r) || r.dsub || '';
}
function histBasisLabel(){
  return HIST_BASIS==='reimb' ? 'reimbursed date' : HIST_BASIS==='removal' ? 'removal date' : 'outcome date';
}
function histOutcome(status){
  if(status==='reimbursed')       return {key:'reimbursed',       label:'Reimbursed',        color:'var(--green)'};
  if(status==='alreadyreimbursed')return {key:'alreadyreimbursed',label:'Already reimbursed', color:'var(--purple)'};
  if(status==='sentnew')          return {key:'sentnew',          label:'Sent back as New',  color:'var(--cyan)'};
  if(status==='sentused')         return {key:'sentused',         label:'Sent back as Used', color:'var(--blue)'};
  if(status==='cancelled')        return {key:'cancelled',        label:'Cancelled by Amazon',color:'var(--text2)'};
  if(status==='na')               return {key:'na',               label:'N/A — not claimable',color:'var(--amber)'};
  return {key:'other', label: SL[status]||status, color:'var(--text3)'};
}
function histSectionMeta(key){
  if(key==='reimbursed')        return {key, title:'Reimbursed',          color:'var(--green)'};
  if(key==='alreadyreimbursed') return {key, title:'Already reimbursed',  color:'var(--purple)'};
  if(key==='sentnew')           return {key, title:'Sent back as New',    color:'var(--cyan)'};
  if(key==='sentused')          return {key, title:'Sent back as Used',   color:'var(--blue)'};
  if(key==='cancelled')         return {key, title:'Cancelled by Amazon', color:'var(--text2)'};
  if(key==='na')                return {key, title:'N/A — not claimable', color:'var(--amber)'};
  return {key:'other', title:'Other outcomes', color:'var(--text3)'};
}
function histUnitNote(r){
  // A split record inherits its parent's whole status_log, so scraping the log
  // could show "4 of 19 units" on a row that is actually a single unit. Only
  // trust a note whose leading number matches this record's own quantity.
  const q = qtyOf(r);
  const ok = t => { const m = String(t||'').match(/^(\d+) of (\d+) units$/); return m && +m[1] === q ? t : ''; };
  if (r.unit_note && ok(r.unit_note)) return r.unit_note;
  if (r.orig_qty && r.orig_qty > q) return `${q} of ${r.orig_qty} units`;
  const logs = r.status_log||[];
  for(let i=logs.length-1;i>=0;i--){ const m=String(logs[i]).match(/(\d+ of \d+ units)/); if(m && ok(m[1])) return m[1]; }
  return q>1 ? `${q} units` : '';
}
function histIdCell(val){
  return val ? `<span class="h-mono copy" onclick="event.stopPropagation();copyText(${esc(JSON.stringify(String(val)))})" title="${esc(val)} — click to copy">${esc(val)}</span>`
             : `<span class="h-mono" style="color:var(--text3)">—</span>`;
}
function histRow(r, showOutcome, showMoney){
  const o = histOutcome(r.status);
  const per = cogVal(r);                 // cost of ONE unit
  const qty = qtyOf(r);
  const cog = per * qty;                 // what the line actually cost us
  const isReimb = r.status==='reimbursed';
  const net = isReimb ? Number(r.ramt||0) - cog : null;
  const netHtml = net===null
    ? `<span class="h-num" style="color:var(--text3)">—</span>`
    : `<span class="h-num" style="color:${net>0?'var(--green)':net<0?'var(--red)':'var(--text3)'}">${net>=0?'+':'−'}${fmtMoney(Math.abs(net))}</span>`;
  const perLine = (tot, unit, col) => qty>1
    ? `<span class="h-num" style="color:${col}">${fmtMoney(tot)}</span><span class="h-per">${fmtMoney(unit)} each · ${qty} units</span>`
    : `<span class="h-num" style="color:${col}">${fmtMoney(tot)}</span>`;
  const cogHtml = cog>0 ? perLine(cog, per, 'var(--text)') : `<span class="h-num" style="color:var(--text3);font-weight:500">—</span>`;
  const ramtHtml = Number(r.ramt)>0 ? perLine(Number(r.ramt), Number(r.ramt)/qty, 'var(--green)') : `<span class="h-num" style="color:var(--text3)">—</span>`;
  // Second date column: reimbursement date when the section has money, otherwise
  // the date the item was actually closed (sent back / marked N/A).
  const d2 = showMoney ? r.dreim : histClosedDate(r);
  return `<tr class="h-row-${o.key}" style="cursor:pointer" onclick="openDetail('${r.id}')" title="Open details">
    <td class="c-dt" style="box-shadow:inset 3px 0 0 ${o.color}"><span class="h-dt${r.dsub?'':' none'}">${r.dsub?fmtDate(r.dsub):'—'}</span></td>
    <td class="c-dt"><span class="h-dt${d2?'':' none'}">${d2?fmtDate(d2):'—'}</span></td>
    <td class="c-prod"><div class="h-name" title="${esc(r.name||'')}">${esc(r.name||'')}</div>${(()=>{const rp=r.reason?reasonPill(r.reason):'';const u=histUnitNote(r);const un=u?`<span class="rtag" style="background:var(--amber-bg);color:var(--amber);margin-left:4px">${u}</span>`:'';return (rp||un)?`<div style="margin-top:4px">${rp}${un}</div>`:'';})()}</td>
    <td class="c-id">${histIdCell(r.asin)}</td>
    <td class="c-sku">${histIdCell(r.sku)}</td>
    <td class="c-id">${histIdCell(r.oid)}</td>
    ${showMoney?`<td class="c-id">${histIdCell(r.reimbid)}</td>`:''}
    <td class="h-th-r c-num" style="font-weight:700;color:var(--c-cyan)" title="Units this row covers — every money figure on the row is per-unit COG x this">${qtyOf(r)}</td>
    <td class="h-th-r c-num">${cogHtml}</td>
    ${showMoney?`<td class="h-th-r c-num">${ramtHtml}</td><td class="h-th-r c-num">${netHtml}</td>`:''}
    ${showOutcome?`<td><span class="h-out" style="background:${withAlpha(o.color,'22')};color:${o.color}"><span class="dot" style="background:${o.color}"></span>${o.label}</span></td>`:''}
    <td class="h-th-r c-act"><div style="display:inline-flex;gap:5px">${isReimb?`<button class="h-restore" onclick="event.stopPropagation();moveHistToReimb('${r.id}')" title="Reopen in Reimbursements">↩ Reimb</button>`:''}<button class="h-restore" onclick="event.stopPropagation();moveHistToActive('${r.id}')" title="Reopen in Active">↩ Active</button></div></td>
  </tr>`;
}
// Sections that aren't about money start collapsed — they're reference, not the
// thing Jack reads first. State persists while the page is open.
let HIST_COLLAPSE = {sentnew:true, sentused:true, na:true, other:true};
function toggleHistSection(key){
  HIST_COLLAPSE[key] = !HIST_COLLAPSE[key];
  renderHist();
}
function histSection(meta, rows, showOutcome){
  const key = meta.key || meta.title;
  const collapsed = !!HIST_COLLAPSE[key];
  const cog  = rows.reduce((s,r)=>s+cogVal(r)*qtyOf(r),0);
  const ramt = rows.reduce((s,r)=>s+Number(r.ramt||0),0);
  const cogReimb = rows.filter(r=>r.status==='reimbursed').reduce((s,r)=>s+cogVal(r)*qtyOf(r),0);
  const net = ramt - cogReimb;
  const hasReimb = rows.some(r=>r.status==='reimbursed');
  // Money columns only make sense where something was actually paid — otherwise
  // they were four columns of em-dashes.
  const showMoney = hasReimb || rows.some(r=>Number(r.ramt)>0);
  const netCol = net>0?'var(--green)':net<0?'var(--red)':'var(--text3)';
  const totals = hasReimb
    ? `<span class="h-tot">COG<b style="color:var(--text)">${fmtMoney(cogReimb)}</b></span>
       <span class="h-tot">Reimbursed<b style="color:var(--green)">${fmtMoney(ramt)}</b></span>
       <span class="h-tot">Net<b style="color:${netCol}">${net>=0?'+':'−'}${fmtMoney(Math.abs(net))}</b></span>`
    : `<span class="h-tot">Units<b style="color:var(--text)">${rows.reduce((s,r)=>s+qtyOf(r),0)}</b></span>
       <span class="h-tot">Stock value<b style="color:var(--text)">${fmtMoney(cog)}</b></span>`;
  const head = `<tr>
    ${histTh('dsub','Removal date','c-dt')}${histTh('d2',showMoney?'Reimbursed date':'Closed','c-dt')}${histTh('name','Product','c-prod')}
    ${histTh('asin','ASIN','c-id')}${histTh('sku','SKU','c-sku')}${histTh('oid','Removal ID','c-id')}${showMoney?histTh('reimbid','Reimb ID','c-id'):''}
    ${histTh('qord','Units','h-th-r c-num')}
    ${histTh('cog','COG','h-th-r c-num')}${showMoney?histTh('ramt','Reimbursed','h-th-r c-num')+histTh('net','Net P/L','h-th-r c-num'):''}
    ${showOutcome?'<th>Outcome</th>':''}<th class="h-th-r c-act">Reopen</th>
  </tr>`;
  return `<div class="h-sect${collapsed?' collapsed':''}">
    <div class="h-sect-hdr" onclick="toggleHistSection('${String(key).replace(/'/g,"\\'")}')" title="${collapsed?'Show':'Hide'} these rows">
      <span class="h-sect-bar" style="--sec:${meta.color}"></span>
      <span class="h-sect-chev">›</span>
      <span class="h-sect-title">${meta.title}</span>
      <span class="h-sect-count">${rows.length}</span>
      <div class="h-sect-tot">${totals}</div>
    </div>
    ${collapsed?'':`<div class="h-tscroll"><table class="h-table"><thead>${head}</thead><tbody>${histColSort(rows).map(r=>histRow(r,showOutcome,showMoney)).join('')}</tbody></table></div>`}
  </div>`;
}

// History insights band — monthly trend, outcome mix, reimbursement quality, top reasons
function renderHistInsights(items){
  const el = document.getElementById('hist-insights');
  if(!el) return;
  if(!items.length){ el.innerHTML=''; return; }
  const total = items.length;
  const esc = s => String(s).replace(/'/g,"\\'").replace(/"/g,'&quot;');

  // ── Monthly trend — last 12 months, all-time (independent of the period filter) ──
  const allReimb = DB.filter(r=>r.status==='reimbursed' && r.dreim);
  const base = new Date(); base.setDate(1);
  const buckets = [];
  for(let i=11;i>=0;i--){
    const d = new Date(base.getFullYear(), base.getMonth()-i, 1);
    buckets.push({ key:d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'), label:d.toLocaleDateString('en-GB',{month:'short'}), yr:d.getFullYear(), reimb:0, cog:0, n:0 });
  }
  const bmap = Object.fromEntries(buckets.map(b=>[b.key,b]));
  allReimb.forEach(r=>{ const d=new Date(r.dreim+'T00:00:00'); if(isNaN(d)) return; const b=bmap[d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')]; if(b){ b.reimb+=Number(r.ramt||0); b.cog+=cogVal(r)*qtyOf(r); b.n++; } });
  const maxReimb = Math.max(1, ...buckets.map(b=>b.reimb));
  const trendChart = buckets.map(b=>{
    const h = Math.round(b.reimb/maxReimb*100);
    const netB = b.reimb - b.cog;
    const col = b.n===0 ? 'var(--bg5)' : (netB>=0 ? 'var(--green)' : 'var(--amber)');
    return `<div class="h-trend-col" title="${b.label} ${b.yr} · ${fmtMoney(b.reimb)} reimbursed · ${b.n} item${b.n!==1?'s':''} · net ${netB>=0?'+':'−'}${fmtMoney(Math.abs(netB))}">
      <div class="h-trend-barwrap"><div class="h-trend-bar" style="height:${Math.max(2,h)}%;background:${col}"></div></div>
      <div class="h-trend-x">${b.label}</div>
    </div>`;
  }).join('');

  // Outcome mix (click a slice/legend → filter table by that outcome)
  const OKEYS = [
    {k:'reimbursed',       l:'Reimbursed',      c:'var(--green)'},
    {k:'alreadyreimbursed',l:'Already reimb.',  c:'var(--purple)'},
    {k:'sentnew',          l:'Sent New',        c:'var(--cyan)'},
    {k:'sentused',         l:'Sent Used',       c:'var(--blue)'},
    {k:'na',               l:'N/A',             c:'var(--amber)'},
    {k:'cancelled',        l:'Cancelled',       c:'var(--text2)'},
    {k:'other',            l:'Other',           c:'var(--text3)'},
  ];
  const counts = {};
  items.forEach(r=>{ const k=histOutcome(r.status).key; counts[k]=(counts[k]||0)+1; });
  const shown = OKEYS.filter(o=>counts[o.k]);
  const segs = shown.map(o=>`<span style="width:${(counts[o.k]/total*100).toFixed(2)}%;background:${o.c};cursor:pointer" title="${o.l}: ${counts[o.k]} — click to filter" onclick="setHistOutcome('${o.k}')"></span>`).join('');
  const legend = shown.map(o=>`<div class="h-mix-li h-click" onclick="setHistOutcome('${o.k}')" title="Filter to ${o.l}"><span class="d" style="background:${o.c}"></span>${o.l} <b>${counts[o.k]}</b> <span style="color:var(--text3)">${Math.round(counts[o.k]/total*100)}%</span></div>`).join('');

  // Reimbursement quality (click a row → filter table to below / at-or-above COG)
  const reimb = items.filter(r=>r.status==='reimbursed');
  let atOrAbove=0, below=0, shortfall=0;
  let best=null, worst=null;
  reimb.forEach(r=>{
    const cog=cogVal(r)*qtyOf(r), ramt=Number(r.ramt||0), pl=ramt-cog;
    if(ramt>=cog) atOrAbove++; else { below++; shortfall += (cog-ramt); }
    if(best===null || pl>best.pl) best={pl, name:r.name};
    if(worst===null || pl<worst.pl) worst={pl, name:r.name};
  });
  const plTag = (v)=>`<span style="color:${v>=0?'var(--green)':'var(--red)'};font-variant-numeric:tabular-nums;font-weight:700">${v>=0?'+':'−'}${fmtMoney(Math.abs(v))}</span>`;
  const qualityCard = reimb.length ? `
    <div class="h-qual">
      <div class="h-qual-row h-click${HIST_QUALITY==='above'?' on':''}" onclick="setHistQuality('above')" title="Filter to these"><span class="lbl"><span style="color:var(--green)">▲</span> Paid at / above COG</span><span class="val" style="color:var(--green)">${atOrAbove}</span></div>
      <div class="h-qual-row h-click${HIST_QUALITY==='below'?' on':''}" onclick="setHistQuality('below')" title="Filter to these"><span class="lbl"><span style="color:var(--red)">▼</span> Paid below COG</span><span class="val" style="color:var(--red)">${below}</span></div>
      <div class="h-qual-row"><span class="lbl">Shortfall on those</span><span class="val" style="color:var(--red)">${shortfall>0?'−'+fmtMoney(shortfall):fmtMoney(0)}</span></div>
      <div class="h-qual-div"></div>
      <div class="h-qual-row"><span class="lbl">Best result</span>${plTag(best.pl)}</div>
      <div class="h-qual-row"><span class="lbl">Worst result</span>${plTag(worst.pl)}</div>
    </div>` : `<div style="font-size:11px;color:var(--text3)">No reimbursed items in view.</div>`;

  // Top removal reasons (click a reason → filter table to it)
  const rc = {};
  items.forEach(r=>{ const k=r.reason?(REASON_LABELS[r.reason]||r.reason):'—'; rc[k]=(rc[k]||0)+1; });
  const reasons = Object.entries(rc).sort((a,b)=>b[1]-a[1]).slice(0,5);
  const rmax = reasons.length ? reasons[0][1] : 1;
  const reasonsHtml = reasons.length
    ? reasons.map(([nm,ct])=>`<div class="h-reason-row h-click${HIST_REASON===nm?' on':''}" onclick="setHistReason(${esc(JSON.stringify(nm))})" title="Filter to ${esc(nm)}"><span class="nm" title="${esc(nm)}">${esc(nm)}</span><span class="h-reason-bar"><span style="width:${Math.max(6,Math.round(ct/rmax*100))}%"></span></span><span class="ct">${ct}</span></div>`).join('')
    : '<div style="font-size:11px;color:var(--text3)">No data</div>';

  el.innerHTML = `
   <div class="h-ins-card h-trend-card">
     <div class="h-ins-t">Reimbursed by month · last 12 months <span style="color:var(--text3);font-weight:600;text-transform:none;letter-spacing:0">green = net gain · amber = net loss</span></div>
     <div class="h-trend-chart">${trendChart}</div>
   </div>
   <div class="h-ins">
     <div class="h-ins-card">
       <div class="h-ins-t">Where these removals ended up · ${total} <span style="color:var(--text3);font-weight:600;text-transform:none;letter-spacing:0">click to filter</span></div>
       <div class="h-mix">${segs}</div>
       <div class="h-mix-legend">${legend}</div>
     </div>
     <div class="h-ins-card">
       <div class="h-ins-t">Reimbursement quality</div>
       ${qualityCard}
     </div>
     <div class="h-ins-card">
       <div class="h-ins-t">Top removal reasons</div>
       ${reasonsHtml}
     </div>
   </div>`;
}

function renderHist() {
  const q = (document.getElementById('search-hist')?.value || '').trim();
  const now = new Date();

  // Period chips
  const filterDefs = [
    {v:'all',l:'All time'},{v:'month',l:'This month'},{v:'lastmonth',l:'Last month'},
    {v:'30',l:'Last 30 days'},{v:'60',l:'Last 60 days'},{v:'custom',l:'Custom range'},
  ];
  document.getElementById('hist-filter-row').innerHTML = filterDefs.map(f=>`<button class="chip${HIST_FILTER===f.v?' on':''}" onclick="setHistFilter('${f.v}')">${f.l}</button>`).join('');
  const customRange = document.getElementById('hist-custom-range');
  if(customRange) customRange.style.display = HIST_FILTER==='custom' ? 'flex' : 'none';

  // Month picker — every month that actually has closed removals, newest first
  const mp = document.getElementById('hist-month-pick');
  if(mp){
    const seen = {};
    DB.filter(r=>HIST_STATUSES.includes(r.status)).forEach(r=>{
      const d = histBasisDate(r); if(!d) return;
      const key = String(d).slice(0,7);
      seen[key] = (seen[key]||0) + 1;
    });
    const keys = Object.keys(seen).sort().reverse();
    mp.innerHTML = `<option value="">Jump to month…</option>` + keys.map(k=>{
      const [y,m] = k.split('-');
      const label = new Date(+y, +m-1, 1).toLocaleDateString('en-GB',{month:'long',year:'numeric'});
      return `<option value="${k}"${HIST_MONTH===k?' selected':''}>${label} (${seen[k]})</option>`;
    }).join('');
    mp.value = HIST_MONTH || '';
    mp.classList.toggle('on', !!HIST_MONTH);
  }

  // Sync segmented controls
  syncSeg('hist-basis-seg', HIST_BASIS==='removal'?1:0);
  syncSeg('hist-group-seg', HIST_GROUP==='outcome'?0:1);
  syncSeg('hist-sort-seg',  {newest:0,oldest:1,plhigh:2,pllow:3}[HIST_SORT] ?? 0);

  const inPeriod = (dateStr)=>{
    if(HIST_FILTER==='all') return true;
    if(!dateStr) return false;
    const d = new Date(dateStr+'T00:00:00'); if(isNaN(d)) return false;
    if(HIST_FILTER==='pickmonth') return String(dateStr).slice(0,7)===HIST_MONTH;
    if(HIST_FILTER==='month')     return d.getMonth()===now.getMonth()&&d.getFullYear()===now.getFullYear();
    if(HIST_FILTER==='lastmonth'){ const lm=new Date(now.getFullYear(),now.getMonth()-1,1); return d.getMonth()===lm.getMonth()&&d.getFullYear()===lm.getFullYear(); }
    if(HIST_FILTER==='30')        return (now-d)/86400000<=30;
    if(HIST_FILTER==='60')        return (now-d)/86400000<=60;
    if(HIST_FILTER==='custom'){ const from=document.getElementById('hist-from')?.value, to=document.getElementById('hist-to')?.value; if(from&&dateStr<from)return false; if(to&&dateStr>to)return false; return true; }
    return true;
  };

  const allClosed = DB.filter(r=>HIST_STATUSES.includes(r.status));
  const inPeriodSet = allClosed.filter(r=>inPeriod(histBasisDate(r)));
  // Items with no date on the chosen basis can never match a period — surface that
  // rather than letting them silently disappear (e.g. sent-back items have no
  // reimbursement date, so "Reimbursed date" hides them entirely).
  const undatedCount = HIST_FILTER==='all' ? 0 : allClosed.filter(r=>!histBasisDate(r)).length;
  const warnEl = document.getElementById('hist-datewarn');
  if(warnEl){
    warnEl.innerHTML = undatedCount ? `<div class="h-datewarn">
      <span>⚠</span><div><b>${undatedCount} item${undatedCount!==1?'s':''} hidden</b> — no ${histBasisLabel()} recorded, so they can't fall in any period.
      ${HIST_BASIS==='reimb'?'Items sent back or marked N/A are never reimbursed — switch <b>Dates by</b> to <b>Outcome date</b> to include them.':'Switch <b>Dates by</b>, or use <b>All time</b>, to see them.'}</div>
      <button onclick="setHistFilter('all')">Show all time</button></div>` : '';
  }

  let items = inPeriodSet.filter(r=>{
    if(HIST_OUTCOME!=='all' && histOutcome(r.status).key!==HIST_OUTCOME) return false;
    if(!q) return true;
    return matchesSearch(r, q);
  });
  searchNote('hist', q, items.length, inPeriodSet.length);

  // Whatever survived period + outcome + search is exactly what the Export
  // button writes out, so the spreadsheet always matches what is on screen.
  HIST_VIEW = items;

  // KPIs (over the period+outcome+search set)
  const reimbItems = items.filter(r=>r.status==='reimbursed');
  const totReimb = reimbItems.reduce((s,r)=>s+Number(r.ramt||0),0);
  const totCogR  = reimbItems.reduce((s,r)=>s+cogVal(r)*qtyOf(r),0);
  const net = totReimb - totCogR;
  const netCol = net>0?'var(--green)':net<0?'var(--red)':'var(--text3)';
  const newC  = items.filter(r=>r.status==='sentnew').length;
  const usedC = items.filter(r=>r.status==='sentused').length;
  // Recovery rate = reimbursed ÷ COG of those units
  const recPct = totCogR>0 ? (totReimb/totCogR*100) : null;
  const recCol = recPct==null?'var(--text3)':recPct>=100?'var(--green)':recPct>=90?'var(--amber)':'var(--red)';
  // Avg days from removal → reimbursed
  const days = reimbItems.map(r=>{ if(r.dsub&&r.dreim){const d=(new Date(r.dreim)-new Date(r.dsub))/86400000; return d>=0?d:null;} return null; }).filter(x=>x!=null);
  const avgDays = days.length ? Math.round(days.reduce((s,x)=>s+x,0)/days.length) : null;
  document.getElementById('hist-kpis').innerHTML = `
    <div class="h-kpi hero" style="--net:${netCol}">
      <div class="h-kpi-l">Net position · reimbursements</div>
      <div class="h-kpi-v" style="color:${netCol}">${net>=0?'+':'−'}${fmtMoney(Math.abs(net))}</div>
      <div class="h-kpi-sub">${net>=0?'Recovered more than cost':'Recovered less than cost'} · Reimbursed − COG</div>
    </div>
    <div class="h-kpi"><div class="h-kpi-l">Recovery rate</div><div class="h-kpi-v" style="color:${recCol}">${recPct==null?'—':recPct.toFixed(1)+'%'}</div><div class="h-kpi-sub">reimbursed ÷ COG</div></div>
    <div class="h-kpi"><div class="h-kpi-l">Total reimbursed</div><div class="h-kpi-v" style="color:var(--green)">${fmtMoney(totReimb)}</div><div class="h-kpi-sub">paid by Amazon</div></div>
    <div class="h-kpi"><div class="h-kpi-l">COG reimbursed</div><div class="h-kpi-v">${fmtMoney(totCogR)}</div><div class="h-kpi-sub">cost of those units</div></div>
    <div class="h-kpi clickable" onclick="setHistOutcome('reimbursed')" title="Filter to reimbursed"><div class="h-kpi-l"># Reimbursed</div><div class="h-kpi-v" style="color:var(--green)">${reimbItems.length}</div><div class="h-kpi-sub">${avgDays!=null?'~'+avgDays+'d avg to pay':'&nbsp;'}</div></div>
    <div class="h-kpi clickable" onclick="setHistOutcome('sentnew')" title="Filter to sent-back New"><div class="h-kpi-l">Sent back · New</div><div class="h-kpi-v" style="color:var(--cyan)">${newC}</div></div>
    <div class="h-kpi clickable" onclick="setHistOutcome('sentused')" title="Filter to sent-back Used"><div class="h-kpi-l">Sent back · Used</div><div class="h-kpi-v" style="color:var(--blue)">${usedC}</div></div>`;
  renderHistInsights(items);

  document.getElementById('hist-summary').textContent = `${items.length} removal${items.length!==1?'s':''} in view`;
  const expBtn = document.getElementById('hist-export-btn');
  if(expBtn){
    expBtn.textContent = items.length ? `⬇ Export ${items.length}` : '⬇ Export';
    expBtn.disabled = !items.length;
    expBtn.style.opacity = items.length ? '' : '.45';
  }

  // Outcome filter chips (counts within the current period, ignoring outcome filter itself)
  const oc = k=>inPeriodSet.filter(r=>histOutcome(r.status).key===k).length;
  const outDefs = [
    {v:'all',l:'All outcomes',n:inPeriodSet.length},
    {v:'reimbursed',l:'Reimbursed',n:oc('reimbursed')},
    {v:'alreadyreimbursed',l:'Already reimb.',n:oc('alreadyreimbursed')},
    {v:'sentnew',l:'Sent New',n:oc('sentnew')},
    {v:'sentused',l:'Sent Used',n:oc('sentused')},
    {v:'na',l:'N/A',n:oc('na')},
    {v:'cancelled',l:'Cancelled',n:oc('cancelled')},
    {v:'other',l:'Other',n:oc('other')},
  ];
  document.getElementById('hist-outcome-row').innerHTML = outDefs.map(f=>`<button class="chip${HIST_OUTCOME===f.v?' on':''}" onclick="setHistOutcome('${f.v}')">${f.l}<span class="chip-n">${f.n}</span></button>`).join('');

  // Sort — by basis date or by Net P/L (reimbursed items rank by P/L, others fall to the end)
  if(HIST_SORT==='plhigh' || HIST_SORT==='pllow'){
    const s = HIST_SORT==='plhigh' ? -1 : 1;
    items.sort((a,b)=>{ const pa=histPL(a), pb=histPL(b); if(pa===null&&pb===null) return 0; if(pa===null) return 1; if(pb===null) return -1; return (pa-pb)*s; });
  } else {
    const dir = HIST_SORT==='oldest' ? 1 : -1;
    items.sort((a,b)=>{ const da=new Date(histBasisDate(a)||a.dsub||'2000-01-01'), db=new Date(histBasisDate(b)||b.dsub||'2000-01-01'); return (da-db)*dir; });
  }

  // Table sub-filters (driven by clicking the insight cards) — these narrow only the
  // table, not the KPIs/insights above (so those stay as a stable reference view).
  let tableItems = items;
  if(HIST_QUALITY!=='all' || HIST_REASON!=='all'){
    tableItems = items.filter(r=>{
      if(HIST_QUALITY!=='all'){
        if(r.status!=='reimbursed') return false;
        const pl = Number(r.ramt||0) - cogVal(r)*qtyOf(r);
        if(HIST_QUALITY==='below' && pl>=0) return false;
        if(HIST_QUALITY==='above' && pl<0)  return false;
      }
      if(HIST_REASON!=='all'){
        const rk = r.reason ? (REASON_LABELS[r.reason]||r.reason) : '—';
        if(rk!==HIST_REASON) return false;
      }
      return true;
    });
  }

  // Summary line + active sub-filter chip
  let subFilterHtml = '';
  if(HIST_QUALITY!=='all') subFilterHtml = `<span class="h-subfilter">${HIST_QUALITY==='below'?'Paid below COG':'Paid at / above COG'}<button onclick="setHistQuality('all')" title="Clear">✕</button></span>`;
  else if(HIST_REASON!=='all') subFilterHtml = `<span class="h-subfilter">Reason: ${HIST_REASON}<button onclick="setHistReason('all')" title="Clear">✕</button></span>`;
  document.getElementById('hist-summary').innerHTML = `${tableItems.length} removal${tableItems.length!==1?'s':''} in view${subFilterHtml}`;

  const body = document.getElementById('hist-body');
  if(!tableItems.length){ body.innerHTML = `<div class="h-empty">No closed removals match the current filters.</div>`; return; }

  if(HIST_GROUP==='outcome'){
    const order = ['reimbursed','alreadyreimbursed','sentnew','sentused','na','cancelled','other'];
    body.innerHTML = order.map(key=>{
      const rows = tableItems.filter(r=>histOutcome(r.status).key===key);
      if(!rows.length) return '';
      return histSection(histSectionMeta(key), rows, false);
    }).join('');
  } else {
    const order=[], byMonth={};
    tableItems.forEach(r=>{ const d=new Date(histBasisDate(r)||r.dsub||'2000-01-01'); const key=isNaN(d)?'Undated':d.toLocaleDateString('en-GB',{month:'long',year:'numeric'}); if(!byMonth[key]){byMonth[key]=[];order.push(key);} byMonth[key].push(r); });
    body.innerHTML = order.map(key=>histSection({title:key,color:'var(--blue)'}, byMonth[key], true)).join('');
  }
}

