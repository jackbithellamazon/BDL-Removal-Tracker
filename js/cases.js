// PREFILL CASE FROM REIMB PAGE --
function prefillCase(id) {
  const sel = document.getElementById('cg-removal');
  if (!sel) return;
  // Rebuild dropdown first to make sure the option exists
  loadCaseDropdown();
  // Now set the value and trigger change
  sel.value = id;
  if (sel.value !== id) {
    // Option not found - try again after a tick
    setTimeout(() => { loadCaseDropdown(); sel.value = id; onCgRemovalChange(); }, 100);
  } else {
    onCgRemovalChange();
  }
}

function delR(id) {
  const r = DB.find(x=>x.id===id);
  if (!r) return;
  // Use a styled confirmation modal instead of browser confirm
  let existing = document.getElementById('delete-confirm-overlay');
  if (existing) existing.remove();
  const overlay = document.createElement('div');
  overlay.id = 'delete-confirm-overlay';
  overlay.className = 'overlay';
  overlay.style.zIndex = '9999';
  overlay.innerHTML = `
    <div class="modal" style="max-width:420px;text-align:center;padding:28px 24px">
      <div style="width:48px;height:48px;border-radius:50%;background:var(--red-bg);border:2px solid var(--red);display:flex;align-items:center;justify-content:center;margin:0 auto 16px">
        <svg viewBox="0 0 24 24" fill="none" style="width:22px;height:22px;color:var(--red)"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </div>
      <div style="font-size:15px;font-weight:800;color:var(--text);margin-bottom:8px">Delete this removal?</div>
      <div style="font-size:12px;color:var(--text2);margin-bottom:4px;font-weight:600">${r.name.length>60?r.name.slice(0,60)+'…':r.name}</div>
      <div style="font-size:11px;color:var(--red);margin-bottom:24px;font-weight:600">This cannot be undone. All MSC attempts and case history will be lost.</div>
      <div style="display:flex;gap:10px;justify-content:center">
        <button onclick="document.getElementById('delete-confirm-overlay').remove()" style="flex:1;background:var(--bg4);border:1px solid var(--border2);color:var(--text2);border-radius:8px;padding:9px 16px;font-size:13px;font-weight:600;cursor:pointer">Cancel</button>
        <button onclick="confirmDelR('${id}')" style="flex:1;background:var(--red);border:none;color:white;border-radius:8px;padding:9px 16px;font-size:13px;font-weight:700;cursor:pointer">Yes, delete</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', e => { if(e.target===overlay) overlay.remove(); });
}

function confirmDelR(id) {
  document.getElementById('delete-confirm-overlay')?.remove();
  if (SUPABASE_READY && window.sbClient) deleteFromSupabase(id);
  DB = DB.filter(x=>x.id!==id);
  closeModal('detail-overlay');
  renderPage(CURRENT_PAGE);
}

// ── Take off the queue ──────────────────────────────────────────────────────
// Sarah, 28 Aug: "those marked Check Discord no longer need a case opened — most
// of them are duplicates or already reimbursed. How do I delete them?"
//
// She should not delete them, and the delete confirm already says why: every MSC
// attempt and case is lost, out of a shared table, with no undo. The record IS
// the proof we did not claim the same unit twice — the day Amazon asks about a
// double claim, a deleted row answers nothing.
//
// So this does the thing she actually wants, using statuses the app already has,
// and makes her reason part of the record instead of a note in Discord.
const OFFQ_REASONS = [
  { v:'alreadyreimbursed', l:'Already reimbursed',        d:'Amazon has paid for this one' },
  { v:'alreadyreimbursed', l:'Duplicate of another claim', d:'Same unit is claimed on another record', dup:true },
  { v:'na',                l:'Not applicable',             d:'Never a real claim' },
];
let OFFQ_PICK = 0;

// Settled records for the same item on the same removal. This is what makes
// "duplicate" checkable instead of a hunch — and its ABSENCE is the warning.
function offQueueTwins(r) {
  return DB.filter(x => x.id !== r.id && x.asin === r.asin && x.oid === r.oid
    && (x.status === 'reimbursed' || x.status === 'alreadyreimbursed'));
}

function offQPick(i) { OFFQ_PICK = i; offQPaint(); }
function offQPaint() {
  document.querySelectorAll('.offq-opt').forEach((el, i) => el.classList.toggle('on', i === OFFQ_PICK));
  const w = document.getElementById('offq-warn');
  if (w) w.style.display = (OFFQ_REASONS[OFFQ_PICK].dup && w.dataset.notwin === '1') ? '' : 'none';
}

function openOffQueue(id) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const twins = offQueueTwins(r);
  const left  = (typeof hardDaysLeft === 'function') ? hardDaysLeft(r) : null;
  OFFQ_PICK = twins.length ? 1 : 0;   // a real twin exists, so "duplicate" is the likely answer

  appDialog('', {
    tone:'ask', title:'Take this off the queue', ok:'Take it off', cancel:'Cancel',
    onClose: yes => { if (yes) applyOffQueue(id); }
  });
  const msg = document.querySelector('.dlg-msg'); if (!msg) return;
  const esc = s => String(s == null ? '' : s).replace(/</g,'&lt;').replace(/"/g,'&quot;');

  // The warning only fires where "duplicate" would be WRONG: nothing else on this
  // removal has ever been paid for this item, and the claim window is still open.
  // It never blocks — Sarah can see something the database cannot.
  const noTwin = !twins.length && left !== null && left > 0;

  msg.innerHTML = `
    <div class="offq-item">${esc((r.name||'').slice(0,64))}${(r.name||'').length>64?'…':''}
      <span class="offq-sub">${qtyOf(r)} unit${qtyOf(r)!==1?'s':''} · removal ${esc(r.oid||'—')}</span></div>
    ${twins.length ? `<div class="offq-twin">✓ ${twins.length} record${twins.length!==1?'s':''} for this
      item on the same removal ${twins.length!==1?'have':'has'} already been settled
      — ${fmtMoney(twins.reduce((s,x)=>s+Number(x.ramt||0),0))} paid.</div>` : ''}
    <div class="offq-k">Why is it coming off?</div>
    ${OFFQ_REASONS.map((o,i)=>`<div class="offq-opt${i===OFFQ_PICK?' on':''}" onclick="offQPick(${i})">
        <span class="offq-dot"></span><span><b>${o.l}</b><span class="offq-d">${o.d}</span></span></div>`).join('')}
    <div id="offq-warn" data-notwin="${noTwin?'1':'0'}" class="offq-warn" style="display:none">
      ⚠ Nothing else on removal ${esc(r.oid||'—')} has been paid for this item, and there
      ${left===1?'is':'are'} <b>${left} day${left!==1?'s':''}</b> left on the claim window.
      If it really is a duplicate, carry on — but this is the shape of a live claim.</div>
    <div class="offq-k" style="margin-top:13px">Reason — in your own words</div>
    <textarea id="offq-note" class="offq-note" rows="2"
      placeholder="e.g. already on history, paid on the claim for this removal"></textarea>
    <div class="offq-foot">It stays in History under <b>Already reimb.</b> or <b>N/A</b>, with this
      reason in the audit log. Nothing is deleted and the money totals do not move.</div>`;
  offQPaint();
  setTimeout(()=>{ try{ document.getElementById('offq-note').focus(); }catch(e){} }, 60);
}

function applyOffQueue(id) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const opt  = OFFQ_REASONS[OFFQ_PICK] || OFFQ_REASONS[0];
  const note = (document.getElementById('offq-note')?.value || '').trim();

  // The reason is the whole point — without it this is just a quieter delete.
  if (!note) {
    appDialog('Put the reason in before it comes off.\n\nIn six months "why was there never a claim on this?" '
      + 'has to answer itself, and only your wording can do that.', { tone:'need', title:'Reason first' });
    setTimeout(()=>openOffQueue(id), 10);
    return;
  }

  const now = new Date().toISOString();
  const from = r.status;
  r.status = opt.v;
  r.status_changed_at = now;
  if (!Array.isArray(r.status_log)) r.status_log = [];
  r.status_log.push(`${now} | ${from} → ${opt.v} (${opt.l}) | ${note} | off the queue by ${whoLabel()}`);

  if (SUPABASE_READY && window.sbClient) {
    updateInSupabase(id, { status: r.status, status_changed_at: now, status_log: r.status_log });
  }
  closeModal('detail-overlay');
  renderPage(CURRENT_PAGE);
  updateBadges();
  flashSaved(`Off the queue — ${opt.l}, kept in History`);
}

// CASE LOG --
// The whole log is one row in the cloud, so saving it means replacing it. Before
// v11.5 each computer wrote its own copy over the other's. Now every save reads
// the cloud first, adds what is missing, and only writes if nobody else has
// written in between. If the cloud cannot be read, nothing is written at all.
let CASE_LOG_DIRTY = false, CASE_LOG_BUSY = false;
const CASE_LOG_GONE = new Set();          // entries deleted on purpose here
const caseKey = e => e.id != null ? 'i' + e.id + '|' + (e.removalId || e.removalOid || '') : 't' + e.ts + '|' + String(e.message || '').slice(0, 60);
function readCaseLogRow(row) {
  if (!row) return [];
  const v = typeof row.data === 'string' ? JSON.parse(row.data || '[]') : row.data;
  if (!Array.isArray(v)) throw new Error('case log is not a list');
  return v;
}
function mergeCaseLog(theirs, mine) {
  const by = new Map();
  [...theirs, ...mine].forEach(e => {
    if (!e || CASE_LOG_GONE.has(caseKey(e))) return;
    const k = caseKey(e), have = by.get(k);
    if (!have || String(e.up || e.ts || '') >= String(have.up || have.ts || '')) by.set(k, e);
  });
  return [...by.values()].sort((a, b) => new Date(a.ts) - new Date(b.ts));
}
function saveCaseLog() { CASE_LOG_DIRTY = true; return flushCaseLog(); }
async function flushCaseLog() {
  if (!CASE_LOG_DIRTY || CASE_LOG_BUSY || !SUPABASE_READY || !window.sbClient) return !CASE_LOG_DIRTY;
  CASE_LOG_BUSY = true;
  try {
    for (let go = 0; go < 4; go++) {
      const { data, error } = await window.sbClient.from('case_log').select('*').eq('id', 'main');
      if (error) throw error;
      const row = data && data[0];
      CASE_LOG = mergeCaseLog(readCaseLogRow(row), CASE_LOG);
      CASE_LOG_DIRTY = false;           // anything added from here on sets it again
      const pack = { data: JSON.stringify(CASE_LOG), updated_at: new Date().toISOString() };
      const T = window.sbClient.from('case_log');
      const res = row
        ? await (row.updated_at ? T.update(pack).eq('id', 'main').eq('updated_at', row.updated_at) : T.update(pack).eq('id', 'main')).select('id')
        : await T.insert([{ id: 'main', ...pack }]);
      if (res.error) { CASE_LOG_DIRTY = true; throw res.error; }
      if (!row || (res.data && res.data.length)) { if (!CASE_LOG_DIRTY) return true; continue; }
      CASE_LOG_DIRTY = true;            // somebody wrote in between: read again
    }
  } catch (e) {
    CASE_LOG_DIRTY = true;
    console.error('Case log not saved yet:', e);
  } finally { CASE_LOG_BUSY = false; }
  return false;                         // tried again before every 30-second refresh
}
function dropCaseLogEntry(e) {
  if (!e) return;
  CASE_LOG_GONE.add(caseKey(e));
  CASE_LOG = CASE_LOG.filter(x => x !== e && caseKey(x) !== caseKey(e));
  return saveCaseLog();
}

async function loadCaseLog() {
  if (!(SUPABASE_READY && window.sbClient)) return;
  try {
    const { data, error } = await window.sbClient.from('case_log').select('*').eq('id', 'main');
    if (error) throw error;
    CASE_LOG = mergeCaseLog(readCaseLogRow(data && data[0]), CASE_LOG);
  } catch (e) {
    console.error('Case log could not be read, so it will not be written over:', e);
  }
}

// ── Case log ─────────────────────────────────────────────────────────────────
// Rewritten. It was a day-by-day archive: you could read what was sent, but not
// answer any of the questions that matter — did this case get paid, has this
// removal been cased before, where is the claim now.
//
// The audit found 21 removals cased more than once (44 extra cases) and day
// grouping scattered them, so nobody could see it. It now groups by REMOVAL,
// joins each case back to its claim, and shows the outcome and the money.
let CASELOG_VIEW = 'removal';   // removal | day
let CASELOG_FILTER = 'all';     // all | repeat | open | paid

function caseLogJoin() {
  // Attach the live claim to each logged case. The claim id is exact and is
  // stored on everything logged from now on; older entries fall back to the
  // order ID *and the product name*, which is what separates two different
  // items that came back in the same box.
  return (CASE_LOG || []).map((e, i) => {
    let rec = null;
    if (e.removalId) rec = DB.find(x => x.id === e.removalId) || null;
    if (!rec && e.removalOid) {
      const sameOrder = DB.filter(x => String(x.oid || '') === String(e.removalOid));
      const nm = String(e.removalName || '').trim();
      rec = sameOrder.find(x => String(x.name || '').trim() === nm)
         || (sameOrder.length === 1 ? sameOrder[0] : null);
    }
    return { e, i, rec };
  });
}
// The key a logged case is grouped under. Two products from one box must never
// collapse into a single row.
function caseLogKey(j) {
  if (j.rec) return 'r:' + j.rec.id;
  const nm = String(j.e.removalName || '').trim().toLowerCase();
  return 'o:' + (j.e.removalOid || '?' + j.i) + '|' + nm;
}
function caseOutcome(rec) {
  if (!rec) return { key:'gone',  label:'Removal not found', color:'var(--text3)' };
  if (rec.status === 'reimbursed' && Number(rec.ramt||0) > 0)
    return { key:'paid', label:'Paid ' + fmtMoney(Number(rec.ramt)), color:'var(--c-green)' };
  if (HIST_STATUSES.includes(rec.status))
    return { key:'closed', label:(STATE_CONFIG[rec.status]||{}).label || rec.status, color:'var(--text2)' };
  return { key:'open', label:(STATE_CONFIG[rec.status]||{}).label || rec.status, color:'var(--c-amber)' };
}

function renderCaseLog() {
  const el = document.getElementById('caselog-body');
  const stats = document.getElementById('caselog-stats');
  const q = (document.getElementById('caselog-search')?.value || '').toLowerCase().trim();

  if (!CASE_LOG.length) {
    if (stats) stats.textContent = '';
    el.innerHTML = `<div style="text-align:center;padding:60px;font-size:12px;color:var(--text3)">No cases generated yet — use the Case Generator to create your first message.</div>`;
    return;
  }

  const joined = caseLogJoin().filter(({e}) => {
    if (!q) return true;
    const hay = [e.removalName, e.removalOid, e.caseId, e.message, ...(e.issues||[]).map(x=>x.label+' '+(x.txt||x.note||''))].join(' ').toLowerCase();
    return hay.includes(q);
  });

  // ── Headline numbers, because 207 cases with no total is just a pile ──
  const byOid = {};
  joined.forEach(j => { const k = caseLogKey(j); (byOid[k] = byOid[k] || []).push(j); });
  const groups = Object.values(byOid);
  const repeats = groups.filter(g => g.length > 1);
  const recovered = groups.reduce((sum,g) => {
    const rec = g.find(x=>x.rec)?.rec;
    return sum + (rec && rec.status==='reimbursed' ? Number(rec.ramt||0) : 0);
  }, 0);
  const openNow = groups.filter(g => caseOutcome(g.find(x=>x.rec)?.rec).key === 'open').length;

  document.getElementById('caselog-kpis').innerHTML = `
    <div class="cl-kpi"><span class="cl-kpi-v">${joined.length}</span><span class="cl-kpi-l">cases raised</span></div>
    <div class="cl-kpi"><span class="cl-kpi-v">${groups.length}</span><span class="cl-kpi-l">removals</span></div>
    <div class="cl-kpi${repeats.length?' warn':''}"><span class="cl-kpi-v">${repeats.length}</span><span class="cl-kpi-l">cased more than once</span></div>
    <div class="cl-kpi"><span class="cl-kpi-v" style="color:var(--c-amber)">${openNow}</span><span class="cl-kpi-l">still open</span></div>
    <div class="cl-kpi"><span class="cl-kpi-v" style="color:var(--c-green)">${fmtMoney(recovered)}</span><span class="cl-kpi-l">recovered on cased claims</span></div>`;

  document.getElementById('caselog-filters').innerHTML = [
    ['all','All',groups.length],
    ['repeat','Cased more than once',repeats.length],
    ['open','Still open',openNow],
    ['paid','Paid',groups.filter(g=>caseOutcome(g.find(x=>x.rec)?.rec).key==='paid').length],
  ].map(([v,l,n]) => `<button class="chip${CASELOG_FILTER===v?' on':''}" onclick="setCaseLogFilter('${v}')">${l} ${n}</button>`).join('')
   + `<div class="seg" style="margin-left:auto">
        <button class="${CASELOG_VIEW==='removal'?'on':''}" onclick="setCaseLogView('removal')">By removal</button>
        <button class="${CASELOG_VIEW==='day'?'on':''}" onclick="setCaseLogView('day')">By day</button>
      </div>`;

  if (stats) stats.textContent = q ? `${joined.length} of ${CASE_LOG.length} shown` : `${CASE_LOG.length} case${CASE_LOG.length!==1?'s':''} logged`;

  paintDraftHabits();

  // ── The rows ────────────────────────────────────────────────────────────
  const caseRow = ({e,i}) => {
    const ts = new Date(e.ts);
    const when = isNaN(ts) ? '' : ts.toLocaleDateString('en-GB',{day:'2-digit',month:'short'}) + ' · ' + ts.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
    const issues = e.issues||[];
    const tags = issues.map(x=>`<span class="cl-issue-tag">${x.label}</span>`).join('');
    const notes = issues.map(x=>x.txt||x.note).filter(Boolean).join(' · ');
    return `<div class="cl-case" id="cl-${i}">
      <div class="cl-case-hd" onclick="toggleCaseLog(${i})">
        <span class="cl-chevron">›</span>
        <span class="cl-when">${when}</span>
        <span class="cl-tagwrap">${e.caseId ? `<span class="cl-caseid">Case ${esc(e.caseId)}</span>` : `<span class="cl-caseid none">${e.copied === false ? 'written, copy was blocked' : 'copied, no case ID yet'}</span>`}${tags}</span>
        <span class="cl-notepeek">${esc((notes||'').slice(0,60))}</span>
        <button class="cl-copy-btn" onclick="event.stopPropagation();copyCaseLogEntry(${i},this)">Copy</button>
      </div>
      <div class="cl-body">
        ${e.draft ? draftDiffHtml(e) : `<div class="cl-msg">${esc(e.message)}</div>`}
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn btn-sm btn-blue" onclick="copyCaseLogEntry(${i},this)">📋 Copy message</button>
          <button class="btn btn-sm btn-red" onclick="deleteCaseLogEntry(${i})">Delete entry</button>
        </div>
      </div>
    </div>`;
  };

  if (CASELOG_VIEW === 'day') {
    const byDay = {}, order = [];
    joined.sort((a,b)=> new Date(b.e.ts) - new Date(a.e.ts)).forEach(j=>{
      const d = new Date(j.e.ts);
      const k = isNaN(d) ? 'Undated' : d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
      if(!byDay[k]){ byDay[k]=[]; order.push(k); }
      byDay[k].push(j);
    });
    el.innerHTML = order.map(k=>`<div class="cl-day">
      <div class="cl-day-hdr"><span class="cl-day-date">${k}</span><span class="cl-day-line"></span><span class="cl-day-count">${byDay[k].length} case${byDay[k].length!==1?'s':''}</span></div>
      <div class="cl-list">${byDay[k].map(caseRow).join('')}</div></div>`).join('');
    return;
  }

  // Grouped by removal — newest activity first
  const shown = groups.filter(g=>{
    const o = caseOutcome(g.find(x=>x.rec)?.rec).key;
    if (CASELOG_FILTER==='repeat') return g.length>1;
    if (CASELOG_FILTER==='open')   return o==='open';
    if (CASELOG_FILTER==='paid')   return o==='paid';
    return true;
  }).sort((a,b)=> new Date(b[0].e.ts) - new Date(a[0].e.ts));

  if (!shown.length) { el.innerHTML = `<div style="text-align:center;padding:50px;font-size:12px;color:var(--text3)">Nothing matches that filter.</div>`; return; }

  el.innerHTML = shown.map(g=>{
    const first = g[0], rec = g.find(x=>x.rec)?.rec;
    const out = caseOutcome(rec);
    const cases = g.sort((a,b)=> new Date(b.e.ts) - new Date(a.e.ts));
    const latest = new Date(cases[0].e.ts);
    const money = rec ? cogVal(rec)*qtyOf(rec) : 0;
    return `<div class="cl-group${g.length>1?' repeat':''}">
      <div class="cl-group-hd">
        <div class="cl-group-main">
          <div class="cl-group-name">${first.e.removalName||'Unknown product'}</div>
          <div class="cl-group-sub">
            ${first.e.removalOid?`<span class="cl-oid">${first.e.removalOid}</span>`:'<span class="cl-oid">no order ID</span>'}
            ${rec&&rec.rmv_code?`<span class="cl-code">${rec.rmv_code}</span>`:''}
            ${money>0?`<span>${fmtMoney(money)} at stake</span>`:''}
            <span>latest ${isNaN(latest)?'':latest.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})}</span>
          </div>
        </div>
        ${g.length>1?`<span class="cl-repeat">${g.length} cases on this removal</span>`:''}
        <span class="cl-outcome" style="--oc:${out.color}">${out.label}</span>
        ${rec?`<button class="btn btn-sm" onclick="navTo('reimb');setTimeout(()=>{const s=document.getElementById('search-reimb');if(s){s.value='${(first.e.removalOid||'').replace(/'/g,'')}';filterReimbCards();}},60)">Open claim →</button>`:''}
      </div>
      <div class="cl-cases">${cases.map(caseRow).join('')}</div>
    </div>`;
  }).join('');
}
function setCaseLogView(v){ CASELOG_VIEW=v; renderCaseLog(); }
function setCaseLogFilter(v){ CASELOG_FILTER=v; renderCaseLog(); }

function toggleCaseLog(idx) {
  const el = document.getElementById(`cl-${idx}`);
  if(el) el.classList.toggle('open');
}

function expandAllCaseLog(open) {
  document.querySelectorAll('#caselog-body .cl-entry').forEach(el=>el.classList.toggle('open', open));
}

function copyCaseLogEntry(idx, btn) {
  const entry = CASE_LOG[idx];
  if(!entry) return;
  copyToClipboard(entry.message).then(ok=>{
    if(btn){ const o=btn.textContent; btn.textContent = ok ? '✓ Copied' : '⚠ select it';
             setTimeout(()=>btn.textContent=o,1400); }
  });
}

function deleteCaseLogEntry(idx) {
  appConfirm('This entry will be removed from the case log.', () => {
    dropCaseLogEntry(CASE_LOG[idx]);
    renderCaseLog();
  }, {title:'Delete this entry?', ok:'Delete it'});
}

// CASE GENERATOR --
function toggleIssueBox(id) { /* boxes retired — the quote block carries the wording */ }

function loadCaseDropdown() {
  const sel = document.getElementById('cg-removal');
  if(!sel) return;
  const cur = sel.value;
  // Claims whose MSC is agreed but no case exists come FIRST — they are the
  // reason anyone opens this page. Everything else follows underneath.
  const live = DB.filter(r=>!HIST_STATUSES.includes(r.status));
  const due  = live.filter(r=>['mscapproved','mscreduced'].includes(r.status) && !(r.cases&&r.cases.length));
  const rest = live.filter(r=>!due.includes(r));
  const opt = r=>`<option value="${r.id}">${r.name} -- ${r.oid||r.asin}</option>`;
  sel.innerHTML = `<option value="">Choose removal...</option>`
    + (due.length?`<optgroup label="Needs a case — MSC agreed (${due.length})">${due.map(opt).join('')}</optgroup>`:'')
    + `<optgroup label="Everything else">${rest.map(opt).join('')}</optgroup>`;
  // Restore the selection WITHOUT resetting the form — re-running the reset here
  // wiped Sarah's ticks and edits every time she flipped to another page and back.
  if(cur) sel.value = cur;

  // The queue, as one-click chips. Click one and the whole form fills itself.
  const box = document.getElementById('cg-needs');
  if (box) box.innerHTML = due.length ? `
    <div class="cgn-hd">Needs a case — Amazon has agreed the MSC on these:</div>
    <div class="cgn-row">${due.map(r=>`
      <button class="cgn-chip" onclick="prefillCase('${r.id}')">
        <b>${(r.name||'').slice(0,34)}</b>
        <span>${fmtMoney(cogVal(r)*qtyOf(r))} · ${(STATE_CONFIG[r.status]||{}).label||r.status}</span>
      </button>`).join('')}</div>`
    : `<div class="cgn-none">Nothing waiting — no agreed MSC is missing its case.</div>`;
}

// Called on blur from the three fields she keys in by hand.
function cgSaveBack(field, el) {
  const rid = document.getElementById('cg-removal').value;
  const r = DB.find(x => x.id == rid);
  const v = (el.value || '').trim();
  if (!r || !v || String(r[field] || '') === v) return;
  r[field] = v;
  if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, { [field]: v });
  logActivity(r, `${field === 'lpn' ? 'LPN' : field === 'shipid' ? 'shipment ID' : field === 'oid' ? 'removal order ID' : 'tracking'} saved from the case generator`);
  flashSaved('Saved to the removal');
}

// ── Case generator assistance ────────────────────────────────────────────────
// From auditing 207 real cases: 150 of 287 free-text entries were under 20
// characters ("Missing item", "missing", "Missing shaver"), 21 removals were
// cased more than once with no way of knowing, and the LPN / shipment / tracking
// were retyped every single time. Everything below is aimed at those.

// Jack's own wording almost always names the fault. Ticking the box from it
// means she confirms rather than decides — and "Missing item" is 75% of cases.
// ── Reading Jack's message properly: LINE BY LINE ───────────────────────────
// The old reader ran regexes over the whole blob, which meant "LPN attached"
// was ignored, "This is a test" went to Amazon inside a parenthesis, and his
// first word was sometimes deleted by a tidy-up regex. This one classifies each
// LINE: evidence-meta (LPN / tracking slip states), bare counts, claim counts,
// chatter, or substance. Substance is quoted VERBATIM — the only permitted
// transformation of Jack's words is dropping a whole line, never editing one.
// Every decision is recorded so Sarah sees it and can undo it.
