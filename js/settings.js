// SETTINGS PAGE --
function flashSaved(what){
  // Two different call styles exist across the app — flashSaved(inputEl) wants a
  // tick beside the field, flashSaved('Saved to the removal') wants a toast.
  // These used to be two functions with the same name; the second quietly won and
  // every inline save rendered "\u2713 [object HTMLInputElement]".
  if (what && what.nodeType === 1) {
    const host = what.parentElement; if (!host) return;
    const old = host.querySelector('.rc-saved'); if (old) old.remove();
    const tag = document.createElement('span');
    tag.className = 'rc-saved'; tag.textContent = '\u2713 Saved';
    host.appendChild(tag);
    setTimeout(()=>tag.classList.add('go'), 900);
    setTimeout(()=>tag.remove(), 1400);
    return;
  }
  const el=document.createElement('div'); el.className='copy-flash';
  el.textContent='\u2713 '+(what||'Saved'); document.body.appendChild(el);
  setTimeout(()=>el.remove(),1400);
}
function setSetting(key, raw, isNum){
  SETTINGS[key] = isNum ? Math.max(1, parseInt(raw,10)||SETTINGS_DEFAULTS[key]) : String(raw).trim();
  saveSettings(); flashSaved();
  if(CURRENT_PAGE==='active') renderActive();   // refresh deadline meters
}
function resetSettings(){
  appConfirm('Every setting goes back to how it shipped. Your removals data is not touched.', () => {
    SETTINGS = {...SETTINGS_DEFAULTS}; saveSettings(); renderSettings(); flashSaved('Settings reset');
    if(CURRENT_PAGE==='active') renderActive();
  }, {title:'Reset all settings?', ok:'Reset them', tone:'ask'});
}

// ── In-app dialog ────────────────────────────────────────────────────────────
// window.alert is replaced rather than the 15 call sites being rewritten, so
// anything added later is styled too without anyone having to remember.
// The native one blocks; this does not. Every existing call is
// `alert(...); return;` or the bad() helper, so nothing relied on blocking —
// but bad() focuses its field straight after, so the field it focused is
// remembered and handed back when the dialog closes.
// Styled stand-in for confirm(). The native one is the same OS box alert() was,
// and these are the destructive actions \u2014 the ones most worth showing clearly.
function appConfirm(msg, onYes, opts) {
  opts = opts || {};
  appDialog(msg, {
    tone: opts.tone || 'stop',
    title: opts.title || 'Are you sure?',
    ok: opts.ok || 'Yes, do it',
    cancel: opts.cancel || 'Cancel',
    onClose: yes => { if (yes && typeof onYes === 'function') onYes(); }
  });
}

// Anything rendered inside a dialog can close it — the evidence popup wants the
// code itself to be the exit, because that is where the thumb already is.
function closeAppDialog() {
  const b = document.querySelector('.dlg-back');
  if (b) b.dispatchEvent(new MouseEvent('mousedown'));
}
function appDialog(msg, opts) {
  opts = opts || {};
  const tone = opts.tone || (/\brequired\b|\bneeds\b|fill in/i.test(msg) ? 'need' : 'warn');
  const T = {
    need: {c:'var(--c-amber)', ico:'!',        h:'One more thing'},
    warn: {c:'var(--c-amber)', ico:'!',        h:'Hold on'},
    stop: {c:'var(--red)',     ico:'✕',   h:'Cannot do that'},
    ask:  {c:'var(--c-blue)',  ico:'?',        h:'Are you sure?'}
  }[tone] || {c:'var(--c-amber)', ico:'!', h:'Hold on'};

  document.querySelectorAll('.dlg-back').forEach(el => {
    // Never just remove() — that orphans the dialog's document-level keydown
    // listener, and Enter stays broken app-wide for the rest of the session.
    if (typeof el._dlgDismiss === 'function') el._dlgDismiss(); else el.remove();
  });

  const back = document.createElement('div');
  back.className = 'dlg-back';
  back.style.setProperty('--dc', T.c);
  back.innerHTML = `
    <div class="dlg" role="alertdialog" aria-modal="true">
      <div class="dlg-accent"></div>
      <div class="dlg-body">
        <div class="dlg-ico">${T.ico}</div>
        <div style="flex:1;min-width:0">
          <div class="dlg-h">${opts.title || T.h}</div>
          <div class="dlg-msg"></div>
        </div>
      </div>
      <div class="dlg-foot">
        ${opts.cancel ? `<button class="dlg-cancel">${opts.cancel}</button>` : ''}
        <button class="dlg-ok">${opts.ok || 'Got it'}</button>
      </div>
    </div>`;
  // textContent, not innerHTML — a product name with a < in it must not become markup.
  back.querySelector('.dlg-msg').textContent = msg;
  document.body.appendChild(back);

  const ok = back.querySelector('.dlg-ok');
  const cancelBtn = back.querySelector('.dlg-cancel');
  let restore = null;
  const close = (result) => {
    if (!back.isConnected) return;
    document.removeEventListener('keydown', onKey, true);
    // onClose runs while the dialog is STILL in the page. Callers inject their
    // own fields into it (the case ID box, the claim picker) and read them back
    // here — removing the dialog first made every one of those reads return null
    // and the value was silently dropped.
    if (opts.onClose) { try { opts.onClose(result, back); } catch (e) { console.error(e); } }
    back.remove();
    if (restore && restore.isConnected && typeof restore.focus === 'function') restore.focus();
  };
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(false); }
    else if (e.key === 'Enter') { e.preventDefault(); close(true); }
  }
  ok.addEventListener('click', () => close(true));
  if (cancelBtn) cancelBtn.addEventListener('click', () => close(false));
  back.addEventListener('mousedown', e => { if (e.target === back) close(false); });
  document.addEventListener('keydown', onKey, true);
  // A superseding dialog calls this instead of remove(), so the listener above is
  // always detached with the element it belongs to.
  back._dlgDismiss = () => { document.removeEventListener('keydown', onKey, true); back.remove(); };

  // By the time this runs, bad() has already focused its field — keep a handle on
  // it so closing the dialog puts the cursor back where the fix needs making.
  setTimeout(() => {
    const a = document.activeElement;
    if (a && a !== document.body && !back.contains(a)) restore = a;
    ok.focus();
  }, 0);
  return back;
}
window.alert = function(msg) { appDialog(String(msg)); };

function downloadJSON(filename, obj){
  const blob=new Blob([JSON.stringify(obj,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob); const a=document.createElement('a');
  a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
// ---------- History export ----------
// Writes out exactly the rows currently on screen, one line per removal.
// The point of it is reconciliation against the master reimbursement file, so:
//   · money is plain numbers with no currency symbol and no thousands separator,
//     which means it sums the moment it lands in a spreadsheet
//   · the reimbursement ID is the join key and is never blank without saying so
//   · COG is given per unit AND per line, because a line can cover several units
//     and the two figures are the ones most often confused
function csvCell(v){
  const s = (v===null || v===undefined) ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g,'""') + '"' : s;
}
function csvNum(v){
  const n = Number(v);
  return isFinite(n) && n !== 0 ? n.toFixed(2) : (n === 0 ? '0.00' : '');
}
function histPeriodLabel(){
  if(HIST_FILTER==='pickmonth' && HIST_MONTH){
    const [y,m] = HIST_MONTH.split('-');
    return new Date(+y,+m-1,1).toLocaleDateString('en-GB',{month:'long',year:'numeric'});
  }
  if(HIST_FILTER==='month')     return new Date().toLocaleDateString('en-GB',{month:'long',year:'numeric'});
  if(HIST_FILTER==='lastmonth'){ const d=new Date(); d.setMonth(d.getMonth()-1); return d.toLocaleDateString('en-GB',{month:'long',year:'numeric'}); }
  if(HIST_FILTER==='30')        return 'last 30 days';
  if(HIST_FILTER==='60')        return 'last 60 days';
  if(HIST_FILTER==='custom'){
    const f=document.getElementById('hist-from')?.value, t=document.getElementById('hist-to')?.value;
    return (f||'start') + ' to ' + (t||'today');
  }
  return 'all time';
}
function exportHistCSV(){
  const rows = (HIST_VIEW||[]).slice();
  if(!rows.length){ flashSaved('Nothing on screen to export'); return; }

  const COLS = [
    'Outcome date','Removal date','Outcome','Product','ASIN','FNSKU','SKU',
    'Removal ID','Reimbursement ID','Units','COG per unit','COG total',
    'Reimbursed','Net P/L','Recovery %','Reason','Notes'
  ];

  const line = r => {
    const per   = cogVal(r);
    const units = qtyOf(r);
    const cog   = +(per * units).toFixed(2);
    const ramt  = Number(r.ramt || 0);
    const isR   = r.status === 'reimbursed';
    const net   = isR ? +(ramt - cog).toFixed(2) : null;
    const rec   = (isR && cog > 0) ? (ramt / cog * 100).toFixed(1) : '';
    const notes = [r.unit_note, r.damage, r.mscnotes].filter(Boolean).join(' · ');
    return [
      histBasisDate(r) || '',
      r.dsub || '',
      histOutcome(r.status).label,
      r.name || '',
      r.asin || '',
      r.fnsku || '',
      r.sku || '',
      r.oid || '',
      r.reimbid || '',
      units,
      csvNum(per),
      csvNum(cog),
      isR ? csvNum(ramt) : '',
      net === null ? '' : net.toFixed(2),
      rec,
      REASON_LABELS[r.reason] || r.reason || '',
      notes
    ].map(csvCell).join(',');
  };

  // A totals line at the bottom, so the sheet can be sanity-checked against the
  // on-screen figures without re-deriving them.
  const reimb = rows.filter(r=>r.status==='reimbursed');
  const totRamt = reimb.reduce((s,r)=>s+Number(r.ramt||0),0);
  const totCog  = reimb.reduce((s,r)=>s+cogVal(r)*qtyOf(r),0);
  const totals = [
    '','','TOTAL — reimbursed only','' + reimb.length + ' of ' + rows.length + ' rows',
    '','','','','',
    reimb.reduce((s,r)=>s+qtyOf(r),0),
    '', totCog.toFixed(2), totRamt.toFixed(2), (totRamt-totCog).toFixed(2),
    totCog>0 ? (totRamt/totCog*100).toFixed(1) : '', '', ''
  ].map(csvCell).join(',');

  const body = [COLS.join(','), ...histColSort(rows).map(line), totals].join('\r\n');
  // The BOM is what makes Excel read it as UTF-8 — without it £ and — come out mangled.
  const blob = new Blob(['﻿' + body], {type:'text/csv;charset=utf-8;'});
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  const slug = histPeriodLabel().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  a.href = url;
  a.download = 'removals-history-' + slug + '-' + new Date().toISOString().split('T')[0] + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 2000);
  flashSaved(rows.length + ' row' + (rows.length!==1?'s':'') + ' exported');
}
function exportRemovals(){ downloadJSON('removals-backup-'+new Date().toISOString().split('T')[0]+'.json', DB); flashSaved('Removals exported'); }
function exportCaseLog(){ downloadJSON('case-log-'+new Date().toISOString().split('T')[0]+'.json', CASE_LOG); flashSaved('Case log exported'); }

function renderSettings(){
  const el = document.getElementById('settings-body'); if(!el) return;
  const isLight = document.body.classList.contains('light-mode');
  const num = (k,label,help)=>`<div class="set-field"><label>${label}</label><input type="number" min="1" value="${SETTINGS[k]}" onchange="setSetting('${k}',this.value,true)"><div class="set-help">${help}</div></div>`;
  const who = whoAmI();
  el.innerHTML = `
    <div class="set-card">
      <div class="set-head" style="--sc:var(--c-cyan)"><div><div class="set-title">Who is using this computer</div><div class="set-sub">Check-ins are Jack's decision at the unit. The app stamps each one with whoever this computer belongs to, and tells Jack about any he did not do. It is a signpost, not a lock.</div></div></div>
      <div style="display:flex;gap:8px;padding:0 16px 14px">
        ${AUTH_WHO ? `<button class="who-pick on" onclick="signedInMenu()">Signed in as ${AUTH_NAME[AUTH_WHO]}</button>` : `<button class="who-pick${who==='jack'?' on':''}" onclick="setWhoAmI('jack')">This is Jack's computer</button>
        <button class="who-pick${who==='sarah'?' on':''}" onclick="setWhoAmI('sarah')">This is Sarah's computer</button>`}
      </div>
      <div class="set-sub" style="padding:0 16px 14px">${loginWho()?`PrepHub is signed in here as <b>${loginWho()==='jack'?'Jack':'Sarah'}</b>. `:''}The app notes which buttons are used, by whom and how long things take, so it can be improved. It never records what anyone types.</div>
      ${who?'':'<div style="padding:0 16px 14px;font-size:11px;color:var(--c-amber)">Not set yet — the app will ask the first time this computer checks something in.</div>'}
    </div>
    <div class="set-card">
      <div class="set-head" style="--sc:var(--c-blue)"><div><div class="set-title">Help and files</div><div class="set-sub">For anybody covering, and the one file Amazon does not send by itself.</div></div></div>
      <div class="set-row"><div><div class="set-rowt">How Removals works</div><div class="set-rows">What to do each day, when a box arrives, and when something goes wrong.</div></div><button class="btn btn-sm" onclick="openGuide()">Open the guide</button></div>
      ${returnsSetting()}
    </div>
    <div class="set-card">
      <div class="set-head" style="--sc:var(--amber)"><div><div class="set-title">Deadlines & timings</div><div class="set-sub">Drives the Active deadline meter, the Expired flag and MSC resubmission dates.</div></div></div>
      <div class="set-grid">
        ${num('internalDeadlineDays','Internal deadline (days)','Your safety buffer. The Active “days left” meter counts down to this — default 55.')}
        ${num('hardDeadlineDays','Amazon hard cutoff (days)','Amazon’s real claim deadline. Past this a claim shows as Expired — default 60.')}
        ${num('mscWaitDays','MSC resubmit wait (days)','Required gap between MSC submissions. Auto-fills the next submit date after a denial — default 30.')}
        ${num('reimbVerifyDays','Reimbursement verify (days)','How long to wait for a reimbursement to land before chasing — default 5.')}
        ${num('caseOpenMaxDays','Chase an open case after (days)','Amazon cases expire quickly with no reply. This is how many days of silence before it comes back into the action list — default 5.')}
        ${num('caseSnoozeDays','Snooze a case for (days)','How long the “Give it N more days” button holds a case back before it returns — default 3.')}
      </div>
      <div class="set-actions"><button class="btn btn-sm" onclick="resetSettings()">Reset to defaults</button></div>
    </div>

    <div class="set-card">
      <div class="set-head" style="--sc:var(--purple)"><div><div class="set-title">Appearance</div><div class="set-sub">Saved on this device.</div></div></div>
      <div class="set-row">
        <div><div class="set-rowt">Theme</div><div class="set-rows">Currently ${isLight?'light mode':'dark mode'}.</div></div>
        <button class="btn btn-sm" onclick="toggleTheme();renderSettings()">Switch to ${isLight?'dark':'light'} mode</button>
      </div>
    </div>

    <div class="set-card">
      <div class="set-head" style="--sc:var(--green)"><div><div class="set-title">Data & sync</div><div class="set-sub">Cloud sync status and local backups.</div></div></div>
      <div class="set-row">
        <div><div class="set-rowt">Cloud sync</div><div class="set-rows">${SUPABASE_READY?'Connected to Supabase — changes sync automatically across devices.':'Offline — changes are saved locally only.'}</div></div>
        <button class="btn btn-sm" onclick="manualSync();flashSaved('Syncing…')">Sync now</button>
      </div>
      <div class="set-row">
        <div><div class="set-rowt">Backups</div><div class="set-rows">${DB.length} removals · ${CASE_LOG.length} case messages in memory. Download a JSON snapshot anytime.</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-sm" onclick="exportRemovals()">Export removals</button><button class="btn btn-sm" onclick="exportCaseLog()">Export case log</button></div>
      </div>
      <div class="set-row">
        <div><div class="set-rowt">Clear case log</div><div class="set-rows">Removes every generated case message. Your removals and their data are not touched.</div></div>
        <button class="btn btn-sm btn-red" onclick="appConfirm('Every entry in the case log will be removed. This cannot be undone.',()=>{CASE_LOG.slice().forEach(e=>CASE_LOG_GONE.add(caseKey(e)));CASE_LOG=[];saveCaseLog();flashSaved('Case log cleared');renderSettings();},{title:'Clear the whole case log?',ok:'Clear it'})">Clear log</button>
      </div>
    </div>`;
}

