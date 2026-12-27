// AUDIT LOG PAGE --
// ── WHAT ACTUALLY GOT DONE IN THE LAST 24 HOURS ──────────────────────────
// Most of a shift on removals produces no money — it produces cases opened,
// results logged and evidence attached. Without this, a productive day and an
// idle one look identical from the outside.
function renderShiftSummary(entries) {
  const el = document.getElementById('audit-shift');
  if (!el) return;
  const hrs = SETTINGS.shiftHours || 24;
  const since = Date.now() - hrs*3600*1000;
  const recent = entries.filter(e => e.ts && new Date(e.ts) >= since);
  if (!recent.length) {
    el.innerHTML = `<div class="sh-empty">Nothing logged in the last ${hrs} hours.</div>`;
    return;
  }
  const moves = recent.filter(e => !/^edit \u00b7/.test(e.change));
  const edits = recent.filter(e =>  /^edit \u00b7/.test(e.change));
  const to = t => moves.filter(m => new RegExp('→\\s*'+t+'\\b').test(m.change)).length;
  const touched = new Set(recent.map(e=>e.r.id));
  const money = [...touched].map(id=>DB.find(r=>r.id===id)).filter(Boolean)
    .reduce((a,r)=>a+cogVal(r)*qtyOf(r), 0);
  const times = recent.map(e=>new Date(e.ts)).sort((a,b)=>a-b);
  const hhmm = d => String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  const CARDS = [
    {k:'Cases opened with Amazon',   n:to('caseopen'),     c:'var(--c-cyan)'},
    {k:'MSC results logged',         n:to('mscapproved')+to('mscreduced')+to('mscdenied')+to('mscneedsdoc'), c:'var(--c-amber)'},
    {k:'MSC submitted',              n:to('mscsubmit')+to('mscreview'), c:'var(--c-blue)'},
    {k:'Checked in / started',       n:to('arrived')+to('checkdiscord'), c:'var(--c-purple)'},
    {k:'Closed and paid',            n:to('reimbursed')+to('reimbpending'), c:'var(--c-green)'},
    {k:'Escalated',                  n:to('escalated')+to('mdsent'), c:'var(--c-pink)'},
    {k:'Details filled in',          n:edits.length, c:'var(--text2)', sub:'COG, evidence links, IDs'},
  ].filter(x=>x.n);
  el.innerHTML = `
    <div class="sh-head">
      <div><b>What got done in the last ${hrs} hours</b>
        <span>${recent.length} logged action${recent.length!==1?'s':''} across ${touched.size} removal${touched.size!==1?'s':''} \u00b7 ${money>0?fmtMoney(money)+' of stock touched':'no COG on those yet'} \u00b7 ${hhmm(times[0])} to ${hhmm(times[times.length-1])}</span></div>
      <div class="sh-tot"><b>${moves.length}</b><span>MOVED A STAGE</span></div>
    </div>
    <div class="sh-cards">
      ${CARDS.map(c=>`<div class="sh-card" style="--c:${c.c}"><b>${c.n}</b><span>${c.k}</span>${c.sub?`<em>${c.sub}</em>`:''}</div>`).join('')}
    </div>
    ${edits.length?'':`<div class="sh-note">Only status changes are shown before today \u2014 filling in a COG or pasting an evidence link was not recorded until now, so older days look quieter than they were.</div>`}`;
}

function renderAuditLog() {
  const searchQ = (document.getElementById('audit-search')?.value || '').toLowerCase();
  const filterStatus = document.getElementById('audit-filter-status')?.value || '';

  // Flatten all status_log entries across all removals into one list
  const entries = [];
  DB.forEach(r => {
    const logs = r.status_log || [];
    logs.forEach(entry => {
      if (!entry) return;
      // Parse ISO timestamp entries: "2024-01-15T10:30:00.000Z | arrived → reimbursed"
      const isoMatch = entry.match(/^(\d{4}-\d{2}-\d{2}T[\d:.Z]+)\s*\|\s*(.+)$/);
      let ts = '', change = entry;
      if (isoMatch) {
        ts = isoMatch[1];
        change = isoMatch[2].trim();
      }
      entries.push({ r, ts, change, raw: entry });
    });
  });

  // Sort newest first
  entries.sort((a, b) => {
    if (!a.ts && !b.ts) return 0;
    if (!a.ts) return 1;
    if (!b.ts) return -1;
    return new Date(b.ts) - new Date(a.ts);
  });

  // Filter
  const filtered = entries.filter(e => {
    const matchSearch = !searchQ ||
      (e.r.name||'').toLowerCase().includes(searchQ) ||
      (e.r.asin||'').toLowerCase().includes(searchQ) ||
      (e.r.oid||'').toLowerCase().includes(searchQ) ||
      e.change.toLowerCase().includes(searchQ) ||
      e.ts.includes(searchQ);
    const matchStatus = !filterStatus || e.change.includes(filterStatus);
    return matchSearch && matchStatus;
  });

  const summary = document.getElementById('audit-summary');
  if (summary) summary.textContent = `${filtered.length} change${filtered.length!==1?'s':''} across ${new Set(filtered.map(e=>e.r.id)).size} removals`;

  renderShiftSummary(entries);

  const STATUS_COLOR = {
    reimbursed:'var(--c-green)', caseopen:'var(--c-cyan)', mscapproved:'var(--c-green)',
    mscdenied:'var(--red)', mscneedsdoc:'var(--c-purple)', mscreduced:'var(--c-amber)',
    checkdiscord:'var(--c-purple)', transit:'var(--c-blue)', arrived:'var(--c-amber)',
    mscsubmit:'var(--c-blue)', mscreview:'var(--c-amber)', reimbpending:'var(--c-cyan-alt)',
    sentout:'var(--c-purple)', sentnew:'var(--c-cyan)', sentused:'var(--c-blue)', writeoff:'#7c8597', cancelled:'#7c8597', escalated:'var(--c-pink)'
  };

  function changeChip(change) {
    // activity lines (edits, msc attempts) carry arrows in their text — they are
    // not status moves and must not be dressed up as one
    if (/^edit\s*\u00b7/.test(change)) return `<span class="au-editline">\u270e ${change.replace(/^edit\s*\u00b7\s*/,'')}</span>`;
    if (/^msc\s*\u00b7/.test(change))  return `<span class="au-editline" style="color:var(--c-amber)">\u26a1 ${change.replace(/^msc\s*\u00b7\s*/,'')}</span>`;
    const arrowMatch = change.match(/^(.*?)\s*→\s*(.+)$/);
    if (arrowMatch) {
      const from = arrowMatch[1].trim();
      const to = arrowMatch[2].split('(')[0].trim();
      const col = STATUS_COLOR[to] || '#96a1b5';
      const fromLabel = from ? (SL[from] || from) : '';
      const toLabel = SL[to] || to;
      const extra = arrowMatch[2].includes('(') ? `<span class="au-extra">${arrowMatch[2].split('(')[1].replace(')','')}</span>` : '';
      const fromHtml = fromLabel ? `<span class="au-from">${fromLabel}</span><span class="au-arrow">→</span>` : '';
      return `${fromHtml}<span class="au-chip" style="background:${withAlpha(col,'22')};color:${col}"><span class="dot" style="background:${col}"></span>${toLabel}</span>${extra}`;
    }
    return `<span class="au-from" style="color:var(--text2)">${change}</span>`;
  }

  const body = document.getElementById('audit-body');
  if (!body) return;

  if (!filtered.length) {
    body.innerHTML = `<div style="text-align:center;padding:50px;font-size:12px;color:var(--text3)">No audit entries found</div>`;
    return;
  }

  // Group by day (already sorted newest-first)
  const order = [], byDay = {};
  filtered.forEach(e=>{
    const d = e.ts ? new Date(e.ts) : null;
    const key = (d && !isNaN(d)) ? d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}) : 'Undated';
    if(!byDay[key]){ byDay[key]=[]; order.push(key); }
    byDay[key].push(e);
  });

  body.innerHTML = order.map(key=>{
    const rows = byDay[key].map(e=>{
      let timeStr = '';
      if (e.ts) { try { timeStr = new Date(e.ts).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}); } catch(_){} }
      return `<div class="au-row">
        <span class="au-time">${timeStr||'--'}</span>
        <div class="au-main">
          <div class="au-name" title="${esc(e.r.name||'')}">${esc(e.r.name||'')}</div>
          <div class="au-ids">${e.r.asin||'--'}${e.r.oid?' · '+e.r.oid:''}</div>
        </div>
        <div class="au-change">${changeChip(e.change)}</div>
      </div>`;
    }).join('');
    return `<div class="cl-day">
      <div class="cl-day-hdr"><span class="cl-day-date">${key}</span><span class="cl-day-line"></span><span class="cl-day-count">${byDay[key].length} change${byDay[key].length!==1?'s':''}</span></div>
      <div class="au-list">${rows}</div>
    </div>`;
  }).join('');
}

