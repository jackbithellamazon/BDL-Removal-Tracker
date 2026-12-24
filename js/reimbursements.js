// REIMBURSEMENTS PAGE --
const MSC_STATUS_LIST = [
  {v:'all',          l:'All',                  cls:'',               border:'var(--border2)'},
  {v:'overdue',      l:'Overdue re-updates',   cls:'sb-mscdenied',   border:'var(--red)'},
  // ── Workflow order: Discord → MSC pipeline → outcomes → post-MSC ──
  {v:'checkdiscord', l:'Check Discord',        cls:'sb-checkdiscord',border:'var(--c-purple)'},
  {v:'mscsubmit',    l:'MSC submitted',        cls:'sb-mscsubmit',   border:'var(--c-blue)'},
  {v:'mscreview',    l:'MSC under review',     cls:'sb-mscreview',   border:'var(--c-amber)'},
  {v:'mscneedsdoc',  l:'Needs document',       cls:'sb-mscneedsdoc', border:'var(--c-purple)'},
  {v:'mscapproved',  l:'MSC approved',         cls:'sb-mscapproved', border:'var(--c-green)'},
  {v:'mscreduced',   l:'Reduced MSC approved', cls:'sb-mscreduced',  border:'var(--c-green)'},
  {v:'mscdenied',    l:'MSC denied',           cls:'sb-mscdenied',   border:'var(--red)'},
  {v:'caseopen',     l:'Case opened',          cls:'sb-caseopen',    border:'var(--c-cyan)'},
  {v:'reimbpending', l:'Reimbursement pending',cls:'sb-reimbpending',border:'var(--c-cyan-alt)'},
  // "Waiting on you" only read correctly over Jack's shoulder. Sarah uses this
  // board more than he does, and to her "you" meant herself — the exact opposite.
  {v:'needsjack',    l:'Waiting on Jack',      cls:'sb-needsjack',   border:'var(--c-pink)'},
  {v:'escalated',    l:'Escalated to Jack',    cls:'sb-escalated',   border:'var(--c-pink)'},
  {v:'mdsent',       l:'Awaiting MD response', cls:'sb-mdsent',      border:'var(--c-purple-alt)'},
];
const MSC_BORDER = Object.fromEntries(MSC_STATUS_LIST.map(s=>[s.v,s.border]));

// STATE CONFIG --
const STATE_CONFIG = {
  checkdiscord: {color:'var(--c-purple)', bar:10,  step:1, label:'Check Discord',       alert:{color:'#0d0a1f',border:'var(--c-purple)',text:'📱 Check Discord for Jack\'s photos, LPN and damage notes',btn:null}},
  mscsubmit:    {color:'var(--c-blue)', bar:35,  step:2, label:'MSC submitted',       alert:null},
  mscreview:    {color:'var(--c-amber)', bar:55,  step:3, label:'MSC under review',    alert:null},
  mscapproved:  {color:'var(--c-green)', bar:80,  step:4, label:'MSC approved',        alert:null},
  mscreduced:   {color:'var(--c-amber)', bar:80,  step:4, label:'Reduced MSC approved',alert:{color:'#1a1000',border:'var(--c-amber)',text:'⚠ Reduced MSC -- open a case to claim or appeal',btn:null}},
  mscdenied:    {color:'var(--red)', bar:0,   step:4, label:'MSC denied',          alert:{color:'#180303',border:'var(--red)',text:'✗ MSC rejected — Amazon requires a wait before it can be updated',btn:null}},
  mscneedsdoc:  {color:'var(--c-purple)', bar:35,  step:2, label:'Needs document',      alert:{color:'#0d0620',border:'var(--c-purple)',text:'📄 Document required -- find invoice in purchase sheet',btn:null}},
  // bar/step deliberately left where the claim already was in spirit — this is a
  // pause on somebody else, not progress. Sarah cannot move it, so it never sits
  // in her queue (naturalRank sends it to Jack's section, same as escalated).
  needsjack:    {color:'var(--c-pink)', bar:35,  step:2, label:'Waiting on Jack',     alert:{color:'#2d1028',border:'var(--c-pink)',text:'⏸ Blocked on Jack — he sends what was asked for, then this goes straight back to Sarah',btn:null}},
  escalated:    {color:'var(--c-pink)', bar:60,  step:3, label:'Escalated to Jack',   alert:{color:'#2d1028',border:'var(--c-pink)',text:'⬆ With Jack — he reviews and emails the MD, then confirms on Discord',btn:null}},
  mdsent:       {color:'var(--c-purple-alt)', bar:70,  step:3, label:'Awaiting MD response',alert:{color:'#1d1233',border:'var(--c-purple-alt)',text:'✉ Jack has emailed the MD — watch the Case Log for the response',btn:null}},
  caseopen:     {color:'var(--c-cyan)', bar:100, step:5, label:'Case opened',         alert:null},
  reimbpending: {color:'var(--c-cyan-alt)', bar:100, step:5, label:'Reimbursement pending',alert:{color:'#0a2027',border:'var(--c-cyan-alt)',text:'⏳ Waiting for reimbursement to appear in Amazon (3–5 days)',btn:null}},
  reimbursed:   {color:'var(--c-green)', bar:100, step:5, label:'Reimbursed',          alert:null},
};

// Default is the action ladder — Jack: "the default is order of action".
let REIMB_SORT = 'action';

function setReimbSort(s) { REIMB_SORT = s; renderReimb(); }

// ── Is the Discord bot still alive? ──────────────────────────────────────────
// The bot's real failure mode is not a crash, it is a QUIET death: links simply
// stop appearing and nobody notices for a week, by which time a month of claims
// have no evidence. It stamps removals_bot_status every minute; this reads that
// stamp so a dead bot is obvious within the hour instead of at the next audit.
//
// Deliberately invisible until the bot has run at least once, so it is not a
// permanent amber warning on a setup that was never switched on.
let BOT_STATUS = null;
async function pollBotStatus() {
  if (!window.sbClient) return;
  try {
    const { data, error } = await window.sbClient
      .from('removals_bot_status').select('*').eq('id', 'discord').limit(1);
    if (error) return;                       // table missing / not set up yet — stay silent
    BOT_STATUS = (data && data[0]) || null;
    updateDiscordSidebar();
  } catch (e) { /* never let this break the page */ }
}
// The sidebar dot mirrors the heartbeat and the badge counts parked messages —
// a dead bot or waiting evidence is visible from any page, not just Reimbursements.
async function discordCheckNow() {
  const sub = document.getElementById('discord-bar-sub');
  if (sub) sub.textContent = 'checking\u2026';
  await pollBotStatus();
  await pollUnmatched();
  if (CURRENT_PAGE === 'reimb') renderReimb();
  flashSaved('Checked \u2014 ' + (UNMATCHED_EVIDENCE.length
    ? UNMATCHED_EVIDENCE.length + ' waiting to be placed'
    : 'nothing waiting'));
}
function updateDiscordSidebar() {
  const sub = document.getElementById('discord-bar-sub');
  if (sub) {
    const b = botState();
    const n = UNMATCHED_EVIDENCE.length;
    sub.textContent = UNMATCHED_ERROR ? 'cannot read the queue'
      : n ? `${n} waiting to be placed`
      : b ? `last check ${b.ago}` : 'no check-in yet';
  }
  const dot = document.getElementById('nav-discord-dot');
  const badge = document.getElementById('nav-discord-badge');
  if (dot) {
    const b = botState();                      // same thresholds as the strip
    dot.className = 'nav-dot-bot' + (b ? ' ' + b.state : '');
  }
  if (badge) {
    const n = UNMATCHED_EVIDENCE.length;
    badge.style.display = n ? '' : 'none';
    badge.textContent = n;
  }
}
// The bot runs on a SCHEDULE, not continuously — Railway wakes it, it reads the
// channel, it exits. So a gap since the last check-in is normal by definition:
// halfway between two runs the gap is 45 minutes and nothing is wrong. Judging
// it against a "should have pinged a minute ago" clock turned every ordinary
// afternoon amber, which is how a warning light stops meaning anything.
//
// Healthy is therefore "has not missed two runs in a row". The failure worth
// shouting about is the quiet death that lasts half a day, not a late tick.
const BOT_EVERY_MIN = 90;
function botState() {
  if (!BOT_STATUS || !BOT_STATUS.last_seen) return null;   // never run — stay invisible
  const seen = new Date(BOT_STATUS.last_seen);
  if (isNaN(seen)) return null;
  const mins = Math.max(0, Math.floor((Date.now() - seen) / 60000));
  const state = mins <= BOT_EVERY_MIN * 2 + 15 ? 'ok'
              : mins <= BOT_EVERY_MIN * 6      ? 'warn'
              : 'dead';
  const ago = mins < 1 ? 'just now'
            : mins < 60 ? `${mins} min ago`
            : mins < 1440 ? `${Math.floor(mins/60)} hr ago`
            : `${Math.floor(mins/1440)} day${Math.floor(mins/1440)!==1?'s':''} ago`;
  // Deliberately about the BOT's own health, never about message volume — Jack
  // does not post every day, and "quiet" read as "you have not posted lately".
  const label = state === 'ok'   ? `Discord bot running · last check ${ago}`
              : state === 'warn' ? `Discord bot has missed its last few checks · ${ago}`
              : `Discord bot offline for ${ago.replace(/ ago$/,'')} — new posts are not being attached`;
  return { state, mins, ago, label, err: (BOT_STATUS.last_error || '').trim() };
}

// One strip, not two stacked banners. "Is the bot alive" and "here is what the
// bot could not place" are the same subject read twice, and stacked they looked
// like two separate emergencies on a morning where nothing was wrong.
function discordPasteHtml() {
  const um = UNMATCHED_EVIDENCE.length;
  const b  = botState();
  const strip = (b || um) ? `<div class="es-strip">
      ${b ? `<span class="es-bot ${b.state}" title="${b.err ? 'Last error: ' + b.err.replace(/"/g,'&quot;') : `Checks the channel roughly every ${BOT_EVERY_MIN} minutes`}">
        <span class="bot-dot"></span>${b.label}${b.err ? `<span class="bot-err">${b.err.slice(0,50)}</span>` : ''}</span>` : ''}
      <span class="es-sp"></span>
      ${UNMATCHED_ERROR ? `<span class="es-err" title="${esc(UNMATCHED_ERROR)}">⚠ Cannot read the queue — it may not be empty</span>` : ''}
      ${um ? `<button class="es-um" onclick="toggleUnmatched()">
        <span class="es-um-n">${um}</span>${um!==1?'messages need placing':'message needs placing'}
        <span class="es-um-go">${UNMATCHED_OPEN?'Hide':'Sort them \u2192'}</span></button>` : ''}
    </div>` : '';
  // Rows older than the cutover are hidden on purpose, but hiding the fact that
  // they exist made 9 of 11 rows permanently unreachable with nothing to say so.
  const hidden = Math.max(0, UNMATCHED_TOTAL - um);
  const list = (um && UNMATCHED_OPEN) ? `<div class="um-list">
      <div class="um-intro">The bot could not tell which claim these belong to \u2014 the message had no code, or a code no claim is using. Attach each one, or mark it not needed.</div>
      ${UNMATCHED_EVIDENCE.map(x=>umItemHtml(x)).join('')}
      ${hidden ? `<div class="um-hidden">Older posts from before ${fmtDate(EVIDENCE_START)} are not listed (${hidden}) — they went up before codes existed, so there is nothing to match them against.</div>` : ''}</div>` : '';
  return `${strip}${list}
    <div class="dp-toggle"><button class="lnkbtn dp-open" onclick="DP_OPEN=!DP_OPEN;renderReimb()">
      ${DP_OPEN?'\u2715 Close':'\u25c8 Paste a Discord message by hand'}</button>
      <span class="dp-hint">the bot does this automatically \u2014 only needed if it missed one</span></div>
    <div class="dp-wrap" style="${DP_OPEN?'':'display:none'}">
      <div class="dp-head">
        <span class="dp-title" style="color:#7c86f7">\u25c8 Paste from Discord</span>
        <span class="dp-sub">Paste the message and its link \u2014 the A-123 code finds its own claim</span>
      </div>
      <div class="dp-row">
        <textarea class="dp-in" id="dp-input" placeholder="A-123&#10;Shaver is missing. Box arrived fine but there was no shaver inside.&#10;https://discord.com/channels/..."></textarea>
        <button class="btn btn-green" onclick="applyDiscordPaste()" style="align-self:stretch">Attach</button>
      </div>
    </div>`;
}
let UNMATCHED_OPEN = false;
let DP_OPEN = false;   // the paste box is a fallback now the bot exists
function toggleUnmatched(){ UNMATCHED_OPEN = !UNMATCHED_OPEN; renderReimb(); }

function renderReimb() {
  const searchEl = document.getElementById('search-reimb');
  const currentSearch = searchEl ? searchEl.value : '';

  const today = new Date().toISOString().split('T')[0];
  // Show items in REIMB_STATUSES — checking_date required ideally, but if missing
  // still show the item (better visible in wrong place than disappeared entirely)
  const reimb = DB.filter(r => REIMB_STATUSES.includes(r.status));
  
  // Build filter tabs — overdue is a special filter, not a status
  const filterDefs = MSC_STATUS_LIST;
  document.getElementById('reimb-filter-row').innerHTML = filterDefs.map(f=>{
    let count;
    if (f.v==='all') count = reimb.length;
    else if (f.v==='overdue') count = reimb.filter(r=>r.reupdate&&r.reupdate<=today).length;
    else if (f.v==='needsjack') count = reimb.filter(r=>needsJack(r)).length;
    else count = reimb.filter(r=>r.status===f.v).length;
    return `<button class="chip${REIMB_FILTER===f.v?' on':''}" onclick="setReimbFilter('${f.v}')">${f.l}<span class="chip-n">${count}</span></button>`;
  }).join('');

  // Sort bar
  // "Most at risk (oldest)" and "Oldest first" ran the SAME function — two
  // buttons, one behaviour. Risk now means what it says: how little time is left
  // on the 60-day window, biggest money first when two are equally close.
  const sortOpts = [
    {v:'action',  l:'Order of action'},
    {v:'risk',    l:'Most at risk'},
    {v:'oldest',  l:'Checked in — oldest'},
    {v:'newest',  l:'Checked in — newest'},
    {v:'cog',     l:'Money: High → Low'},
    {v:'cog-asc', l:'Money: Low → High'},
    {v:'status',  l:'By stage'},
    {v:'overdue', l:'Most overdue'},
  ];
  const sortEl = document.getElementById('reimb-sort-row');
  if (sortEl) sortEl.innerHTML = sortOpts.map(s=>`
    <button onclick="setReimbSort('${s.v}')" style="font-size:10px;font-weight:${REIMB_SORT===s.v?'800':'500'};padding:3px 10px;border-radius:6px;cursor:pointer;transition:all .12s;border:1px solid ${REIMB_SORT===s.v?'var(--green)':'var(--border)'};background:${REIMB_SORT===s.v?'var(--green-bg)':'var(--bg2)'};color:${REIMB_SORT===s.v?'var(--green)':'var(--text3)'}">
      ${s.l}
    </button>`).join('');

  // Apply sort
  const applySortByAge = (a, b) => (a.checking_date||a.darr||a.dsub||'9999').localeCompare(b.checking_date||b.darr||b.dsub||'9999');
  // Money on a claim is per-unit COG x units — the raw cog field ignores both the
  // SKU-derived cost and the unit count, and 10 of the 72 open claims disagree.
  const _val = r => cogVal(r)*qtyOf(r);
  // Days left before the 60-day window shuts. Already-shut claims sort first:
  // they are the ones that need a decision, not the ones with time in hand.
  const _left = r => deadlineUrgency(r);   // last chance sorts above red
  // Alphabetical status keys put caseopen before checkdiscord and mdsent in the
  // middle — an order that matches nothing. This is the real pipeline order.
  const _stage = r => { const i = MSC_STATUS_LIST.findIndex(x=>x.v===r.status); return i<0 ? 99 : i; };
  const applySort = (arr) => {
    const copy = [...arr];
    // The default. Same ladder the action centre runs on, so the top of this page
    // is the top of her to-do list — biggest money first where two claims are
    // equally urgent. Only the order changes; the cards are untouched.
    if (REIMB_SORT==='action')  return copy.sort((a,b)=>actionRank(a)-actionRank(b) || priTie(a,b));
    if (REIMB_SORT==='risk')    return copy.sort((a,b)=>_left(a)-_left(b) || _val(b)-_val(a));
    if (REIMB_SORT==='oldest')  return copy.sort(applySortByAge);
    if (REIMB_SORT==='newest')  return copy.sort((a,b)=>(b.checking_date||b.darr||b.dsub||'').localeCompare(a.checking_date||a.darr||a.dsub||''));
    if (REIMB_SORT==='cog')     return copy.sort((a,b)=>_val(b)-_val(a));
    if (REIMB_SORT==='cog-asc') return copy.sort((a,b)=>_val(a)-_val(b));
    if (REIMB_SORT==='status')  return copy.sort((a,b)=>_stage(a)-_stage(b) || _val(b)-_val(a));
    if (REIMB_SORT==='overdue') return copy.sort((a,b)=>{
      const da = a.reupdate&&a.reupdate<today ? Math.ceil((new Date()-new Date(a.reupdate))/86400000) : -1;
      const db = b.reupdate&&b.reupdate<today ? Math.ceil((new Date()-new Date(b.reupdate))/86400000) : -1;
      return db - da;
    });
    return copy;
  };

  let rows;
  if (REIMB_FILTER==='all') rows = applySort(reimb);
  else if (REIMB_FILTER==='overdue') rows = applySort(reimb.filter(r=>r.reupdate&&r.reupdate<=today));
  else if (REIMB_FILTER==='needsjack') rows = applySort(reimb.filter(r=>needsJack(r)));
  else rows = applySort(reimb.filter(r=>r.status===REIMB_FILTER));

  // Draw the paste box whatever the filter shows — it is not tied to the list.
  document.getElementById('discord-paste').innerHTML = discordPasteHtml();

  if(!rows.length){
    document.getElementById('reimb-cards').innerHTML=`<div style="text-align:center;padding:60px;font-size:12px;color:var(--text3)">No removals in this filter</div>`;
    return;
  }

  document.getElementById('reimb-cards').innerHTML = rows.map(r => buildReimbCard(r, today)).join('');

  if (currentSearch) {
    const el = document.getElementById('search-reimb');
    if (el) { el.value = currentSearch; filterReimbCards(); }
  }
}

function buildMscSummaryBar(r) {
  const attempts = r.msc_attempts||[];
  if(!attempts.length) return '';
  const last = attempts[attempts.length-1];
  const OLABELS = {'pending':'Pending','approved':'Approved','approved-reduced':'Approved (reduced)','denied':'Denied','review':'Review','error':'Error'};
  const OCOLS = {'pending':'var(--cyan)','approved':'var(--green)','approved-reduced':'var(--amber)','denied':'var(--red)','review':'var(--blue)','error':'var(--red)'};
  const nextDue = last.next_date;
  const daysToNext = nextDue ? Math.ceil((new Date(nextDue)-new Date())/86400000) : null;
  return `<div style="background:var(--bg4);border:1px solid var(--border2);border-radius:6px;padding:5px 10px;font-size:11px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;width:100%;margin-bottom:4px">
    <span style="color:var(--text3)">MSC: ${attempts.length} attempt${attempts.length!==1?'s':''}</span>${reimbAttemptDots({msc_attempts:attempts})}
    <span style="color:${OCOLS[last.outcome]||'var(--text2)'};font-weight:600">${OLABELS[last.outcome]||last.outcome}</span>
    ${last.cog?`<span style="color:var(--amber)">Last COG: ${fmtMoney(last.cog)}</span>`:''}
    ${daysToNext!==null?`<span style="color:${daysToNext<0?'var(--red)':daysToNext<=7?'var(--amber)':'var(--green)'};font-weight:700;margin-left:auto">${daysToNext<0?`${Math.abs(daysToNext)}d overdue`:daysToNext===0?'Due today':`Next in ${daysToNext}d`} (${fmtDate(nextDue)})</span>`:''}
  </div>`;
}

// Maps each status to its single most useful next action for Sarah.
// Uses only existing functions so nothing new can break.
function reimbNextAction(r) {
  const id = r.id;
  const A = {
    checkdiscord: {label:(DB.find(x=>x.id===id)?.msc_attempts||[]).length?'Log MSC result':'Filled COG → start MSC', call:`openAddMsc('${id}')`},
    mscsubmit:    {label:'Log MSC result',         call:`openAddMsc('${id}')`},
    mscreview:    {label:'Log MSC result',         call:`openAddMsc('${id}')`},
    mscapproved:  {label:'Open Seller case',       call:`openAddCase('${id}')`},
    mscreduced:   {label:'Open case / appeal',     call:`openAddCase('${id}')`},
    mscdenied:    {label:'Log MSC resubmit',    call:`openAddMsc('${id}')`},
    mscneedsdoc:  (DB.find(x=>x.id===id)?.invoice_link ? {label:'Log what Amazon says', call:`openMscUpdateLast('${id}')`} : {label:'Add invoice', call:`openDetail('${id}')`}),
    escalated:    {label:'Jack has emailed MD',    call:`markMdSent('${id}')`},
    mdsent:       {label:'MD replied',             call:`openMdResponse('${id}')`},
    caseopen:     {label:'Mark reimbursed',        call:`markReimbursed('${id}')`},
    reimbpending: {label:'Mark reimbursed',        call:`markReimbursed('${id}')`},
  };
  return A[r.status] || null;
}

// Builds the click-to-change status popover. Calls existing changeStatus().
function reimbStatusPopover(r) {
  const COLS = {checkdiscord:'var(--c-purple)',mscsubmit:'var(--c-blue)',mscreview:'var(--c-amber)',mscneedsdoc:'var(--c-purple)',mscapproved:'var(--c-green)',mscreduced:'var(--c-amber)',mscdenied:'var(--red)',caseopen:'var(--c-cyan)',reimbpending:'var(--c-cyan-alt)',escalated:'var(--c-pink)',mdsent:'var(--c-purple-alt)'};
  const pills = MSC_STATUS_LIST.filter(s=>s.v!=='all'&&s.v!=='overdue').map(s=>{
    const c = COLS[s.v]||'#888';
    const cur = r.status===s.v;
    return `<div class="rc-pop-pill${cur?' cur':''}" style="background:${withAlpha(c,'1c')};color:${c};border-color:${withAlpha(c,'55')};${cur?'outline-color:'+c:''}" onclick="event.stopPropagation();changeStatus('${r.id}','${s.v}','reimb')"><span class="pd" style="background:${c}"></span>${s.l}</div>`;
  }).join('');
  return `<div class="rc-pop" id="pop-${r.id}" onclick="event.stopPropagation()"><div class="rc-pop-title">Change status</div><div class="rc-pop-grid">${pills}</div></div>`;
}

// Tiny coloured dots showing MSC attempt history outcomes.
// Setting the rejection date is the ONLY input the 30-day rule needs; the eligible
// date is always derived, never typed, so nobody can set a per-case wait by hand.
function setMscRejectionDate(id, val) {
  const r = DB.find(x=>x.id===id); if(!r) return;
  upd(id, 'dmsc_checked', val);
  if (val) {
    const wait = SETTINGS.mscWaitDays || 30;
    const [Y,M,D] = val.slice(0,10).split('-').map(Number);
    if (Y && M && D) upd(id, 'reupdate', new Date(Date.UTC(Y, M-1, D + wait)).toISOString().slice(0,10));
    // keep the latest rejected attempt in step so the ladder and the clock agree
    const att = r.msc_attempts || [];
    for (let i = att.length-1; i >= 0; i--) {
      if (att[i].outcome==='denied' || att[i].outcome==='error') { att[i].denial_date = val; break; }
    }
  }
  renderReimb();
}

// Whole days between two yyyy-mm-dd dates. UTC, so it never lands a day early.
function daysApart(from, to) {
  if (!from || !to) return null;
  const a = String(from).slice(0,10).split('-').map(Number);
  const b = String(to).slice(0,10).split('-').map(Number);
  if (!a[0] || !b[0]) return null;
  return Math.round((Date.UTC(b[0],b[1]-1,b[2]) - Date.UTC(a[0],a[1]-1,a[2]))/86400000);
}

// Discord message links come in several forms: discord.com, the older
// discordapp.com, and the canary/ptb builds. 34 saved links used discordapp.com
// and were being read as "no evidence" purely because of the domain.
function hasDiscordLink(v) { return /(^|\/\/)(canary\.|ptb\.)?discord(app)?\.com\/channels\//i.test(String(v||'')); }

function reimbAttemptDots(r) {
  const att = r.msc_attempts||[];
  if (att.length<2) return '';
  const OC = {pending:'var(--c-cyan)',approved:'var(--c-green)','approved-reduced':'var(--c-amber)',denied:'var(--red)',review:'var(--c-blue)',error:'var(--red)'};
  const dots = att.map(a=>`<span class="rc-att-dot" style="background:${OC[a.outcome]||'#888'}" title="${a.outcome}${a.cog?' · '+fmtMoney(a.cog):''}"></span>`).join('');
  return `<span class="rc-att">${dots}</span>`;
}

// Fills the right-panel void: a mini attempt timeline (if any) + a bottom-anchored primary action.
function reimbPanelExtras(r, col) {
  const att = r.msc_attempts||[];
  const OC = {pending:'var(--c-cyan)',approved:'var(--c-green)','approved-reduced':'var(--c-amber)',denied:'var(--red)',review:'var(--c-blue)',error:'var(--red)'};
  const OL = {pending:'Pending',approved:'Approved','approved-reduced':'Reduced',denied:'Denied',review:'In review',error:'Not accepted'};
  const OT = {pending:'Logged, no answer yet',approved:'Amazon agreed the full amount',
    'approved-reduced':'Amazon agreed a lower amount than claimed',denied:'Amazon rejected it \u2014 the wait before you can update starts here',
    review:'With Amazon, waiting on the result',error:'Error or too many attempts \u2014 treated the same as a rejection, so the wait applies'};
  let mini = '';
  if (att.length) {
    // Full ladder: nothing is overwritten, so every value and date stays visible.
    const wait = SETTINGS.mscWaitDays || 30;
    const first = att.find(a=>a.cog);
    const units = r.qord || 1;
    const rows = att.map((a,i)=>{
      const c = OC[a.outcome] || 'var(--text3)';
      const rejected = (a.outcome==='denied'||a.outcome==='error') ? (a.denial_date||null) : null;
      const isLast = i === att.length-1;
      const live = isLast && (a.outcome==='review' || a.outcome==='pending');
      // Words, not abbreviations — "rej" meant nothing to anyone reading the card.
      const dates = [
        a.date   ? `Submitted ${fmtDate(a.date)}` : null,
        rejected ? `Rejected ${fmtDate(rejected)}` : null,
      ].filter(Boolean).join(' \u00b7 ');
      // Extra detail, revealed on hover or keyboard focus so it costs no height.
      const answered = daysApart(a.date, rejected);
      const waiting  = live && a.date ? daysApart(a.date, new Date().toISOString().slice(0,10)) : null;
      const more = [
        a.approved_amt ? `Amazon agreed ${fmtMoney(a.approved_amt)}` : null,
        answered !== null ? `Answered in ${answered===0?'under a day':answered+' day'+(answered!==1?'s':'')}` : null,
        waiting !== null ? `Waiting ${waiting} day${waiting!==1?'s':''} for an answer` : null,
        (a.cog && (a.units||units)>1) ? `${fmtMoney(+(a.cog/(a.units||units)).toFixed(2))} \u00d7 ${a.units||units} units = ${fmtMoney(a.cog)}` : null,
        a.note ? a.note : null,
      ].filter(Boolean).join(' \u00b7 ');
      // The gap between two attempts states what ACTUALLY happened, measured from
      // the rejection to the next submission. It used to print "30-day wait until
      // <date>" on every gap, which was a claim the data did not support — three
      // identical waits on a claim that was resubmitted the same day.
      let waitRow = '';
      if (!isLast) {
        const nx = att[i+1] || {};
        const gap = daysApart(rejected || a.date, nx.date || null);
        let txt;
        if (gap !== null)      txt = gap<=0 ? 'Same day' : `${gap} day${gap!==1?'s':''} later`;
        else if (a.next_date)  txt = `Wait to ${fmtDate(a.next_date)}`;
        else                   txt = `${wait}-day wait`;
        // What the claim value did between the two attempts. Jack's rule is that we
        // never talk ourselves down, so a drop is shown, not hidden.
        let delta = '';
        if (a.cog && nx.cog) {
          const d = +(nx.cog - a.cog).toFixed(2);
          if (d < 0)      delta = `<span class="rc-lad-delta down" title="The claim was resubmitted for ${fmtMoney(Math.abs(d))} less">-${fmtMoney(Math.abs(d))}</span>`;
          else if (d > 0) delta = `<span class="rc-lad-delta up" title="The claim was resubmitted for ${fmtMoney(d)} more">+${fmtMoney(d)}</span>`;
          else            delta = `<span class="rc-lad-delta flat" title="Resubmitted for the same amount">same</span>`;
        }
        waitRow = `<div class="rc-lad-gap"><span class="rc-lad-gaptxt">${txt}</span>
             <span class="rc-lad-gapline"></span>${delta}</div>`;
      }
      return `<div class="rc-lad-card${isLast?' is-last':''}${live?' is-live':''}" style="--oc:${c}" tabindex="0">
          <span class="rc-lad-no">Attempt ${i+1}${isLast&&att.length>1?'<em class="rc-lad-tag">latest</em>':''}</span>
          <span class="rc-lad-oc" title="${OT[a.outcome]||''}">${OL[a.outcome]||a.outcome}</span>
          <span class="rc-lad-val">${a.cog?fmtMoney(a.cog):'No amount'}${a.units>1?`<span class="rc-lad-u">for ${a.units} units</span>`:''}</span>
          <span class="rc-lad-sub">${dates||''}</span>
          ${more?`<span class="rc-lad-more">${more}</span>`:''}
        </div>${waitRow}`;
    }).join('');

    // What happens next, stated outright.
    const w = mscWaitState(r);
    let foot = '';
    if (w && !w.ready) {
      foot = `<div class="rc-lad-foot" style="color:var(--c-blue);border-color:#4d8ef055;background:#4d8ef014">
        Next update: ${fmtDate(w.eligibleOn)}<br><span style="color:var(--text2);font-weight:500">${w.daysLeft} day${w.daysLeft!==1?'s':''} to wait \u2014 nothing to do yet</span></div>`;
    } else if (w && w.ready && w.windowClosed) {
      foot = `<div class="rc-lad-foot" style="color:var(--red);border-color:color-mix(in srgb, var(--red) 33%, transparent);background:color-mix(in srgb, var(--red) 8%, transparent)">
        No further attempt possible<br><span style="color:var(--text2);font-weight:500">the 60-day window closed before the wait ended</span></div>`;
    } else if (w && w.ready) {
      foot = `<div class="rc-lad-foot" style="color:var(--c-amber);border-color:#f5a62355;background:#f5a62314">
        Attempt #${w.nextNo} is due now<br><span style="color:var(--text2);font-weight:500">wait ended ${fmtDate(w.eligibleOn)} \u2014 you set the new figure</span></div>`;
    }
    let head = '';
    if (first?.cog) {
      const lastCog = [...att].reverse().find(a=>a.cog)?.cog || first.cog;
      const drop = +(lastCog - first.cog).toFixed(2);
      const pct = first.cog ? Math.round(Math.abs(drop)/first.cog*100) : 0;
      const chip = (att.length>1 && drop<0)
        ? `<span class="rc-lad-erode" title="Across ${att.length} attempts the claim has been resubmitted for less each time">${fmtMoney(Math.abs(drop))} lower than attempt 1${pct?` \u00b7 ${pct}%`:''}</span>` : '';
      head = `<div class="rc-lad-head">Original ${fmtMoney(first.cog)}${att.length>1?` \u2192 latest ${fmtMoney(lastCog)}`:''}${chip}</div>`;
    }
    mini = `<div class="rc-lad-wrap"><div class="rc-right-label">MSC ladder (${att.length} attempt${att.length!==1?'s':''})</div>${head}<div class="rc-lad">${rows}</div>${foot}</div>`;
  }
  const latestCase = (r.cases||[]).slice(-1)[0];
  const A = {
    checkdiscord: (()=>{const _a=(r.msc_attempts||[]).filter(x=>x&&x.outcome);const _l=_a.length?_a[_a.length-1]:null;
      return _l && ['approved','approved-reduced','denied','error'].includes(_l.outcome)
        ? {label:'Waiting on photos — moves itself', icon:'\u23f3', call:`openDetail('${r.id}')`}
        : {label:(r.msc_attempts||[]).length?'Log MSC result':'Start MSC submission', icon:(r.msc_attempts||[]).length?'✎':'＋', call:`openAddMsc('${r.id}')`};})(),
    mscsubmit:    {label:'Log MSC result',       icon:'✎', call:`openAddMsc('${r.id}')`},
    mscreview:    {label:'Log MSC result',       icon:'✎', call:`openAddMsc('${r.id}')`},
    mscapproved:  {label:'Open Seller case',     icon:'↗', call:`openAddCase('${r.id}')`},
    mscreduced:   {label:'Open case / appeal',   icon:'↗', call:`openAddCase('${r.id}')`},
    mscdenied:    {label:'+ Log MSC resubmit',   icon:'↺', call:`openAddMsc('${r.id}')`},
    mscneedsdoc:  (r.invoice_link ? {label:'Log what Amazon says', icon:'\u270e', call:`openMscUpdateLast('${r.id}')`} : {label:'Add invoice', icon:'＋', call:`openDetail('${r.id}')`}),
    escalated:    {label:'Jack has emailed MD',  icon:'✉', call:`markMdSent('${r.id}')`},
    mdsent:       {label:'MD replied',           icon:'↩', call:`openMdResponse('${r.id}')`},
    caseopen:     {label: latestCase?.id ? 'Open case ↗' : 'Mark reimbursed', icon: latestCase?.id?'':'✓', call: latestCase?.id ? `openCaseLink('${latestCase.id}')` : `markReimbursed('${r.id}')`},
    reimbpending: {label:'Mark reimbursed',      icon:'✓', call:`markReimbursed('${r.id}')`},
  };
  // ── Readiness: the three things a claim needs before it can progress. Shown
  // while the claim is still being prepared so nothing gets started half-ready.
  // "Open case" has to be a real link, not a button, or there is nothing for
  // right-click > Copy Link Address to copy.
  if (A.caseopen && latestCase && latestCase.id) A.caseopen.href = SC_CASE(latestCase.id);
  const PREP = ['checkdiscord','mscsubmit','mscreview','mscneedsdoc','mscdenied'];
  let ready = '';
  if (PREP.includes(r.status)) {
    const okDiscord = hasDiscordLink(r.discord_photos_link);
    const okCog     = cogVal(r) > 0;
    const okCase    = !!(latestCase && latestCase.id);
    // A case is only due once Amazon has agreed the cost. Counting it before
    // then meant the meter could never reach full and permanently read as
    // unfinished — so it is only part of the score when it is actually required.
    const caseDue = ['mscapproved','mscreduced'].includes(r.status);
    const items = [[okDiscord,'Discord evidence','paste link'], [okCog,'COG entered','per unit']];
    if (caseDue) items.push([okCase,'Case ID added','open the case']);
    const done = items.filter(i=>i[0]).length;
    const total = items.length;
    const row = (ok,label,hint)=>`<div class="rc-chk${ok?' on':''}"><span class="rc-chk-box">${ok?'✓':''}</span><span>${label}</span>${!ok&&hint?`<span class="rc-chk-hint">${hint}</span>`:''}</div>`;
    ready = `<div class="rc-lad-ready"><div class="rc-right-label">Ready to submit <span class="rc-chk-count${done===total?' full':''}">${done}/${total}</span></div>
      <div class="rc-chk-list">
        ${items.map(i=>row(i[0],i[1],i[2])).join('')}
        ${!caseDue && okCase ? row(true,'Case ID added','') : ''}
      </div></div>`;
  }
  const atRisk = cogVal(r) * qtyOf(r);
  const _vb = valueBandOf(r);
  const _dgr = inDanger(r);
  const _left60 = deadline60(r);
  const _la = lastActionedAt(r);
  const _snzU = snoozedUntil(r);
  const _snzOn = isSnoozed(r);
  // Chips answer the question Jack kept asking of the queue: why is THIS one
  // sitting where it is? Value band, dying claim, already dealt with today.
  const priChips = [
    _dgr ? `<span class="rc-pchip pc-danger" title="${hardDaysLeft(r)} days left of Amazon's real 60-day claim window \u2014 this outranks everything">\u26a0 ${hardDaysLeft(r)}d LEFT \u00b7 DANGER</span>` : '',
    _vb === 'vhigh' ? `<span class="rc-pchip pc-vhigh" title="Over ${fmtMoney(VHIGH_VALUE)} \u2014 lifted above others at the same stage">VERY HIGH VALUE</span>`
      : _vb === 'high' ? `<span class="rc-pchip pc-high" title="Over ${fmtMoney(HIGH_VALUE)} \u2014 lifted above others at the same stage">HIGH VALUE</span>` : '',
    _snzOn ? `<span class="rc-pchip pc-snz" title="Snoozed on ${fmtDate(snoozeInfo(r)?.since)} \u2014 back in the queue on ${fmtDate(_snzU)}, with its priority worked out again">\u23f1 SNOOZED${snoozeInfo(r)?.since?' '+fmtDate(snoozeInfo(r).since).slice(0,5):''} \u00b7 ${(snoozeInfo(r)?.leftLabel||'').toUpperCase()}</span>` : ''
  ].filter(Boolean).join('');
  const _nj = needsJack(r), _njd = jackWaitDays(r);
  // Jack, 29 Aug: "wanna add a waiting on jack tag."
  //
  // The banner at the top of the card carries her actual words and stays — that is
  // the thing he has to read. But a banner only works on the card you are already
  // looking at: scanning a column of them, nothing marks which ones are his. So the
  // tag goes in the tag row beside the code and the status, where the eye already
  // goes, and it carries the wait in days so a stale ask stands out from this
  // morning's.
  // (the tag itself is built in the reimbursement card's tag row, where the code
  // and status tags live — this function does not render that row)
  // No pill here — the banner at the top of the card already says it, in her words.
  const priChipRow = priChips ? `<div class="rc-pchips">${priChips}</div>` : '';
  const riskLine = (atRisk>0 ? `<div class="rc-risk"><span>COG at risk</span><b>${fmtMoney(atRisk)}</b></div>` : '') + priChipRow;
  // A quiet case can be held back from the card as well as from the action list.
  const _snz = caseSnoozedUntil(r);
  // Jack: "if there's a Snooze option available, let me press Snooze." Anything
  // sitting on somebody else's clock can be put down for 3 days.
  // Danger outranks snooze (Jack's rule), and a shut window cannot be deferred,
  // so on those two the button would do nothing at all. Better to not offer it.
  const _canSnooze = ['caseopen','mscsubmit','mscreview','mscdenied','mscneedsdoc','escalated','mdsent'].includes(r.status)
                     && !_dgr && !claimExpired(r);
  const snoozeLine2 = !_canSnooze ? ''
    : _snzOn
      ? `<button class="lnkbtn" style="margin-top:6px;color:var(--c-amber);border-color:var(--border2);width:100%" onclick="event.stopPropagation();unsnoozeClaim('${r.id}')" title="Put it back in the working queue now">\u21a9 Un-snooze \u2014 back in the queue</button>`
      : `<button class="lnkbtn" style="margin-top:6px;color:var(--text2);border-color:var(--border2);width:100%" onclick="event.stopPropagation();snoozeClaim('${r.id}')" title="Dealt with for now \u2014 drops down the queue and comes back on its own date">\u23f1 Snooze ${SETTINGS.caseSnoozeDays||3} days</button>`;
  // The one action that matters the moment Amazon replies, where the eye lands.
  const answeredLine = r.status==='caseopen'
    ? `<button class="rc-right-act" style="background:#3dd68c22;border-color:#3dd68c66;color:var(--c-green);margin-top:6px" onclick="event.stopPropagation();caseAnswered('${r.id}')">Amazon answered \u2192</button>`
    : '';
  const snoozeLine = r.status==='caseopen'
    ? (_snz && _snz > new Date().toISOString().slice(0,10)
        ? `<div class="rc-right-sub" style="margin-top:6px;color:var(--c-cyan)">\u23f1 Chase snoozed until ${fmtDate(_snz)}</div>`
        : `<button class="lnkbtn" style="margin-top:6px;color:var(--text2);border-color:var(--border2);width:100%" onclick="event.stopPropagation();snoozeCase('${r.id}')" title="Hold the chase back and bring it round again">\u23f1 Give it ${SETTINGS.caseSnoozeDays||3} more days</button>`)
    : '';
  // Order on the card: Open case, then the green answered button, then snooze.
  // One button. Already flagged, and it becomes the way to release it.
  // Only the ASK lives in the rail. Releasing it happens on the banner, next to
  // what was actually asked for.
  const jackLine = _nj ? ''
    : `<button class="lnkbtn" style="margin-top:6px;color:var(--text2);border-color:var(--border2);width:100%" onclick="event.stopPropagation();askJackFor('${r.id}')" title="Tell Jack what you need. The claim moves to Waiting on Jack and comes straight back to this stage when he answers.">Waiting on Jack →</button>`;
  const snoozeAndAnswer = answeredLine + (snoozeLine2 || snoozeLine) + jackLine;

  const a = A[r.status];
  // stopPropagation ONLY on the anchor — no preventDefault, no a.call, or the
  // link either dies or opens the case twice.
  const btn = !a ? ''
    : (a.href
        ? `<a class="rc-right-act" href="${a.href}" target="_blank" rel="noopener" style="background:${withAlpha(col,'22')};border-color:${withAlpha(col,'66')};color:${col}" onclick="event.stopPropagation()">${a.icon} ${a.label}</a>`
        : `<button class="rc-right-act" style="background:${withAlpha(col,'22')};border-color:${withAlpha(col,'66')};color:${col}" onclick="event.stopPropagation();${a.call}">${a.icon} ${a.label}</button>`);
  return `${mini}${ready}<div class="rc-right-spacer"></div>${riskLine}${btn}${snoozeAndAnswer}`;
}
// Same content, split so the card can balance it across the status row instead of
// stacking everything in one column and leaving the other one empty.
function reimbPanelSplit(r, col) {
  const html = reimbPanelExtras(r, col);
  const i = html.indexOf('<div class="rc-right-spacer">');
  if (i === -1) return { ladder: html, tail: '' };
  return { ladder: html.slice(0, i), tail: html.slice(i) };
}

// ── What the same ASIN got last time ─────────────────────────────────────────
// 46 ASINs have been through more than once, and 43 open records have a sibling
// Amazon has already settled. That history is the only benchmark there is for
// whether the figure on the table now is fair — and it was sitting in the
// database, invisible at the moment somebody had to decide.
function sameAsinHistory(r) {
  if (!r || !r.asin) return null;
  const prior = DB.filter(x =>
    x.id !== r.id && x.asin === r.asin &&
    (Number(x.ramt || 0) > 0 || (x.msc_attempts || []).some(a => a.outcome === 'approved' || a.outcome === 'approved-reduced'))
  );
  if (!prior.length) return null;

  // Newest settled first — what happened most recently is the useful comparison.
  const dateOf = x => x.dreim || (x.msc_attempts || []).map(a => a.date).filter(Boolean).sort().pop() || x.dsub || '';
  prior.sort((a, b) => String(dateOf(b)).localeCompare(String(dateOf(a))));

  const best = prior[0];
  const okAttempt = (best.msc_attempts || []).filter(a => a.outcome === 'approved' || a.outcome === 'approved-reduced').pop();
  return {
    when:     dateOf(best),
    approved: okAttempt ? Number(okAttempt.approved_amt || okAttempt.cog || 0) : 0,
    paid:     Number(best.ramt || 0),
    attempts: (best.msc_attempts || []).length,
    count:    prior.length
  };
}
function sameAsinHistoryHtml(r) {
  const h = sameAsinHistory(r);
  if (!h) return '';
  const bits = [];
  if (h.approved > 0) bits.push(`MSC approved at <b>${fmtMoney(h.approved)}</b>`);
  if (h.paid > 0)     bits.push(`Amazon paid <b>${fmtMoney(h.paid)}</b>`);
  if (!bits.length) return '';
  const extra = h.count > 1 ? ` · ${h.count} previous claims on this ASIN` : '';
  return `<div class="rc-prior" title="Taken from an earlier removal of the same ASIN — a guide, not a rule">
    <span class="rc-prior-tag">Last time</span>
    <span class="rc-prior-txt">${bits.join(' · ')}${h.when ? ` · ${fmtDate(h.when)}` : ''}${extra}</span>
  </div>`;
}

// ── Discord evidence: a list, not one box ────────────────────────────────────
// One message routinely covers two rows (a box of 2 claimed together) and one
// item sometimes takes several messages (too many images for one post). Neither
// fits in a single text field.
//
// Nothing is migrated. The 118 stored single links are READ as list item #1 and
// only written back when somebody actually edits that record, and the old
// discord_photos_link is always kept equal to link #1 — so hasDiscordLink, the
// readiness list, the "Still needed" blocker and the Open button all carry on
// reading the field they always have.
function evidenceLinks(r) {
  const arr = r && r.rmv_discord_links;
  const list = Array.isArray(arr) ? arr : (typeof arr === 'string' ? (()=>{ try { return JSON.parse(arr||'[]'); } catch(e) { return []; } })() : []);
  if (list.length) return list.filter(x => x && x.url);
  const legacy = (r && r.discord_photos_link || '').trim();
  return legacy ? [{ url: legacy, at: '' }] : [];
}
// True once the columns exist. Until the SQL is run the app would look like it
// saved and quietly drop it, so this drives a visible warning instead.
// What a message actually contains, from the fields the bot has always stored.
// files===0 is different from files===undefined: the bot counted and found no
// images (so it is wording only), versus a legacy or hand-linked row where no
// count was ever recorded. Saying "Text only" for the second would be a lie.
function evChipMeta(l) {
  const bits = [];
  if (typeof l.files === 'number') bits.push(l.files > 0 ? `${l.files} photo${l.files !== 1 ? 's' : ''}` : 'Text only');
  else bits.push('Message');
  if (l.by) bits.push(String(l.by).replace(/_+$/, ''));
  if (l.at) { const d = new Date(l.at);
    if (!isNaN(d)) bits.push(d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })); }
  return bits.join(' \u00b7 ');
}

function evidenceColumnsReady() {
  return !SCHEMA_COLS || (SCHEMA_COLS.has('rmv_discord_links') && SCHEMA_COLS.has('rmv_evidence_note'));
}
const EV_SAVE_CHAIN = new Map();   // id -> tail promise, so two saves on one claim run in order
async function saveEvidenceLinks(id, list) {
  const r = DB.find(x => x.id === id); if (!r) return;
  // Taken BEFORE anything mutates, so it genuinely means "what we knew when we
  // started" — it is what tells a deliberate removal apart from a bot addition.
  const before = new Set(evidenceLinks(r).map(x => x.url));
  const clean  = list.filter(x => x && String(x.url||'').trim());

  // Commit locally and repaint FIRST. Callers build their new array from
  // evidenceLinks(r); if that stayed stale across the round-trip below, a second
  // action moments later would start from the pre-edit list and wipe the first.
  r.rmv_discord_links = clean;
  r.discord_photos_link = clean.length ? clean[0].url : '';   // keep every old check working
  renderReimb();

  if (!(SUPABASE_READY && window.sbClient)) return;

  const run = async () => {
    // The Discord bot writes this same column and our copy is up to 30s old, so
    // re-read and keep anything the server has that we do not.
    try {
      const { data, error } = await window.sbClient
        .from('removals').select('rmv_discord_links').eq('id', id).single();
      if (!error && data) {
        let server = data.rmv_discord_links;
        if (typeof server === 'string') { try { server = JSON.parse(server || '[]'); } catch(e) { server = []; } }
        if (Array.isArray(server)) {
          const now  = evidenceLinks(r).slice();          // live state, not a stale capture
          const have = new Set(now.map(x => x.url));
          // A server row we already hold: take the SERVER copy, because the bot
          // owns the `gone` flag and ours may predate a deletion.
          now.forEach((x, i) => { const srv = server.find(y => y && y.url === x.url);
            if (srv && srv.gone && !x.gone) now[i] = { ...x, gone: true, goneAt: srv.goneAt || null }; });
          const added = server.filter(x => x && x.url && !have.has(x.url) && !before.has(x.url));
          if (added.length) now.push(...added);
          if (added.length || now.some((x,i) => x !== evidenceLinks(r)[i])) {
            r.rmv_discord_links = now;
            r.discord_photos_link = now.length ? now[0].url : '';
            renderReimb();
          }
        }
      }
    } catch (e) { /* fall through and write ours — better than losing the edit */ }
    updateInSupabase(id, { rmv_discord_links: r.rmv_discord_links,
                           discord_photos_link: r.discord_photos_link });
  };
  const tail = (EV_SAVE_CHAIN.get(id) || Promise.resolve()).then(run, run);
  EV_SAVE_CHAIN.set(id, tail);
  await tail;
}
function addEvidenceLink(id, inputEl) {
  const url = String(inputEl && inputEl.value || '').trim();
  if (!url) return;
  if (!hasDiscordLink(url)) {
    appDialog('That is not a Discord message link.\n\nRight-click the message in Discord → Copy Message Link, then paste it here.');
    return;
  }
  if (!/\/channels\/\d+\/\d+\/\d+/.test(url)) {
    appDialog('That link points at a channel rather than a message, so it will not find the photos again.\n\nUse Copy Message Link on the message itself.');
    return;
  }
  const r = DB.find(x => x.id === id); if (!r) return;
  const list = evidenceLinks(r).slice();
  if (list.some(x => x.url === url)) { inputEl.value = ''; return; }
  list.push({ url, at: new Date().toISOString(), how: 'manual' });
  inputEl.value = '';
  saveEvidenceLinks(id, list);
  flashSaved('Evidence link added');
  if (repairMscFirstClaims()) renderPage(CURRENT_PAGE);
}
function removeEvidenceLink(id, idx) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const list = evidenceLinks(r).slice();
  list.splice(idx, 1);
  saveEvidenceLinks(id, list);
}
function evidenceNote(r) { return (r && r.rmv_evidence_note || '').trim(); }
// ── Shared box evidence, without a box code ─────────────────────────────────
// Jack: "I say it in the message." So when one Amazon box holds three items he
// writes both codes at the top of the box photos — "GG7 GG8" — and the bot puts
// that one message on both claims. That IS the shared evidence: one post, no
// duplication, no second numbering scheme to remember, and it falls straight out
// of a message shape he was going to type anyway.
//
// All the app has to do is say so, so Sarah can tell box photos from item photos.
function sharedWith(url, selfId) {
  const out = [];
  DB.forEach(r => {
    if (r.id === selfId || !r.rmv_code) return;
    if (evidenceLinks(r).some(l => l && l.url === url)) out.push(r.rmv_code);
  });
  return out;
}

// ── THE ONE PRIORITY LADDER ─────────────────────────────────────────────────
// Jack: "whatever the action centre is — like what's important and needs doing
// asap, that was the whole point of the action centre."
//
// So there is now exactly ONE definition of how urgent a claim is, and both the
// action centre and the Reimbursements page read it. Before this, the queue
// bands, the big workload number and the money figure were each assembled from
// their own hand-picked lists, which is how the tile could say 40 while the list
// under it held 63 and priced the day at a quarter of the real total.
//
// A rank is a property of the RECORD, so a claim cannot sit in two bands, and
// nothing can be counted in one place and missing from another.
//
// Ranks 1-9 are work. 10 and 11 are watch-only and never count as a job.
const ACTION_BANDS = [
  {k:0,  label:'Last chance \u2014 margin gone', sub:'Your safety buffer has run out. These are still claimable, but only for a few more days',
   color:'var(--red)',      icon:'flame',  fallback:'Your buffer has gone on this one. Amazon will still take it for a few more days \u2014 claim it today.'},
  {k:1,  label:'About to be lost',        sub:'10 days or fewer before the 60-day window shuts \u2014 this outranks everything else',
   color:'var(--red)',      icon:'warn',   fallback:'The 60-day window is nearly up on this one — claim it now or it is gone.'},
  {k:2,  label:'Amazon agreed it — claim it', sub:'The MSC is approved. One Seller Support case and the money is on its way',
   color:'var(--green)',    icon:'coin',   fallback:'Amazon has already agreed this. Open a Seller Support case and claim it.'},
  {k:3,  label:'Confirm the money landed', sub:'Check Seller Central, put in the amount and the date, and it is closed',
   color:'var(--c-cyan)',   icon:'coin',   fallback:'Check whether Amazon has paid this, then put in the amount and the date.'},
  {k:4,  label:'Late — overdue with Amazon', sub:'Past the date it should have been pushed, or past the answer Amazon owes us',
   color:'var(--c-amber)',  icon:'clock',  fallback:'This is past its date — check it or re-push it today.'},
  {k:5,  label:'Blocked — needs an invoice', sub:'Amazon will not look at it until the supplier invoice is on the case',
   color:'var(--purple)',   icon:'doc',    fallback:'Paste the supplier invoice Drive link — Amazon will not progress it without one.'},
  {k:6,  label:'Chase Amazon — case gone quiet', sub:'No reply past the limit. Snooze it if it is worth waiting on',
   color:'var(--c-cyan)',   icon:'clock',  fallback:'Nothing has been logged against this case for a while — check it or chase it.'},
  {k:7,  label:'Not started',             sub:'Check Discord for photos, LPN and damage notes, then submit the MSC',
   color:'var(--c-purple)', icon:'chat',   fallback:'Check Discord for the photos and notes, then start the MSC.'},
  {k:8,  label:'No MSC submitted yet',    sub:'Logged as a removal but nothing has ever been claimed — the clock has not started',
   color:'var(--purple)',   icon:'warn',   fallback:'No MSC has ever been submitted on this. Submit it, or mark it not eligible.'},
  {k:9,  label:'Window shut — decide what to do', sub:'Past 60 days. Not urgent any more, but it needs clearing off the board',
   color:'var(--text3)',    icon:'warn',   fallback:'The 60-day window has already shut on this. Escalate it or write it off.'},
  {k:10, label:'Waiting on Amazon',       sub:'Inside the normal reply time — monitor only, nothing to do',
   color:'var(--blue)',     icon:'search', fallback:'With Amazon and inside the normal reply time. Nothing to do yet.'},
  {k:11, label:'Locked — nothing you can do', sub:'Inside a 30-day MSC wait. Each one comes back on its own date',
   color:'var(--text3)',    icon:'clock',  fallback:'Inside the 30-day wait. It comes back on its own date.'},
  {k:12, label:'Done for now — back later', sub:'Actioned today or snoozed. Each one returns on its own date with its priority worked out again',
   color:'var(--text3)',    icon:'clock',  fallback:'This has been dealt with for now. It comes back when it is due.'},
];
const ACTION_WORK_MAX = 9;          // 10, 11 and 12 are watch-only

// ── THE PRIORITY ENGINE (Jack's spec, 17 Aug 2026) ──────────────────────────
// ONE calculation, shared by the Overview action queue and the Reimbursements
// "Order of action" sort, so a claim sits in the same place wherever it is
// looked at. It answers one question, and it is not "what is oldest" or "what
// is worth most": WHAT SHOULD I ACTUALLY WORK ON NEXT?
//
//   1. Can it be actioned right now?          -> those come first
//   2. Has it been actioned today, or snoozed? -> out of the way until it is due
//   3. Among things you CAN action:  claim danger first, then value
//   4. Among things you CANNOT:      soonest to become actionable, then value
//
// The one override: a claim inside DANGER_DAYS of the 60-day cutoff outranks
// everything, including its own snooze — losing the claim is the only thing
// worse than being interrupted.
const DANGER_DAYS  = 10;   // 10 days or fewer of the 60-day window left
const HIGH_VALUE   = 50;   // "HIGH VALUE" chip
const VHIGH_VALUE  = 100;  // "VERY HIGH VALUE" chip

function claimValue(r) { return cogVal(r) * qtyOf(r); }

// Days in the current stage. status_changed_at is the truth — but 5 legacy
// records have never moved since that stamp existed, and with a bare null they
// can never age into a chase band: they would sit at the bottom for ever
// without once asking to be chased. Fall back to the best date we do hold.
function stageAge(r) {
  const d = r && (r.status_changed_at || r.checking_date || r.darr || r.dsub);
  if (!d) return null;
  const t = new Date(d);
  if (isNaN(t)) return null;
  return Math.floor((Date.now() - t) / 86400000);
}
function valueBandOf(r) {
  const v = claimValue(r);
  return v >= VHIGH_VALUE ? 'vhigh' : v >= HIGH_VALUE ? 'high' : null;
}
// Days left on AMAZON'S clock, not the internal buffer. deadline60() counts to
// base+55 (a deliberate margin behind the amber warnings); the danger band has
// to use the real cutoff or "10 days left" actually means 15.
function hardDaysLeft(r) {
  if (!r || HIST_STATUSES.includes(r.status)) return null;
  const base = deadlineBase(r); if (!base) return null;
  const d = new Date(base); d.setDate(d.getDate() + (SETTINGS.hardDeadlineDays || 60));
  return Math.ceil((d - new Date()) / 86400000);
}
// The single source of truth for "how long have we got". Every badge, bar,
// band and sort reads this and nothing computes its own days again.
//   green      16+ buffer days
//   amber      11-15 buffer days
//   red        1-10 buffer days     <- the danger band
//   lastchance buffer gone, Amazon still open  <- counts down REAL days
//   shut       past Amazon's 60
function deadlineState(r) {
  if (!r || HIST_STATUSES.includes(r.status)) return null;
  const base = deadlineBase(r); if (!base) return null;
  const buffer = deadline60(r);          // base + internalDeadlineDays (55)
  const amazon = hardDaysLeft(r);        // base + hardDeadlineDays (60)
  if (amazon === null) return null;
  let state;
  if (amazon <= 0)      state = 'shut';
  else if (buffer <= 0) state = 'lastchance';
  else if (buffer <= DANGER_DAYS) state = 'red';
  else if (buffer <= 15) state = 'amber';
  else state = 'green';
  return { buffer, amazon, state,
    // What a human reads. Never a negative number.
    headline: state === 'shut'       ? 'WINDOW SHUT'
            : state === 'lastchance' ? `${amazon}d with Amazon`
            : `${buffer}d left`,
    sub: state === 'shut'       ? 'past Amazon\u2019s 60 days'
       : state === 'lastchance' ? 'buffer gone \u2014 still claimable'
       : `Amazon ${amazon}d`,
    colour: state === 'shut' ? 'var(--text3)'
          : (state === 'lastchance' || state === 'red') ? 'var(--red)'
          : state === 'amber' ? 'var(--c-amber)' : 'var(--c-green)' };
}
// Sort key: the fewer real days left, the more urgent. Last chance always
// beats red because it has no margin left at all.
function deadlineUrgency(r) {
  const d = deadlineState(r);
  if (!d || d.state === 'shut') return 9999;
  return d.state === 'lastchance' ? d.amazon - 100 : d.buffer;
}

function inDanger(r) {
  const d = deadlineState(r);
  return !!d && (d.state === 'red' || d.state === 'lastchance');
}
function inLastChance(r) {
  const d = deadlineState(r);
  return !!d && d.state === 'lastchance';
}

// Snooze lives in status_log, not in a new column — the Supabase project is
// shared with 50+ apps and an unknown column is silently dropped by the
// schema-driven writer. The trail is already the audit record, so the snooze
// travels with it to every machine for free.
// {since, text} while a claim is blocked on Jack, else null. Scanned backwards
// so a "cleared" always beats an older raise.
function needsJack(r) {
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    const l = String(log[i]);
    if (l.indexOf('| needs jack cleared') > -1) return null;
    // Matches both shapes: the old "ts | needs jack \u00b7 text" and the new
    // "ts | from \u2192 needsjack | needs jack \u00b7 text | by X".
    const m = l.match(/^(\S+)\s*\|.*?needs jack \u00b7 ([\s\S]*)$/);
    if (m) return { since: m[1], text: (m[2] || '').replace(/\s*\|\s*by .+$/, '').trim() };
  }
  // The status alone is enough to say a claim is waiting on Jack. A record put
  // here by hand from the dropdown has no ask written against it, and must still
  // show up rather than sit in the status with nothing acknowledging it.
  if (r && r.status === 'needsjack') return { since: r.status_changed_at || '', text: '' };
  return null;
}
function jackWaitDays(r) {
  const n = needsJack(r);
  if (!n) return null;
  const t = new Date(n.since);
  return isNaN(t) ? null : Math.floor((Date.now() - t) / 86400000);
}
// The ask now MOVES the claim to the needsjack status, and writes the stage it
// came from into the same line so releasing it can put it back exactly there.
// Before this, the flag left the status alone \u2014 which read fine on the card but
// meant the board still counted the claim as Sarah's work when it was not.
function flagForJack(id, text) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const t = String(text || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 240);
  if (!t) return;
  if (!r.status_log) r.status_log = [];
  const from = r.status;
  const now = new Date().toISOString();
  // Already waiting on Jack \u2014 this is an edit of the ask, so the stage it came
  // from must not be overwritten with 'needsjack' itself.
  const move = from !== 'needsjack';
  r.status_log.push(`${now} | ${move ? from + ' \u2192 needsjack | ' : ''}needs jack \u00b7 ${t} | by ${whoLabel()}`);
  const upd = { status_log: r.status_log };
  if (move) { r.status = 'needsjack'; r.status_changed_at = now;
    upd.status = r.status; upd.status_changed_at = now; }
  if (SUPABASE_READY && window.sbClient) updateInSupabase(id, upd);
  renderPage(CURRENT_PAGE); updateBadges();
  flashSaved(move ? 'Waiting on Jack \u2014 off your list until he answers' : 'Updated what you asked Jack for');
}

// The stage the claim was at when it was handed over, so it can go back there.
function jackPriorStatus(r) {
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    const l = String(log[i]);
    if (l.indexOf('| needs jack cleared') > -1) return null;
    const m = l.match(/\|\s*(\S+)\s*\u2192\s*needsjack\s*\|/);
    if (m && ALL_STATUSES.includes(m[1])) return m[1];
    // Deliberately walks PAST ask-only lines. Editing what was asked for writes
    // another "needs jack \u00b7" line, and stopping at it lost the stage the claim
    // came from \u2014 which stranded the claim on release, the exact bug this is
    // fixing. "needs jack cleared" above ends the walk, so any transition found
    // here belongs to the wait currently in progress.
  }
  return null;   // flagged before this was a status \u2014 nothing to restore
}

function clearJackFlag(id) {
  const r = DB.find(x => x.id === id); if (!r) return;
  if (!r.status_log) r.status_log = [];
  const back = jackPriorStatus(r);
  const now = new Date().toISOString();
  // Only move it if it is actually sitting in needsjack. A flag raised before
  // this became a status left the claim where it was, and it must stay there.
  const move = r.status === 'needsjack' && back;
  r.status_log.push(`${now} | ${move ? 'needsjack \u2192 ' + back + ' | ' : ''}needs jack cleared | by ${whoLabel()}`);
  const upd = { status_log: r.status_log };
  if (move) { r.status = back; r.status_changed_at = now;
    upd.status = back; upd.status_changed_at = now; }
  if (SUPABASE_READY && window.sbClient) updateInSupabase(id, upd);
  renderPage(CURRENT_PAGE); updateBadges();
  flashSaved(move ? `Cleared \u2014 back to ${SL[back] || back}` : 'Cleared \u2014 back on your list');
}
function askJackFor(id) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const cur = needsJack(r);
  appDialog('What do you need from Jack on this one? Write it how you would say it \u2014 he sees exactly this.\n\nThe claim does not move. It stays where it is and keeps its deadline.', {
    tone:'ask', title:(r.name||'').slice(0,52), ok:'Ask Jack', cancel:'Cancel',
    onClose: yes => {
      if (!yes) return;
      const el = document.getElementById('askjack-in');
      flagForJack(id, el ? el.value : '');
    }
  });
  const msg = document.querySelector('.dlg-msg');
  if (msg) msg.insertAdjacentHTML('afterend',
    `<textarea id="askjack-in" class="dlg-pick" style="min-height:64px;resize:vertical;font-family:var(--font)"
       placeholder="e.g. photos do not show the cracked housing \u2014 can you take one of the underside?">${cur?esc(cur.text):''}</textarea>`);
  setTimeout(()=>{ const el=document.getElementById('askjack-in'); if(el){el.focus();el.select&&el.select();} }, 60);
}

function snoozedUntil(r) {
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    const l = String(log[i]);
    if (l.indexOf('| snooze cleared') > -1) return null;
    const m = l.match(/\| snoozed until (\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    }
  // Older case-level snoozes, written before the generic one existed.
  return caseSnoozedUntil(r);
}
function isSnoozed(r) {
  const u = snoozedUntil(r);
  return !!(u && u > new Date().toISOString().slice(0,10));
}

// Jack, 29 Aug: "if stuff has been snoozed can we get a snoozed on x day, got x
// days left of being snoozed."
//
// "Back on the 31st" makes you work out the countdown yourself every time you
// read it, and it never says how long it was put down for in the first place —
// so a claim snoozed three times running looks the same as one snoozed once.
// The log already holds both: the line's own timestamp is the day it was set.
function snoozeInfo(r) {
  const until = snoozedUntil(r);
  if (!until) return null;
  const today = new Date().toISOString().slice(0,10);
  if (until <= today) return null;                       // it has already come back
  let since = null, by = null;
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    // The actor is only on lines written from 3 Sep on. Older snoozes have no
    // name and must stay nameless rather than be attributed to a guess.
    const m = String(log[i]).match(/^(\S+)\s*\|\s*(?:snoozed until|case chase snoozed to) \S+(?:\s*\|\s*by (.+))?$/);
    if (m) { since = String(m[1]).slice(0,10); by = (m[2]||'').trim() || null; break; }
  }
  const day = s => { const d = new Date(s + 'T00:00:00'); return isNaN(d) ? null : d; };
  const dTo = day(until), dFrom = since ? day(since) : null, dNow = day(today);
  const daysLeft  = dTo && dNow ? Math.max(0, Math.round((dTo - dNow)/86400000)) : null;
  const totalDays = dTo && dFrom ? Math.max(1, Math.round((dTo - dFrom)/86400000)) : null;
  return { since, until, daysLeft, totalDays, by,
    // "0d left" reads as expired when it actually means it is due back today.
    leftLabel: daysLeft === 0 ? 'back today' : daysLeft + 'd left' };
}

// "Last actioned" — the newest real write against the claim. Creation lines and
// the Jack-confirmed acknowledgements are not work, so they do not count.
function lastActionedAt(r) {
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    const l = String(log[i]);
    if (l.indexOf('Added to system') > -1) continue;
    if (l.indexOf('\u00b7 Jack confirmed this was asked for') > -1) continue;
    const m = l.match(/^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)/);
    if (m) return m[1];
  }
  return null;
}
// Only actions that START A WAIT push a claim down — chasing, snoozing, logging
// an MSC, opening a case, any status move. Typing a cost price does not bury it.
function actionedTodayStartsWait(r) {
  const log = Array.isArray(r && r.status_log) ? r.status_log : [];
  const today = new Date().toISOString().slice(0,10);
  for (let i = log.length - 1; i >= 0; i--) {
    const l = String(log[i]);
    if (l.slice(0,10) !== today) { if (/^\d{4}-\d{2}-\d{2}/.test(l)) break; else continue; }
    if (l.indexOf('| edit \u00b7') > -1) continue;          // a field edit is not a wait
    if (l.indexOf('Added to system') > -1) continue;
    // Un-snoozing is a deliberate "put it back in front of me" — it must beat
    // the snooze it cancels, or the button appears to do nothing.
    if (l.indexOf('| snooze cleared') > -1) return false;
    if (l.indexOf('| snoozed until') > -1) return true;
    if (l.indexOf('| msc \u00b7') > -1) return true;
    if (l.indexOf('| case ') > -1) return true;
    if (l.indexOf('\u2192') > -1) return true;               // a status move
  }
  return false;
}

// How many days until this can be worked on. null = actionable now (or never
// on a timer). Drives the ordering of everything you cannot touch yet.
function wakesInDays(r) {
  const today = new Date().toISOString().slice(0,10);
  const snz = snoozedUntil(r);
  const cand = [];
  if (snz && snz > today) cand.push(daysApart(today, snz));
  const st = r.status || '';
  const age = stageAge(r);
  if (st === 'caseopen' && age !== null) {
    const d = (SETTINGS.caseOpenMaxDays||4) - age;
    if (d > 0) cand.push(d);
  }
  if ((st === 'mscsubmit' || st === 'mscreview') && age !== null) {
    const d = (SETTINGS.mscResultDays||5) - age;
    if (d > 0) cand.push(d);
  }
  if (st === 'mscdenied') {
    const w = mscWaitState(r);
    if (w && !w.ready && w.daysLeft > 0) cand.push(w.daysLeft);
  }
  const real = cand.filter(x => typeof x === 'number' && isFinite(x) && x > 0);
  return real.length ? Math.max.apply(null, real) : null;   // the LATEST gate wins
}

// The tie-break inside a band. Actionable bands: value leads (Jack, Q9/Q14) —
// two things you can both do today get done minutes apart, so take the money
// first. Waiting bands: whatever wakes up soonest, then value.
function priTie(a, b) {
  // Order matters here. A dying claim is judged on how long it has left before
  // anything else is considered — inside "About to be lost", sorting by when a
  // claim wakes up buried the one closest to the cutoff.
  const da = inDanger(a), db = inDanger(b);
  if (da !== db) return da ? -1 : 1;                        // dying claims first
  if (da && db) {
    const la = deadline60(a), lb = deadline60(b);
    if (la !== lb) return (la===null?999:la) - (lb===null?999:lb);
  }
  // Then: anything on a clock is ranked by how soon it can be worked. A claim
  // with no gate is actionable now and counts as zero, so it is never compared
  // against a waiting claim by value alone — that inconsistency made the
  // comparator cyclic, which V8 resolves by scrambling the list.
  const wa = wakesInDays(a) || 0, wb = wakesInDays(b) || 0;
  if (wa !== wb) return wa - wb;                            // soonest to wake first
  return claimValue(b) - claimValue(a);                     // then the money
}

// The natural band — what the claim needs, ignoring whether anyone has touched
// it today. actionRank wraps this to apply "done for now".
function actionRank(r) {
  const k = naturalRank(r);
  // Dying claims and out-of-scope records are never demoted.
  if (k === 1 || k >= 99 || claimExpired(r)) return k;
  // A deliberate snooze always puts it down.
  if (isSnoozed(r)) return 12;
  // Touching a claim only puts it down if it is now WAITING on somebody else.
  // Bands 1-8 mean there is work available right now — hiding those because she
  // logged the result that created them is exactly backwards.
  if ((k === 10 || k === 11) && actionedTodayStartsWait(r)) return 12;
  return k;
}

function naturalRank(r) {
  if (!r) return 99;
  const st = r.status || '';

  // Closed as paid but the amount or the date was never recorded. Jack's rule:
  // it gets filled in, or it goes back to waiting. Only the recent ones — the
  // 44 legacy rows are deliberately not Sarah's to chase.
  if (st === 'reimbursed') {
    if (r.dreim && Number(r.ramt) > 0) return 99;
    const t = r.status_changed_at ? new Date(r.status_changed_at) : null;
    return (t && (Date.now()-t)/86400000 <= 30) ? 3 : 99;
  }
  // Jack's own section, above the queue — never banded here.
  if (st === 'escalated' || st === 'mdsent' || st === 'needsjack') return 99;
  // A claim that has been given a code but has no photos against it is waiting on
  // JACK, not on Sarah — she cannot check Discord for something that was never
  // posted. 6 of the last 11 posts carried no text at all, so a forgotten code is
  // the likeliest way this process quietly stops working. Two days' grace first.
  if (awaitingJacksPhotos(r)) return 99;
  if (!ACTIVE_STATUSES.includes(st) && !REIMB_STATUSES.includes(st)) return 99;

  const att     = r.msc_attempts || [];
  const last    = att.length ? att[att.length-1] : null;
  const agreed  = last && (last.outcome==='approved' || last.outcome==='approved-reduced');
  const hasCase = !!(r.cases && r.cases.length);
  const shut    = claimExpired(r);
  const left    = deadline60(r);
  const today   = new Date().toISOString().slice(0,10);
  const age     = stageAge(r);

  // 1 — running out of time beats everything. Not the ones already gone: those
  //     are rank 9, because nothing about them is urgent any more.
  if (!shut && inLastChance(r)) return 0;   // no margin left, Amazon days ticking
  if (!shut && inDanger(r)) return 1;   // Jack: 10 days or fewer is the danger zone, and it beats everything — snooze included

  // Dealt with today, or deliberately put down. It comes back by itself: the
  // snooze expires, or tomorrow arrives, and the priority is recalculated from
  // scratch — a snooze lowers nothing permanently.
  // (band 12 is applied by actionRank, once the natural band below is known)

  // 2 — Amazon has agreed it and no case exists yet. Money sitting on the table.
  if ((st==='mscapproved' || st==='mscreduced') && !hasCase) return 2;

  // 3 — the money should have landed; confirm it and the claim is finished.
  if (st === 'reimbpending') return 3;

  // Past 60 days, so nothing below can succeed. It sits above the work bands so
  // a dead claim never appears under "Not started" telling her to begin something
  // that cannot be claimed — but below the three above, which still can be.
  if (shut) return 9;

  // 4 — late: a re-push past its date, or an answer Amazon owes us.
  if (r.reupdate && r.reupdate <= today && !HIST_STATUSES.includes(st)) return 4;
  if ((st==='mscsubmit' || st==='mscreview') && age !== null && age >= (SETTINGS.mscResultDays||5)) return 4;
  if (st==='mscdenied') {
    const w = mscWaitState(r);
    if (!w && !shut) return 4;                 // refused on policy — no wait to serve, goes straight back in
    if (w && w.ready)  return 4;               // the 30 days are up
  }
  // An MSC still in review while the box is in transit, past the answer time.
  if (ACTIVE_STATUSES.includes(st) && last && (last.outcome==='review'||last.outcome==='pending')) {
    const d = daysApart(last.date, today);
    if (d !== null && d >= (SETTINGS.mscResultDays||5)) return 4;
  }
  // Denied while the box is still in transit. The status is 'transit', so the
  // mscdenied branch above never saw it and it fell all the way to watch-only —
  // "nothing to do" on a claim that needs resubmitting.
  if (ACTIVE_STATUSES.includes(st) && last && (last.outcome==='denied' || last.outcome==='error')) {
    const w = mscWaitState(r);
    if (!w || w.ready) return 4;
  }

  if (st === 'mscneedsdoc') return 5;

  if (st === 'caseopen') {
    const sn = caseSnoozedUntil(r);
    if (!(sn && sn > today) && age !== null && age >= (SETTINGS.caseOpenMaxDays||5)) return 6;
  }

  if (st === 'checkdiscord' && !hasCase) return 7;
  if (st === 'arrived') return 7;
  if (ACTIVE_STATUSES.includes(st) && !att.length) return 8;

  // ── watch only ──
  if (st==='mscsubmit' || st==='mscreview' || st==='caseopen') return 10;
  if (ACTIVE_STATUSES.includes(st) && last) return 10;   // MSC with Amazon, or agreed but box not landed
  if (st==='mscdenied') return 11;
  return 10;
}

// -- Escalated to Jack / MD -- its own section, not a queue band --------------
// Jack: "separate section on page - away from action centre". These are the only
// claims where HE is the blocker, so burying them under twenty-five of Sarah's
// Not-started rows meant he scrolled past his own work every morning.
//
// It used to be a banner carrying a number and nothing else -- and "Awaiting MD
// response" appeared in no list anywhere in the app, so once he had emailed the
// MD the claim went dark. Both states are listed here with the one button each
// of them needs.
// ── Check-ins Jack did not do ───────────────────────────────────────────────
// Sarah is allowed to check something in — sometimes Jack asks her to. So this
// reports rather than blocks, and each row is dismissed individually: "yes, that
// was me asking her". Reads the stamp written by applyCheckinOutcome; anything
// checked in before this existed carries no stamp and is silently ignored,
// because claiming to know who did those would be a lie.
// Claims sitting in the reimbursement flow that never had a check-in. Twelve
// existed when the rule went in — all arrived early July, before the check-in
// flow was the only door, so this is history rather than anyone bypassing it.
// Listed so they can be corrected rather than quietly carried forever.
// Claims sitting at "Check Discord" whose MSC has already been answered. The
// check-in used to overwrite the outcome, so these were told to submit an MSC
// that Amazon had already approved — and nothing on the card could get past it.
let MSC_MOVED = [];
function repairMscFirstClaims() {
  const out = [];
  DB.forEach(r => {
    if (r.status !== 'checkdiscord') return;
    if (!liveEvidenceLinks(r).length) return;   // evidence not confirmed yet — it belongs here
    const att = (r.msc_attempts || []).filter(a => a && a.outcome);
    const last = att.length ? att[att.length - 1] : null;
    if (!last) return;
    const to = last.outcome === 'approved'         ? 'mscapproved'
             : last.outcome === 'approved-reduced' ? 'mscreduced'
             : last.outcome === 'denied'           ? 'mscdenied'
             : last.outcome === 'error'            ? 'mscdenied'
             : last.outcome === 'needsdoc'         ? 'mscneedsdoc'
             : (last.outcome === 'review' || last.outcome === 'pending') ? 'mscreview'
             : '';
    if (!to || to === r.status) return;
    const ts = new Date().toISOString();
    if (!r.status_log) r.status_log = [];
    r.status_log.push(`${ts} | checkdiscord \u2192 ${to} (MSC was already answered when it was checked in)`);
    r.status = to; r.status_changed_at = ts;
    if (SUPABASE_READY && window.sbClient) {
      updateInSupabase(r.id, { status: to, status_changed_at: ts, status_log: r.status_log });
    }
    out.push({ code: r.rmv_code || '', name: r.name || '', to });
  });
  MSC_MOVED = out;
  return out.length;
}

function mscMovedHtml() {
  if (!MSC_MOVED.length) return '';
  let hidden = false;
  try { hidden = localStorage.getItem('rmv_mscmoved_hide') === '1'; } catch(e) {}
  if (hidden) return '';
  const label = st => (STATUS_LIST.find(x=>x.v===st)||{}).l || st;
  return `<div class="cka slim" style="border-color:color-mix(in srgb,var(--c-green) 38%,transparent);background:color-mix(in srgb,var(--c-green) 6%,transparent)" title="The MSC goes in when the removal is logged, but checking the box in used to overwrite that answer and send the claim back to Check Discord. These have been put where the MSC actually left them.">
    <div class="cka-hd">
      <span class="cka-t" style="color:var(--c-green);flex-shrink:0">${MSC_MOVED.length} moved on \u2014 MSC already answered:</span>
      <span class="mv-chips">${MSC_MOVED.slice(0,8).map(x=>`<span class="mv-chip"><b>${esc(x.code||x.name.slice(0,16))}</b> \u2192 ${esc(label(x.to))}</span>`).join('')}${MSC_MOVED.length>8?`<span class="mv-chip">+${MSC_MOVED.length-8} more</span>`:''}</span>
      <button class="cka-all" style="border-color:color-mix(in srgb,var(--c-green) 40%,transparent);color:var(--c-green);flex-shrink:0" onclick="hideMscMoved()">Got it</button>
    </div>
  </div>`;
}
function hideMscMoved() {
  try { localStorage.setItem('rmv_mscmoved_hide','1'); } catch(e) {}
  MSC_MOVED = []; renderPage(CURRENT_PAGE);
}

function jackWaitingHtml() {
  const daysIn = r => {
    const d = jackWaitDays(r);
    if (d !== null) return d;
    return r.status_changed_at ? Math.floor((Date.now()-new Date(r.status_changed_at))/86400000) : 0;
  };
  const rows = DB.filter(r => REIMB_STATUSES.includes(r.status)
                 && (needsJack(r) || r.status === 'escalated'))   // NOT mdsent — that is Amazon's clock
                 .sort((a,b) => daysIn(b) - daysIn(a));
  if (!rows.length) return '';
  const money = rows.reduce((a,r) => a + claimValue(r), 0);
  const oldest = daysIn(rows[0]) || 0;
  const mine = whoAmI() !== 'sarah';
  return `<div class="cka jw">
    <div class="cka-hd">
      <span class="cka-t">${rows.length} claim${rows.length!==1?'s':''} ${mine?'waiting on you':'waiting on Jack'}
        <span style="font-weight:400;color:var(--text3)">\u00b7 ${fmtMoney(money)} held up \u00b7 oldest ${oldest===0?'today':oldest+' day'+(oldest!==1?'s':'')}</span></span>
      <button class="cka-all" onclick="REIMB_FILTER='needsjack';navTo('reimb')">See them \u2192</button>
    </div>
    ${rows.slice(0,6).map(r => { const n = needsJack(r), d = daysIn(r);
      const ask = n ? n.text : 'Escalated to you \u2014 you have not emailed the MD yet';
      // The one button most likely to help, guessed from her own words. "Open
      // claim" is always there, so a wrong guess costs nothing.
      const ev = liveEvidenceLinks(r);
      const wantsPhoto = /photo|image|picture|pic\b|shot/i.test(ask);
      const extra = (wantsPhoto && ev.length)
        ? `<button class="jw-go" onclick="event.stopPropagation();openDiscordWithLink('${ev[0].url}')">Discord \u2197</button>` : '';
      return `<div class="jw-row" onclick="navToCard('${r.id}')">
        <span class="jw-d">${d===0?'today':d+'d'}</span>
        <span class="jw-m"><span class="jw-n">${r.rmv_code?`<b class="jw-code">${esc(r.rmv_code)}</b> `:''}${esc((r.name||'').slice(0,50))}</span>
          <span class="jw-ask">\u201c${esc((ask||'').slice(0,110))}\u201d</span>
          <span class="jw-st">${esc((STATE_CONFIG[r.status]||{}).label||r.status)}${
            hardDaysLeft(r)!==null?` \u00b7 ${hardDaysLeft(r)}d left on the claim`:''}</span></span>
        <span class="jw-v">${fmtMoney(claimValue(r))}</span>
        <span class="jw-acts">${extra}<button class="jw-go" onclick="event.stopPropagation();navToCard('${r.id}')">Open \u2192</button></span>
      </div>`; }).join('')}
    ${rows.length>6?`<div class="cka-more">and ${rows.length-6} more</div>`:''}
  </div>`;
}

function neverCheckedIn() {
  // "accepted as historic" in the trail is the durable version of the old
  // this-browser-only hide \u2014 accepted once, hidden on every computer.
  return DB.filter(r => REIMB_STATUSES.includes(r.status) && !r.checking_date
    && !(Array.isArray(r.status_log) && r.status_log.some(l => String(l).includes('accepted as historic'))));
}

function jackCheckinAlerts() {
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem('rmv_checkin_ack') || '[]'); } catch(e) {}
  const out = [];
  for (const r of DB) {
    const log = Array.isArray(r.status_log) ? r.status_log : [];
    // Acks written onto the claim — the durable version of "I asked for this".
    const acked = new Set();
    for (const line of log) {
      const a = String(line).match(/\| ack (\S+) \u00b7/) || String(line).match(/\| ack (\S+) ·/);
      if (a) acked.add(r.id + '|' + a[1]);
    }
    for (const line of log) {
      const m = String(line).match(/^(\S+) \| → (\S+) \((.*?)\) \| checked in by (.+)$/)
             || String(line).match(/^(\S+) \| \S+ → (writeoff) \((took the loss: .*?)\) \| by (.+)$/);
      if (!m) continue;
      if (/^Jack$/i.test(m[4])) continue;          // Jack's own actions are the norm
      const key = r.id + '|' + m[1];
      if (seen.includes(key) || acked.has(key)) continue;
      out.push({ r, key, at: m[1], outcome: m[3], by: m[4] });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

function ackCheckin(key) {
  // This browser remembers instantly…
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem('rmv_checkin_ack') || '[]'); } catch(e) {}
  seen.push(key);
  try { localStorage.setItem('rmv_checkin_ack', JSON.stringify(seen.slice(-500))); } catch(e) {}
  // …and the claim itself remembers for every browser. Local storage alone meant
  // Jack cleared these, opened the app elsewhere, and they all marched back.
  const rid = String(key).split('|')[0], ts = String(key).split('|')[1];
  const r = DB.find(x => x.id === rid);
  if (r) {
    if (!r.status_log) r.status_log = [];
    r.status_log.push(`${new Date().toISOString()} | ack ${ts} \u00b7 Jack confirmed this was asked for`);
    if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, { status_log: r.status_log });
  }
  renderPage(CURRENT_PAGE);
}

function ackAllCheckins() {
  const all = jackCheckinAlerts();
  if (!all.length) return;
  appDialog('Clear all ' + all.length + ' from this list? They stay in each claim’s history — this only takes them off your Overview.', {
    tone:'ask', title:'Clear the list', ok:'Clear them', cancel:'Keep them',
    onClose: yes => { if (!yes) return;
      let seen = []; try { seen = JSON.parse(localStorage.getItem('rmv_checkin_ack') || '[]'); } catch(e) {}
      all.forEach(a => {
        seen.push(a.key);
        const rr = a.r;
        if (rr) {
          if (!rr.status_log) rr.status_log = [];
          rr.status_log.push(`${new Date().toISOString()} | ack ${a.at} \u00b7 Jack confirmed this was asked for`);
          if (SUPABASE_READY && window.sbClient) updateInSupabase(rr.id, { status_log: rr.status_log });
        }
      });
      try { localStorage.setItem('rmv_checkin_ack', JSON.stringify(seen.slice(-500))); } catch(e) {}
      renderPage(CURRENT_PAGE); }
  });
}

function neverCheckedInHtml() {
  const rows = neverCheckedIn();
  if (!rows.length) return '';
  let dismissed = false;
  try { dismissed = localStorage.getItem('rmv_nci_hide') === '1'; } catch(e) {}
  if (dismissed) return '';

  // Every one of these carries the date the box arrived. That IS the check-in date
  // for a claim logged before the button existed, so the app can finish the whole
  // list in one press instead of asking twelve times for an answer it already has.
  const fixable = rows.filter(r => r.darr || r.dsub);
  const money   = rows.reduce((sum, r) => sum + cogVal(r) * qtyOf(r), 0);
  const dates   = rows.map(r => String(r.darr || r.dsub || '').slice(0,10)).filter(Boolean).sort();
  const span    = dates.length ? (dates[0] === dates[dates.length-1]
                    ? fmtDate(dates[0])
                    : `${fmtDate(dates[0])} \u2013 ${fmtDate(dates[dates.length-1])}`) : '';

  const row = r => {
    const d = String(r.darr || r.dsub || '').slice(0,10);
    const v = cogVal(r) * qtyOf(r);
    return `<div class="nci-row">
      <span class="nci-st">${esc((STATUS_LIST.find(x=>x.v===r.status)||{}).l || r.status)}</span>
      <span class="nci-nm" title="${esc(r.name||'')}">${esc((r.name||'').slice(0,58))}</span>
      ${v > 0 ? `<span class="nci-v">${fmtMoney(v)}</span>` : `<span class="nci-v none">no COG</span>`}
      <label class="nci-d" title="The date this was checked in. Filled from the arrival date \u2014 change it if you know better.">
        <input type="date" value="${d}" onchange="setCheckinDate('${r.id}', this.value)">
      </label>
    </div>`;
  };

  return `<div class="cka nci">
    <div class="cka-hd" style="flex-wrap:wrap;row-gap:6px">
      <span class="cka-t">${rows.length} claim${rows.length!==1?'s':''} in Reimbursements with no check-in date <span style="font-weight:400;color:var(--text3)">\u00b7 ${fmtMoney(money)} outside the deadline clocks \u2014 they pre-date the check-in button</span></span>
      <span style="flex:1"></span>
      ${fixable.length ? `<button class="cka-all" onclick="fixAllCheckinDates()">Use arrival dates (${fixable.length})</button>` : ''}
      <button class="cka-all" title="They came before the check-in button existed, so there is no real date to give them. This stops the app asking \u2014 on every computer \u2014 and invents nothing." onclick="acceptPreRuleClaims()">Leave them \u2014 stop asking</button>
      <button class="cka-all ghost2" onclick="hideNeverCheckedIn()">Hide</button>
    </div>
    <div class="nci-rows">${rows.slice(0,12).map(row).join('')}</div>
    ${rows.length>12?`<div class="cka-more">and ${rows.length-12} more \u2014 the buttons above cover them too</div>`:''}
  </div>`;
}

// One row, from the date box on the row itself. No dialog: the answer is already
// on screen, and asking twelve times for it is the thing that made this a chore.
function setCheckinDate(id, val) {
  const r = DB.find(x => x.id === id); if (!r || !val) return;
  r.checking_date = val;
  logActivity(r, 'check-in date set by hand (claim pre-dates the check-in button)');
  if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, { checking_date: val, status_log: r.status_log });
  renderPage(CURRENT_PAGE);
  flashSaved('Check-in date saved');
}

function fixAllCheckinDates() {
  const rows = neverCheckedIn().filter(r => r.darr || r.dsub);
  if (!rows.length) return;
  appDialog(`Set the check-in date on ${rows.length} claim${rows.length!==1?'s':''} to the date each box arrived?\n\nThat is the right date for claims logged before the check-in button existed, and it is what starts their deadline clocks. Any single one can still be changed afterwards.`, {
    tone:'ask', title:'Use the arrival dates', ok:`Set all ${rows.length}`, cancel:'Cancel',
    onClose: yes => {
      if (!yes) return;
      rows.forEach(r => {
        const d = String(r.darr || r.dsub).slice(0,10);
        r.checking_date = d;
        logActivity(r, 'check-in date set from the arrival date (bulk fix, claim pre-dates the check-in button)');
        if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, { checking_date: d, status_log: r.status_log });
      });
      renderPage(CURRENT_PAGE);
      flashSaved(`${rows.length} check-in dates set`);
    }
  });
}

// The honest way out. A claim logged before the check-in button existed has no
// true check-in date, and guessing one would put a made-up figure into the
// deadline maths. This records that they are historic and stops the nagging,
// without writing a date nobody can stand behind.
function acceptPreRuleClaims() {
  const rows = neverCheckedIn();
  if (!rows.length) return;
  appDialog(`Leave these ${rows.length} as they are?\n\nThey were logged before the check-in button existed, so there is no honest date to give them. They keep working exactly as now \u2014 they simply will not show a deadline countdown, and the app stops asking about them.\n\nNothing is deleted, and nothing new can join this list.`, {
    tone:'ask', title:'Historic claims \u2014 leave the dates blank', ok:'Leave them, stop asking', cancel:'Cancel',
    onClose: yes => {
      if (!yes) return;
      rows.forEach(r => {
        logActivity(r, 'no check-in date \u2014 pre-dates the check-in button, accepted as historic');
        if (SUPABASE_READY && window.sbClient) updateInSupabase(r.id, { status_log: r.status_log });
      });
      try { localStorage.setItem('rmv_nci_hide', '1'); } catch(e) {}
      renderPage(CURRENT_PAGE);
      flashSaved(`${rows.length} left as historic`);
    }
  });
}

function hideNeverCheckedIn() {
  appDialog('Hide this list? The claims stay exactly as they are — this only takes the reminder off your Overview. It comes back if a new one appears.', {
    tone:'ask', title:'Hide the list', ok:'Hide it', cancel:'Keep it',
    onClose: yes => { if (!yes) return;
      try { localStorage.setItem('rmv_nci_hide', '1'); } catch(e) {}
      renderPage(CURRENT_PAGE); }
  });
}

function checkinAlertHtml() {
  const rows = jackCheckinAlerts();
  if (!rows.length) return '';
  const ago = iso => { const d = Math.floor((Date.now() - new Date(iso)) / 86400000);
    return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };
  return `<div class="cka">
    <div class="cka-hd">
      <span class="cka-t">Done by someone other than you — ${rows.length} ${rows.length===1?'claim':'claims'}</span>
      <button class="cka-all" onclick="ackAllCheckins()">Clear all</button>
    </div>
    <div class="cka-sub">Check-ins are yours to make, and closing a claim as a loss is money we stopped chasing. Clear a row once you know it was meant.</div>
    ${rows.slice(0,8).map(a => `<div class="cka-row" onclick="navToCard('${a.r.id}')">
      <span class="cka-by">${esc(a.by)}</span>
      <span class="cka-nm">${esc((a.r.name||'').slice(0,56))}
        <span class="cka-meta">${esc(a.outcome)} · ${ago(a.at)}${a.r.rmv_code?' · '+esc(a.r.rmv_code):''}</span></span>
      <button class="cka-ok" onclick="event.stopPropagation();ackCheckin('${a.key}')" title="I asked her to do this one">I asked for this</button>
    </div>`).join('')}
    ${rows.length>8?`<div class="cka-more">and ${rows.length-8} more</div>`:''}
  </div>`;
}

function jackSectionHtml(escalated, mdSent, escOverdue, escMax) {
  // Three kinds of "only Jack can move this": escalations he must email the MD
  // about, ones already with the MD, and claims still waiting for his photos.
  const money = list => list.reduce((s,r)=>s+cogVal(r)*qtyOf(r), 0);   // per unit x units, never raw cog
  const photos = DB.filter(awaitingJacksPhotos);
  const all = [...escalated, ...mdSent, ...photos];
  const age = r => r.status_changed_at ? Math.floor((Date.now()-new Date(r.status_changed_at))/86400000) : null;
  const row = (r, kind) => {
    // For a claim waiting on photos, "days here" means days since you checked it
    // in — status_changed_at has not moved, so it would have read 0 days.
    const d = kind === 'pic'
      ? (() => { const t = r.checking_date || r.darr || r.dsub;
                 return t ? Math.floor((Date.now() - new Date(t)) / 86400000) : null; })()
      : age(r);
    const late = kind==='esc' && d!==null && d >= escMax;
    const v = cogVal(r)*qtyOf(r);
    return `<div class="jk-row" onclick="navToCard('${r.id}')">
      <span class="jk-kind ${kind}">${kind==='esc'?'Needs you':kind==='md'?'With the MD':'No photos yet'}</span>
      <span class="jk-nm">${(r.name||'').slice(0,58)}
        <span class="jk-meta">${[d!==null?(kind==='pic'?`checked in ${d} day${d!==1?'s':''} ago · nothing posted`:`${d} day${d!==1?'s':''} here`):null, r.rmv_code, r.asin, claimExpired(r)?'60-day window shut':null].filter(Boolean).join(' · ')}</span></span>
      ${late?`<span class="jk-late">over ${escMax} days</span>`:''}
      <span class="jk-val">${v>0?fmtMoney(v):'No COG'}</span>
      ${kind==='esc'
        ? `<button class="jk-do" onclick="event.stopPropagation();markMdSent('${r.id}')" title="You signal this by reacting on Discord — press it here once you have emailed the MD">✉ I have emailed the MD</button>`
        : kind==='md'
        ? `<button class="jk-do md" onclick="event.stopPropagation();openMdResponse('${r.id}')" title="The MD's answer comes back through the Amazon case log — record it here">The MD has replied</button>`
        : `<button class="jk-do pic" onclick="event.stopPropagation();showEvidenceCode(DB.find(x=>x.id==='${r.id}'))" title="Nothing has been posted for this claim yet. Tap for the code to put in Discord.">Show me the code</button>`}
    </div>`;
  };
  return `<div class="jk-sec">
    <div class="jk-head">
      <span class="jk-ico"><svg viewBox="0 0 16 16" fill="none" style="width:15px;height:15px"><path d="M8 13V3M3 8l5-5 5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
      <span class="jk-ttl">On you — escalated to Jack / MD
        <span class="jk-sub">${all.length} claim${all.length!==1?'s':''} · ${fmtMoney(money(all))} at stake${escOverdue.length?` · ${escOverdue.length} sitting over ${escMax} days`:''} — nobody else can move these</span></span>
      <button class="lnkbtn jk-view" onclick="event.stopPropagation();REIMB_FILTER='escalated';setTimeout(()=>navTo('reimb'),0)">Open in Reimbursements →</button>
    </div>
    <div class="jk-list">
      ${escalated.map(r=>row(r,'esc')).join('')}
      ${mdSent.map(r=>row(r,'md')).join('')}
      ${photos.map(r=>row(r,'pic')).join('')}
    </div>
  </div>`;
}
// "A-1" and "a1" are the same code to a human, so they have to be the same code
// to the search box — the stored form has a dash and the typed form usually
// does not, which made every evidence code unfindable by the person using it.
function codeAliases(code) {
  const c = String(code || '').trim();
  if (!c) return [];
  const bare = c.replace(/-/g, '');
  return bare === c ? [c] : [c, bare];
}

function buildReimbCard(r, today) {
  const sc = STATE_CONFIG[r.status] || STATE_CONFIG.checkdiscord;
  const cog = Number(r.cog||0);
  const ramt = Number(r.ramt||0);
  const shortfall = cog - ramt;
  const col = sc.color;
  const cardCls = 'rc rc-'+r.status;
  // Search used to scrape card.textContent, which never includes <input> values \u2014
  // so a case ID typed into its box was on screen and unfindable. Everything
  // searchable is collected from the record itself instead.
  const cardSearch = [
    r.name, r.asin, r.fnsku, r.sku, r.oid, r.reimbid, r.lpn,
    (r.cases||[]).map(c=>c && c.id).join(' '),
    SL[r.status]||r.status, r.reason, r.mscnotes, r.damage, r.unit_note, r.rmv_evidence_note,
    // Both spellings of the code. Jack types it into Discord without the dash,
    // so he searches for it without the dash — "a1" has to find A-1.
    ...codeAliases(r.rmv_code)
  ].filter(Boolean).join(' ').toLowerCase().replace(/"/g,'');

  // Step dots — TRUE workflow order (matches real life):
  // 1. Check Discord  2. MSC (submit→review)  3. Result  4. Case / Claim  5. Reimbursed
  const mscAttempts = r.msc_attempts||[];
  const lastMsc = mscAttempts.length ? mscAttempts[mscAttempts.length-1] : null;
  const mscOutcome = lastMsc?.outcome||'';
  const pastDiscord = ['mscsubmit','mscreview','mscapproved','mscreduced','mscdenied','mscneedsdoc','caseopen','reimbpending','reimbursed','escalated','mdsent'].includes(r.status);

  // Determine step state based on status AND msc_attempts
  const stepStates = [
    // Step 1 — Check Discord (you check in → VA checks Discord for photos/LPN/notes)
    r.status==='checkdiscord' ? 'active'
      : pastDiscord ? 'done'
      : '',

    // Step 2 — MSC (covers submit + under review)
    ['mscapproved','mscreduced','mscdenied','caseopen','reimbpending','reimbursed'].includes(r.status) ? 'done'
      : r.status==='mscneedsdoc' ? 'warn'
      : ['mscsubmit','mscreview'].includes(r.status) ? 'active'
      // escalated / awaiting-MD keep whatever MSC progress they already had
      : (['escalated','mdsent'].includes(r.status) && mscAttempts.length) ? 'done'
      : '',

    // Step 3 — Result
    r.status==='mscdenied' ? 'err'
      : (r.status==='escalated'||r.status==='mdsent') ? 'warn'
      : ['mscapproved','mscreduced','caseopen','reimbpending','reimbursed'].includes(r.status) ? 'done'
      : '',

    // Step 4 — Case / Claim
    ['reimbpending','reimbursed'].includes(r.status) ? 'done'
      : r.status==='caseopen' ? 'active'
      : ['mscapproved','mscreduced'].includes(r.status) ? 'warn'
      : '',

    // Step 5 — Confirming the money. Jack's stage 5: Amazon SAYING they pay and
    // the money LANDING are different days, and this node is the gap between.
    r.status==='reimbursed' ? 'done'
      : r.status==='reimbpending' ? 'active'
      : '',

    // Step 6 — Reimbursed, for real: the money is in the books.
    r.status==='reimbursed' ? 'done' : '',
  ];

  const stepLabels = ['Check Discord','MSC','Result','Case / Claim','Confirming £','Reimbursed'];
  const stepIcons  = {done:'✓', err:'✗', warn:'!', active:'', '':''};

  const _statusChangedAt = r.status_changed_at ? new Date(r.status_changed_at) : null;
  const _daysInStatus = _statusChangedAt ? Math.floor((new Date()-_statusChangedAt)/86400000) : null;

  const stepDots = stepStates.map((cls,i) => {
    const ic = stepIcons[cls];
    const num = ic || (i+1);
    let sub = '';
    if (i===1 && mscAttempts.length>1) sub = `<span class="rc-pseg-sub">#${mscAttempts.length}</span>`;
    else if (i===2 && r.status==='mscdenied' && lastMsc?.next_date) sub = `<span class="rc-pseg-sub">↻${fmtDate(lastMsc.next_date)}</span>`;
    // active colour comes from --rc-spine in CSS so the gradient/sheen can apply
    const segStyle = cls==='active' ? `--rc-spine:${col}` : '';
    const timeTag = (cls==='active' && _daysInStatus!==null) ? `<span class="rc-pseg-time">${_daysInStatus}d</span>` : '';
    const tip = cls==='done' ? 'Completed' : cls==='active' ? `Current step${_daysInStatus!==null?` — ${_daysInStatus} day${_daysInStatus===1?'':'s'} here`:''}`
              : cls==='err' ? 'Problem at this step' : cls==='warn' ? 'Needs attention' : 'Not reached yet';
    const stateWord = cls==='done'?'Done':cls==='active'?'Current step':cls==='err'?'Problem':cls==='warn'?'Attention':'Pending';
    return `<div class="rc-step ${cls}" title="${stepLabels[i]} — ${tip}">
      <span class="rc-step-dot">${num}</span>
      <span class="rc-step-lbl">${stepLabels[i]}${sub}${timeTag}</span>
      ${cls&&cls!=='done'?`<span class="rc-step-state">${stateWord}</span>`:''}
    </div>`;
  }).join('');

  // Animated progress rail that runs under the chevrons — fills to wherever this
  // claim has actually got to, so the bar reads as forward movement, not decoration.
  const _liveIdx = stepStates.findIndex(s=>['active','err','warn'].includes(s));
  const _doneCnt = stepStates.filter(s=>s==='done').length;
  const _atIdx = _liveIdx >= 0 ? _liveIdx : Math.max(0, _doneCnt - 1);
  // track runs dot-centre → dot-centre, so the fill is a straight fraction of the gaps
  const _pct = Math.round((_atIdx / (stepStates.length - 1)) * 100);
  // The rail shows *how far along* the claim is, so it keeps one calm colour
  // regardless of status — the chevrons already carry red/amber signalling.
  const _complete = r.status==='reimbursed';
  const pipeTrack = `<div class="rc-steps-track"><span class="rc-steps-fill${_complete?' done':''}" style="--p:${(_complete?100:_pct)/100}"></span></div>`;

  // ── 55/60-day Amazon clock timeline ──
  const tlBase = (typeof deadlineBase==='function') ? deadlineBase(r) : (r.checking_date||r.darr||r.dsub||null);
  let timelineHtml = '';
  if (tlBase && !HIST_STATUSES.includes(r.status)) {
    const elapsed = Math.max(0, Math.floor((new Date() - new Date(tlBase)) / 86400000));
    const pct = Math.min(100, (elapsed / 60) * 100);
    const _ds = deadlineState(r);
    const dLeft = _ds ? _ds.amazon : (60 - elapsed);
    const tlCol = _ds ? _ds.colour : 'var(--c-green)';
    // Buffer number while there is buffer; Amazon's real countdown after it,
    // with the other figure always alongside so nothing can be caught lying.
    const tlMsg = _ds ? `${_ds.headline} \u00b7 ${_ds.sub}` : `${dLeft}d left`;
    timelineHtml = `
    <div class="rc-timeline">
      <div class="rc-tl-head">
        <span class="rc-tl-lbl">Amazon 60-day claim window</span>
        <span class="rc-tl-days" style="color:${tlCol}">Day ${elapsed} · ${tlMsg}</span>
      </div>
      <div class="rc-tl-track">
        <div class="rc-tl-risk"></div>
        <div class="rc-tl-fill" style="width:${pct}%;background:${tlCol}"></div>
        <div class="rc-tl-now" style="left:calc(${pct}% - 1px)"></div>
      </div>
      <div class="rc-tl-ticks"><span class="rc-tl-tick">Check-in</span><span class="rc-tl-tick" style="color:${elapsed>=45?'var(--c-amber)':'var(--text3)'}">45d</span><span class="rc-tl-tick" style="color:${elapsed>=55?'var(--red)':'var(--text3)'}">55d risk</span><span class="rc-tl-tick">60d</span></div>
    </div>`;
  }

  const reasonTag = r.reason && r.reason!=='unknown' ? `<span class="rc-tag" style="background:var(--bg5);color:var(--text2)">${REASON_LABELS[r.reason]||r.reason}</span>` : '';
  const statusTag = `<span class="rc-tag" style="background:${withAlpha(col,'28')};color:${col};border:1px solid ${withAlpha(col,'55')}">${sc.label}</span>`;
  const codeTag = evidenceCodeChip(r);

  // Alert banner — with 5-day urgency overlay
  const statusChangedAt = r.status_changed_at ? new Date(r.status_changed_at) : null;
  const daysSinceStatusChange = statusChangedAt ? Math.floor((new Date()-statusChangedAt)/86400000) : null;
  
  let urgencyAlert = '';
  if ((r.status==='mscapproved'||r.status==='mscreduced') && !(r.cases&&r.cases.length)) {
    urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#3dd68c26,#3dd68c10);border-bottom:2px solid var(--c-green)">
      <span class="rc-alert-ico" style="background:#3dd68c22;color:var(--c-green)">✓</span>
      <span style="flex:1;color:var(--c-green);font-size:12px;font-weight:700">MSC Approved — open a Seller Support case to claim your money</span>
      <button class="rc-do" style="background:#3dd68c22;border-color:#3dd68c66;color:var(--c-green)" onclick="event.stopPropagation();openAddCase('${r.id}')">Log case →</button>
    </div>`;
  }
  if (r.status==='mscreview'||r.status==='mscsubmit') {
    if (daysSinceStatusChange!==null && daysSinceStatusChange>=5) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#f5a62326,#f5a62310);border-bottom:2px solid var(--c-amber)">
        <span class="rc-alert-ico" style="background:#f5a62322;color:var(--c-amber)">!</span>
        <span style="flex:1;color:var(--c-amber);font-size:12px;font-weight:700">${daysSinceStatusChange} days since submitted — check MSC result now</span>
        <a href="https://sellercentral.amazon.co.uk/inventory-reimbursement/cost-management" target="_blank" style="background:#f5a62322;border:1px solid #f5a62366;color:var(--c-amber);padding:5px 11px;border-radius:6px;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap">MSC Portal ↗</a>
        <button class="rc-do" style="background:#f5a62322;border-color:#f5a62366;color:var(--c-amber)" onclick="event.stopPropagation();openAddMsc('${r.id}')">Log result →</button>
      </div>`;
    } else if (daysSinceStatusChange!==null) {
      const daysLeft = 5 - daysSinceStatusChange;
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#4d8ef026,#4d8ef010);border-bottom:1px solid #4d8ef066">
        <span class="rc-alert-ico" style="background:#4d8ef022;color:var(--c-blue)">↻</span>
        <span style="flex:1;color:var(--c-blue);font-size:12px">Day ${daysSinceStatusChange} of 5 — check MSC result in ${daysLeft} day${daysLeft!==1?'s':''}</span>
        <a href="https://sellercentral.amazon.co.uk/inventory-reimbursement/cost-management" target="_blank" style="background:#4d8ef022;border:1px solid #4d8ef066;color:var(--c-blue);padding:5px 11px;border-radius:6px;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap">MSC Portal ↗</a>
      </div>`;
    }
  }
  if (r.status==='caseopen') {
    const _cse = (r.cases||[]).length ? r.cases[r.cases.length-1] : null;
    const _cd  = daysSinceStatusChange, _cw = SETTINGS.caseOpenMaxDays||5;
    if (_cd !== null && _cd < _cw) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#4d8ef026,#4d8ef010);border-bottom:1px solid #4d8ef066">
        <span class="rc-alert-ico" style="background:#4d8ef022;color:var(--c-blue)">\u23f3</span>
        <span style="flex:1;color:var(--c-blue);font-size:12px;font-weight:700">Case open${_cse?.id?` \u00b7 ${_cse.id}`:''} \u2014 waiting on Amazon, day ${_cd} of ${_cw}
          <span style="font-weight:500;color:var(--text2)">\u00b7 comes back to be chased by itself</span></span>
        ${_cse?.id?`<a href="${SC_CASE(_cse.id)}" target="_blank" style="background:#4d8ef022;border:1px solid #4d8ef066;color:var(--c-blue);border-radius:6px;padding:3px 10px;font-size:11px;font-weight:700;text-decoration:none" onclick="event.stopPropagation()">Open case \u2197</a>`:''}
        <button class="rc-do" style="background:#3dd68c22;border-color:#3dd68c66;color:var(--c-green)" onclick="event.stopPropagation();caseAnswered('${r.id}')">Amazon answered \u2192</button>
      </div>`;
    } else if (_cd !== null) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#f5a62326,#f5a62310);border-bottom:2px solid var(--c-amber)">
        <span class="rc-alert-ico" style="background:#f5a62322;color:var(--c-amber)">!</span>
        <span style="flex:1;color:var(--c-amber);font-size:12px;font-weight:700">${_cd} days of silence on case${_cse?.id?` ${_cse.id}`:''} \u2014 chase it</span>
        ${_cse?.id?`<a href="${SC_CASE(_cse.id)}" target="_blank" style="background:#f5a62322;border:1px solid #f5a62366;color:var(--c-amber);border-radius:6px;padding:3px 10px;font-size:11px;font-weight:700;text-decoration:none" onclick="event.stopPropagation()">Open case \u2197</a>`:''}
        <button class="rc-do" style="background:#3dd68c22;border-color:#3dd68c66;color:var(--c-green)" onclick="event.stopPropagation();caseAnswered('${r.id}')">Amazon answered \u2192</button>
      </div>`;
    }
  }
  // MSC rejected — show the 30-day clock, and NOTHING to do until it runs out.
  if (r.status==='mscdenied') {
    const w = mscWaitState(r);
    if (w && !w.ready) {
      const pct = Math.max(0, Math.min(100, ((w.waitDays - w.daysLeft) / w.waitDays) * 100));
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#4d8ef026,#4d8ef010);border-bottom:1px solid #4d8ef066">
        <span class="rc-alert-ico" style="background:#4d8ef022;color:var(--c-blue)">\u23f1</span>
        <span style="flex:1;color:var(--c-blue);font-size:12px;font-weight:700">MSC WAIT \u2014 ${w.daysLeft} day${w.daysLeft!==1?'s':''} remaining
          <span style="font-weight:500;color:var(--text2)">\u00b7 rejected ${fmtDate(w.rejectedOn)} \u00b7 you can update it on ${fmtDate(w.eligibleOn)}</span></span>
        <span class="msc-wait-bar" title="${w.waitDays - w.daysLeft} of ${w.waitDays} days"><span style="width:${pct.toFixed(1)}%"></span></span>
      </div>`;
    } else if (w && w.ready && w.windowClosed) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,color-mix(in srgb, var(--red) 15%, transparent),color-mix(in srgb, var(--red) 6%, transparent));border-bottom:2px solid var(--red)">
        <span class="rc-alert-ico" style="background:color-mix(in srgb, var(--red) 13%, transparent);color:var(--red)">\u2715</span>
        <span style="flex:1;color:var(--red);font-size:12px;font-weight:700">60-day window closed \u2014 a new MSC won't be accepted
          <span style="font-weight:500;color:var(--text2)">\u00b7 the wait ended ${fmtDate(w.eligibleOn)} but the claim window shut first \u00b7 escalate or write it off</span></span>
      </div>`;
    } else if (w && w.ready) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#f5a62326,#f5a62310);border-bottom:2px solid var(--c-amber)">
        <span class="rc-alert-ico" style="background:#f5a62322;color:var(--c-amber)">\u21bb</span>
        <span style="flex:1;color:var(--c-amber);font-size:12px;font-weight:700">MSC UPDATE DUE \u2014 update MSC now
          <span style="font-weight:500;color:var(--text2)">\u00b7 the ${w.waitDays}-day wait ended ${w.overdueBy?fmtDate(w.eligibleOn)+' ('+w.overdueBy+'d ago)':'today'}${w.lastValue?' \u00b7 last submitted '+fmtMoney(w.lastValue):''}</span></span>
        <a href="https://sellercentral.amazon.co.uk/inventory-reimbursement/cost-management" target="_blank" style="background:#f5a62322;border:1px solid #f5a62366;color:var(--c-amber);padding:5px 11px;border-radius:6px;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap">MSC Portal \u2197</a>
        <button class="rc-do" style="background:#f5a62322;border-color:#f5a62366;color:var(--c-amber)" onclick="event.stopPropagation();openAddMsc('${r.id}')">Log attempt #${w.nextNo} \u2192</button>
      </div>`;
    }
  }
  if (r.status==='reimbpending') {
    if (daysSinceStatusChange!==null && daysSinceStatusChange>=5) {
      urgencyAlert = `<div class="rc-alert" style="background:linear-gradient(90deg,#06b6d426,#06b6d410);border-bottom:2px solid var(--c-cyan-alt)">
        <span class="rc-alert-ico" style="background:#06b6d422;color:var(--c-cyan-alt)">£</span>
        <span style="flex:1;color:var(--c-cyan-alt);font-size:12px;font-weight:700">${daysSinceStatusChange} days — check Amazon, reimbursement should have reflected</span>
        <button class="rc-do" style="background:#06b6d422;border-color:#06b6d466;color:var(--c-cyan-alt)" onclick="event.stopPropagation();markReimbursed('${r.id}')">Mark reimbursed →</button>
        ${r.reimbid?`<a href="https://sellercentral.amazon.co.uk/reportcentral/REIMBURSEMENTS/0/%7B%22filters%22:[%22%22,%22%22,%22${r.reimbid}%22,%22%22],%22pageOffset%22:1,%22searchDays%22:365%7D" target="_blank" style="background:#06b6d422;border:1px solid #06b6d455;color:var(--c-cyan-alt);padding:5px 11px;border-radius:6px;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap">Check Reimb ↗</a>`:''}
      </div>`;
    }
  }

  const alertHtml = urgencyAlert || (sc.alert ? (() => {
    const txt = sc.alert.text;
    const m = txt.match(/^(\S+)\s+(.*)$/);
    const ico = m ? m[1] : '•';
    const body = m ? m[2] : txt;
    const act = reimbNextAction(r);
    const actBtn = act ? `<button class="rc-do" style="background:${withAlpha(col,'22')};border-color:${withAlpha(col,'66')};color:${col}" onclick="event.stopPropagation();${act.call}">${act.label} →</button>` : '';
    return `
    <div class="rc-alert" style="background:linear-gradient(90deg,${withAlpha(col,'1f')},${withAlpha(col,'0d')});border-bottom:2px solid ${withAlpha(col,'66')}">
      <span class="rc-alert-ico" style="background:${withAlpha(col,'22')};color:${col}">${ico}</span>
      <span style="flex:1;color:${col};font-size:12px;font-weight:600">${body}</span>
      ${actBtn}
    </div>`;
  })() : '');

  // Case ID
  const latestCase = (r.cases||[]).slice(-1)[0];
  const caseDisplay = latestCase?.id
    ? `<a href="https://sellercentral.amazon.co.uk/cu/case-dashboard/view-case?caseID=${latestCase.id}" target="_blank" style="color:var(--blue);font-family:var(--mono);font-size:12px;text-decoration:none" onclick="copyText('${latestCase.id}')">${latestCase.id} ↗</a>`
    : `<span style="color:var(--text3)">--</span>`;

  // COG is per unit, so a card covering N units is exposed for N × COG.
  const rcUnits = r.qord || 1;
  const cogTotal = +(cog * rcUnits).toFixed(2);
  const shortfallTotal = cogTotal - ramt;
  const shortfallDisplay = cog>0&&ramt>0
    ? (shortfallTotal>0.01 ? `<span style="color:var(--red);font-weight:700">-${fmtMoney(shortfallTotal)}</span>` : `<span style="color:var(--c-green);font-weight:700">None ✓</span>`)
    : `<span style="color:var(--text3)">--</span>`;

  // COG/Reimb display
  const cogDisplay = cog>0 ? `<span style="color:var(--c-amber);font-weight:700">${fmtMoney(cog)}</span>` : `<span style="color:var(--text3)">--</span>`;
  const ramtDisplay = ramt>0 ? `<span style="color:var(--c-green);font-weight:700">${fmtMoney(ramt)}</span>` : `<span style="color:var(--text3)">--</span>`;

  // Reupdate / Next MSC update
  const reupdateOverdueDays = r.reupdate && r.reupdate < today ? Math.ceil((new Date()-new Date(r.reupdate))/86400000) : 0;
  const reupdateHtml = r.reupdate
    ? (r.reupdate<=today
        ? `<span style="color:var(--red);font-weight:700">⚠ ${fmtDate(r.reupdate)}</span><span style="display:inline-block;background:color-mix(in srgb, var(--red) 13%, transparent);border:1px solid color-mix(in srgb, var(--red) 40%, transparent);color:var(--red);border-radius:4px;padding:1px 5px;font-size:10px;font-weight:700;margin-left:6px">${reupdateOverdueDays}d overdue</span>`
        : `<span style="color:var(--c-amber)">⏰ ${fmtDate(r.reupdate)}</span>`)
    : `<span style="color:var(--text3)">--</span>`;

  // Age / deadline
  const daysOpen = r.darr ? Math.ceil((new Date()-new Date(r.darr))/86400000) : null;
  const d60 = deadline60(r);
  const ageLabel = d60===null?'Closed ✓':d60<=0?'Expired':d60+'d left';
  const ageColor = d60===null?'var(--c-green)':d60<=0?'var(--red)':d60<=14?'var(--c-amber)':'var(--c-green)';

  // Right sidebar per state
  let rightContent = '';
  if(r.status==='reimbpending'){
    const d = _daysInStatus, wait = SETTINGS.reimbVerifyDays||5;
    const late = d!==null && d>=wait;
    rightContent = `<div class="rc-right-label">Waiting on payment</div>
      <div class="rc-right-val" style="color:${late?'var(--c-amber)':'var(--c-cyan-alt)'}">${d!==null?d+'d':'--'}</div>
      <div class="rc-right-sub">${late?`\u26a0 Amazon normally pays within 3\u2013${wait} days \u2014 check and close it`:`Amazon usually pays within 3\u2013${wait} days`}</div>`;
  } else if(r.status==='transit'){
    rightContent = `<div class="rc-right-label">In transit</div>
      <div class="rc-right-val" style="color:var(--c-blue)">\u2192</div>
      <div class="rc-right-sub">Not arrived at BDL yet</div>`;
  } else if(r.status==='checkdiscord'){
    rightContent = `<div class="rc-right-label">Days at BDL</div>
      <div class="rc-right-val" style="color:var(--c-amber)">${daysOpen??'--'}</div>
      <div class="rc-right-sub">Waiting for the MSC to be started</div>`;
  } else if(r.status==='mscsubmit'||r.status==='mscreview'){
    rightContent = `<div class="rc-right-label">Days open</div><div class="rc-right-val" style="color:${col}">${daysOpen??'--'}</div><div class="rc-right-sub">Since arrival${r.status==='mscreview'?' · ~7 day SLA':''}</div>`;
  } else if(r.status==='mscapproved'){
    rightContent = `<div class="rc-right-label">Amazon agreed</div><div class="rc-right-val" style="color:var(--c-green)">100%</div><div class="rc-right-sub" style="color:var(--c-green)">of the claim \u2014 open a case to collect it</div>`;
  } else if(r.status==='mscreduced'){
    const _recTot = +(cogVal(r) * qtyOf(r)).toFixed(2);   // the whole claim, not one unit
    const p=_recTot>0?Math.min(999,Math.round((ramt/_recTot)*100)):0;
    rightContent=`<div class="rc-right-label">Recovery</div><div class="rc-right-val" style="color:var(--c-amber)">${p}%</div><div class="rc-right-sub">${fmtMoney(ramt)} of ${fmtMoney(_recTot)}</div><div style="background:var(--bg5);border-radius:4px;height:8px;margin-top:8px;overflow:hidden"><div style="background:var(--c-amber);width:${p}%;height:100%;border-radius:4px;box-shadow:0 0 8px #f5a62344"></div></div>`;
  } else if(r.status==='mscdenied'){
    // NOT an expiring appeal window — it's a mandatory WAIT. When it ends we GAIN
    // the ability to update the MSC, so nothing here should read as a lost chance.
    const w = mscWaitState(r);
    const wait = SETTINGS.mscWaitDays || 30;
    let waitHtml;
    if (!w) {
      waitHtml = `<div style="font-size:11px;color:var(--red)">Enter the rejection date to start the ${wait}-day clock \u2193</div>`;
    } else if (!w.ready) {
      const pct = Math.max(0, Math.min(100, ((wait - w.daysLeft) / wait) * 100));
      waitHtml = `<div class="rc-right-val" style="color:var(--c-blue);font-size:22px;font-weight:800">${w.daysLeft}d</div>
        <div class="rc-right-sub">to wait \u00b7 can update ${fmtDate(w.eligibleOn)}</div>
        <div style="background:var(--bg5);border-radius:4px;height:8px;margin-top:8px;overflow:hidden"><div style="background:var(--c-blue);width:${pct.toFixed(1)}%;height:100%;border-radius:4px"></div></div>`;
    } else {
      waitHtml = `<div class="rc-right-val" style="color:var(--c-amber);font-size:17px;font-weight:800">UPDATE DUE</div>
        <div class="rc-right-sub">wait ended ${fmtDate(w.eligibleOn)}${w.overdueBy?` \u00b7 ${w.overdueBy}d ago`:''}</div>`;
    }
    rightContent = `
      <div class="rc-right-label">MSC rejected on</div>
      <input type="date" class="rc-msc-date-input" style="border-color:color-mix(in srgb, var(--red) 27%, transparent);color:var(--text);margin-bottom:8px"
        value="${r.dmsc_checked||w?.rejectedOn||''}"
        onchange="setMscRejectionDate('${r.id}', this.value)"
        title="The date Amazon rejected the MSC. The ${wait}-day wait is worked out from this.">
      <div class="rc-right-label" style="margin-top:4px">${wait}-day MSC wait</div>
      ${waitHtml}
      <div class="rc-right-sub" style="margin-top:8px;font-size:11px;color:var(--text2);line-height:1.5">Amazon won't accept an update until the wait is over. It'll appear in your queue on the day \u2014 you decide the new figure then.</div>`;
  } else if(r.status==='mscneedsdoc'){
    rightContent = `<div class="rc-right-label">Blocked</div><div class="rc-right-val" style="color:var(--c-purple);font-size:16px">Invoice needed</div><div class="rc-right-sub">Find in purchase sheet</div>`;
  } else if(r.status==='caseopen'){
    const d = _daysInStatus;
    const chase = d!==null && d>=5;
    rightContent = `<div class="rc-right-label">Days since case opened</div><div class="rc-right-val" style="color:${chase?'var(--c-amber)':'var(--c-cyan)'}">${d!==null?d+'d':'--'}</div><div class="rc-right-sub" style="${chase?'color:var(--c-amber)':''}">${chase?'⚠ Past Amazon SLA — chase the case':'Amazon support SLA ~3-5 days'}</div>`;
  } else if(r.status==='escalated'){
    // "Escalated to Jack" means JACK must act — it is not a waiting room.
    const d = _daysInStatus, max = SETTINGS.escalatedMaxDays||14;
    const over = d!==null && d>max, warn = d!==null && d>max-4;
    const col = over?'var(--red)':warn?'var(--c-amber)':'var(--c-pink)';
    rightContent = `<div class="rc-right-label">Waiting on Jack</div>
      <div class="rc-right-val" style="color:${col}">${d!==null?d+'d':'--'}</div>
      <div class="rc-right-sub" style="color:${col}">${over?`\u26a0 ${d-max}d over the ${max}-day limit`:(d===max?'Due today \u2014 last day':warn?`Due in ${max-d}d`:`Limit ${max} days`)}</div>
      <div class="rc-esc-track"><span style="width:${d!==null?Math.min(100,Math.round(d/max*100)):0}%;background:${col}"></span></div>`;
  } else if(r.status==='mdsent'){
    const d = _daysInStatus, max = SETTINGS.mdResponseMaxDays||14;
    const over = d!==null && d>max;
    const col = over?'var(--red)':'var(--c-purple-alt)';
    rightContent = `<div class="rc-right-label">Waiting on MD</div>
      <div class="rc-right-val" style="color:${col}">${d!==null?d+'d':'--'}</div>
      <div class="rc-right-sub" style="color:${col}">${over?`\u26a0 ${d-max}d with no reply \u2014 chase it`:'Jack has done his part'}</div>
      <div class="rc-esc-track"><span style="width:${d!==null?Math.min(100,Math.round(d/max*100)):0}%;background:${col}"></span></div>`;
  }

  // Jack, 3 Sep: "can we add a waiting on jack button/stats."
  //
  // A claim blocked on Jack is blocked on Jack whatever stage it sits at, so this
  // takes the panel over \u2014 same as the MD wait does. Nothing is lost: the stage
  // age is still on the stepper ("Case / Claim 20d"), and the panel now answers
  // the question that actually stops the work, which the stage age does not.
  const _njp = needsJack(r);
  if (_njp) {
    const d = jackWaitDays(r), max = SETTINGS.jackResponseMaxDays || 3;
    const over = d !== null && d > max;
    const col = over ? 'var(--red)' : 'var(--c-pink)';
    rightContent = `<div class="rc-right-label">Waiting on Jack</div>
      <div class="rc-right-val" style="color:${col}">${d!==null?d+'d':'--'}</div>
      <div class="rc-right-sub" style="color:${col}" title="${esc(_njp.text)}">${over?`\u26a0 ${d-max}d over \u2014 chase him`:'\u201c'+esc((_njp.text||'').slice(0,46))+((_njp.text||'').length>46?'\u2026':'')+'\u201d'}</div>
      <div class="rc-esc-track"><span style="width:${d!==null?Math.min(100,Math.round(d/max*100)):0}%;background:${col}"></span></div>`;
  }

  const showMscDate = ['mscreview','mscsubmit'].includes(r.status);
  const _panel = reimbPanelSplit(r, col);
  // Same sentence the detail popup shows, so the card and the popup always agree.
  const _nextStep = (()=>{ try { return renderSteps(r); } catch(e) { return ''; } })();
  // MSC_STATUS_LIST doubles as the filter chips, so it carries entries that are
  // views rather than statuses. The chips already strip them; this dropdown never
  // did, and picking one wrote a status no page could show — which is how a live
  // claim went missing on 4 Sep. Only real statuses are offered.
  const statusOpts = MSC_STATUS_LIST.filter(s=>ALL_STATUSES.includes(s.v))
    .map(s=>`<option value="${s.v}"${r.status===s.v?' selected':''}>${s.l}</option>`).join('');

  return `
  <div class="${cardCls}" data-id="${r.id}" data-search="${cardSearch}">
    <div data-product="${r.name}" data-asin="${r.asin}" data-removid="${r.oid}"></div>
    ${alertHtml}
    ${(()=>{const n=needsJack(r);if(!n)return '';const d=jackWaitDays(r);
      return `<div class="rc-jackask"><span class="rc-jackask-ico">\u23f8</span>
        <span class="rc-jackask-m"><b>Waiting on Jack</b> \u00b7 asked ${d===0?'today':d+' day'+(d!==1?'s':'')+' ago'}
        <em>\u201c${esc(n.text)}\u201d</em></span>
        <button class="rc-jackask-go" onclick="event.stopPropagation();clearJackFlag('${r.id}')"
          title="You have what you needed \u2014 put it back on your list">\u2713 Got it \u2014 carry on</button>
        <button class="rc-jackask-ed" onclick="event.stopPropagation();askJackFor('${r.id}')" title="Change what you asked for">Edit</button></div>`;})()}
    <div class="rc-header">
      <div class="rc-header-left">
        <div class="rc-name">${r.name}</div>
        <div class="rc-lastact">${(()=>{ const la = lastActionedAt(r), s = snoozeInfo(r);
          // The header has the room the chip does not, so it spells the whole thing
          // out: when it was put down, how long for, and what is left to run.
          const snz = s ? ` \u00b7 <span style="color:var(--c-amber)">snoozed ${fmtDate(s.since)}${s.by?` by ${esc(s.by)}`:''}${s.totalDays?` for ${s.totalDays}d`:''} \u00b7 ${s.leftLabel} (back ${fmtDate(s.until)})</span>` : '';
          return la ? `Last actioned <b>${fmtDateTime(la)}</b>${snz}`
                    : `<span style="color:var(--text3)">Never actioned</span>${snz}`; })()}</div>
        <div class="rc-meta">
          <span style="font-size:9.5px;color:var(--text2);font-weight:600">ASIN</span><button class="rc-copy" onclick="copyText('${r.asin}',this)" title="Click to copy">${r.asin}</button>
          ${r.fnsku?`<span style="font-size:9.5px;color:var(--text2);font-weight:600;margin-left:2px">FNSKU</span><button class="rc-copy" onclick="copyText('${r.fnsku}',this)" title="Click to copy">${r.fnsku}</button>`:''}
          ${r.sku?`<span style="font-size:9.5px;color:var(--text2);font-weight:600;margin-left:2px">SKU</span><button class="rc-copy" onclick="copyText('${r.sku}',this)" title="Click to copy">${r.sku}</button>`:''}
          ${r.oid?`<a class="rc-oid" href="https://sellercentral.amazon.co.uk/recoveryui/removal-order/detail?sourceRemovalOrderId=${r.oid}" target="_blank">${r.oid} ↗</a>`:''}
          <a href="https://sellercentral.amazon.co.uk/inventory-reimbursement/cost-management" target="_blank" style="font-size:9.5px;font-weight:700;color:var(--amber);background:var(--amber-bg);border:1px solid color-mix(in srgb, var(--amber) 27%, transparent);border-radius:4px;padding:1px 7px;text-decoration:none;margin-left:4px;transition:all .12s" onmouseover="this.style.borderColor='var(--amber)'" onmouseout="this.style.borderColor='color-mix(in srgb, var(--amber) 27%, transparent)'">MSC ↗</a>
        </div>
      </div>
      <div class="rc-tags">${(()=>{ const n = needsJack(r); if (!n) return '';
        const d = jackWaitDays(r);
        return `<span class="rc-tag rc-jacktag" title="Waiting on Jack &mdash; &quot;${esc(n.text)}&quot; · asked ${d===0?'today':d+' day'+(d!==1?'s':'')+' ago'}">⏸ WAITING ON JACK${d?` · ${d}d`:''}</span>`; })()}${codeTag}${qtyOf(r)>1?`<span class="rc-tag" style="background:var(--cyan-bg);color:var(--cyan);border:1px solid var(--cyan-dim)" title="This claim covers ${r.qord} units">×${r.qord} units</span>`:''}${reasonTag}<span style="position:relative;display:inline-block"><span class="rc-tag rc-statustag" style="background:${withAlpha(col,'1f')};color:${col};border:1px solid ${withAlpha(col,'55')}" onclick="event.stopPropagation();toggleStatusPop('${r.id}')" title="Click to change status"><span class="rc-tag-dot" style="background:${col};box-shadow:0 0 6px ${col}"></span>${sc.label}<span class="rc-pop-chev">▾</span></span>${reimbStatusPopover(r)}</span></div>
    </div>
    <div class="rc-topbars">
      <div class="rc-progress">
        <div class="rc-steps">
          ${pipeTrack}
          <div class="rc-steps-row">${stepDots}</div>
        </div>
      </div>
      ${timelineHtml}
    </div>
    <div class="rc-body">

      <div class="rc-sec rc-sec-status" style="--sec:${col}">
        <div class="rc-sec-rail"><span class="rc-sec-eye">Status</span><span class="rc-sec-nm">Where it is</span></div>
        <div class="rc-sec-main rc-statusgrid">
          <div class="rc-statuscol rc-statusstate">
            ${rightContent}
            ${showMscDate && r.status!=='mscdenied' ? `<div class="rc-right-label" style="margin-top:9px">Next MSC update date</div><input type="date" class="rc-msc-date-input" style="border-color:${withAlpha(col,'44')};color:${col}" value="${r.reupdate||''}" onchange="upd('${r.id}','reupdate',this.value);renderReimb()">` : ''}
          </div>
          ${_nextStep ? `<div class="rc-statuscol rc-statusnext">
            <div class="rc-right-label">Do this next</div>
            ${_nextStep}
          </div>` : ''}
          <div class="rc-statuscol rc-statusact">${_panel.tail}</div>
        </div>
      </div>

      ${_panel.ladder.trim() ? `<div class="rc-sec" style="--sec:var(--c-blue)">
        <div class="rc-sec-rail"><span class="rc-sec-eye">MSC</span><span class="rc-sec-nm">Attempt history</span></div>
        <div class="rc-sec-main rc-ladsec">${_panel.ladder}${sameAsinHistoryHtml(r)}</div>
      </div>` : ''}

      <div class="rc-sec" style="--sec:var(--c-amber)">
        <div class="rc-sec-rail"><span class="rc-sec-eye">Financials</span><span class="rc-sec-nm">Money at risk</span></div>
        <div class="rc-sec-main">
          <label class="rc-f"><span class="rc-f-l">Units claiming</span>
            <span class="rc-f-v"><span style="color:${rcUnits>1?'var(--cyan)':'var(--text2)'};font-weight:700">${rcUnits}</span>
              <input class="inl-input rc-f-in" type="number" min="1" step="1" value="${rcUnits}" title="How many units this claim covers" onchange="upd('${r.id}','qord',Math.max(1,Math.round(+this.value)||1));this.value=qtyOf(DB.find(x=>x.id==='${r.id}'));flashSaved(this);renderReimb()"></span></label>
          <label class="rc-f"><span class="rc-f-l">Cost of goods${rcUnits>1?' · per unit':''}</span>
            <span class="rc-f-v">${cogDisplay}
              <input class="inl-input rc-f-in" type="number" step="0.01" value="${cog||''}" placeholder="0.00" onchange="upd('${r.id}','cog',+this.value);flashSaved(this);renderReimb()"></span></label>
          ${rcUnits>1&&cog>0?`<div class="rc-f"><span class="rc-f-l">Total COG</span>
            <span class="rc-f-v"><span style="color:var(--c-amber);font-weight:800">${fmtMoney(cogTotal)}</span><span style="color:var(--text3);font-size:10.5px">${rcUnits} × ${fmtMoney(cog)}</span></span></div>`:''}
          <label class="rc-f"><span class="rc-f-l">Reimbursed</span>
            <span class="rc-f-v">${ramtDisplay}
              <input class="inl-input rc-f-in" type="number" step="0.01" value="${ramt||''}" placeholder="0.00" onchange="upd('${r.id}','ramt',+this.value);flashSaved(this);renderReimb()"></span></label>
          <div class="rc-f"><span class="rc-f-l">Shortfall <span style="color:var(--text3);font-weight:500">auto</span></span>
            <span class="rc-f-v rc-f-calc">${shortfallDisplay}</span></div>
          <div class="rc-f rc-f-hist">${mscAsinHintHtml(r, cog)}</div>
        </div>
      </div>

      <div class="rc-sec" style="--sec:var(--c-cyan)">
        <div class="rc-sec-rail"><span class="rc-sec-eye">Case data</span><span class="rc-sec-nm">Claim tracking</span></div>
        <div class="rc-sec-main">
          <div class="rc-f"><span class="rc-f-l">Removed by Amazon</span>
            <span class="rc-f-v rc-f-calc" style="font-variant-numeric:tabular-nums" title="The removal date from Seller Central \u2014 the 60-day claim window runs from here">${r.dsub ? fmtDate(r.dsub) : '<span style=\"color:var(--text3)\">--</span>'}</span></div>
          <div class="rc-f"><span class="rc-f-l">Checked in</span>
            <span class="rc-f-v rc-f-calc" style="font-variant-numeric:tabular-nums">${fmtDate(r.checking_date||r.darr||r.dsub)}</span></div>
          <div class="rc-f"><span class="rc-f-l">Next MSC update</span>
            <span class="rc-f-v rc-f-calc">${(()=>{
              if (r.reupdate) return reupdateHtml;
              const w = mscWaitState(r);   // fall back to the date the 30-day rule works out
              if (!w) return reupdateHtml;
              return `<span style="color:${w.ready?'var(--c-amber)':'var(--c-blue)'}" title="Worked out from the rejection on ${fmtDate(w.rejectedOn)}">${fmtDate(w.eligibleOn)}</span><span style="color:var(--text3);font-size:10px">derived</span>`;
            })()}</span></div>
          <label class="rc-f"><span class="rc-f-l">Amazon case ID</span>
            <span class="rc-f-v"><input class="inl-input rc-f-in" type="text" value="${latestCase?.id||''}" placeholder="Enter case ID" style="font-family:var(--mono);text-align:left" onchange="saveCaseId('${r.id}', this.value)">${latestCase?.id ? `<a href="https://sellercentral.amazon.co.uk/cu/case-dashboard/view-case?ref=sc_cd_lobby_vc_v3&ie=UTF&caseID=${latestCase.id}" target="_blank" class="rc-f-go" style="color:var(--blue)">Open ↗</a>` : ''}</span></label>
          <label class="rc-f"><span class="rc-f-l">Reimbursement ID</span>
            <span class="rc-f-v"><input class="inl-input rc-f-in" type="text" value="${r.reimbid||''}" placeholder="e.g. 8318367312" style="font-family:var(--mono);text-align:left" onchange="upd('${r.id}','reimbid',this.value);flashSaved(this);renderReimb()">${r.reimbid ? `<a href="https://sellercentral.amazon.co.uk/reportcentral/REIMBURSEMENTS/0/%7B%22filters%22:[%22%22,%22%22,%22${r.reimbid}%22,%22%22],%22pageOffset%22:1,%22searchDays%22:365%7D" target="_blank" class="rc-f-go" style="color:var(--green)">View ↗</a>` : ''}</span></label>
        </div>
      </div>

      <div class="rc-sec" style="--sec:var(--c-purple)">
        <div class="rc-sec-rail"><span class="rc-sec-eye">Documents</span><span class="rc-sec-nm">Evidence</span></div>
        <div class="rc-sec-main rc-evsec">
          ${(() => {
            const links = evidenceLinks(r);
            const live  = links.filter(l => l && !l.gone);
            const goneN = links.length - live.length;
            const pics  = live.reduce((t, l) => t + (typeof l.files === 'number' ? l.files : 0), 0);
            const inv   = (r.invoice_link || '').trim();
            const invNeeded = r.status === 'mscneedsdoc';

            // The verdict. This is the half-second answer while scrolling 70 cards.
            const verdict = live.length
              ? `<span class="ev-v ok"><span class="ev-v-i">\u2713</span>
                   <span class="ev-v-t"><b>Evidence in</b>
                     <em>${live.length} message${live.length !== 1 ? 's' : ''}${pics ? ` \u00b7 ${pics} photo${pics !== 1 ? 's' : ''}` : ''}${goneN ? ` \u00b7 ${goneN} deleted` : ''}</em></span></span>`
              : `<span class="ev-v need"><span class="ev-v-i">!</span>
                   <span class="ev-v-t"><b>Evidence required</b>
                     <em>${goneN ? (goneN === 1 ? 'the only message was deleted in Discord' : `all ${goneN} messages were deleted in Discord`) : 'paste the Discord message link'}</em></span></span>`;

            // One chip per message. The chip body is the Open button; the two
            // destructive controls stay worded and visible — a VA must never have
            // to hover to discover how to undo a wrong link.
            const chips = links.map((l, i) => {
              const also = sharedWith(l.url, r.id);
              const shown = also.slice(0, 2), extra = also.length - shown.length;
              return `
                <div class="ev-c${l.gone ? ' gone' : ''}">
                  <button class="ev-c-open" title="${l.gone ? 'This message was deleted in Discord \u2014 opening it may find nothing. The record is kept on purpose.' : 'Open this message in Discord'}"
                    onclick="event.stopPropagation();openDiscordWithLink('${l.url}')">
                    <span class="ev-c-dot"></span>
                    <span class="ev-c-dc">Discord</span>
                    <span class="ev-c-m">${evChipMeta(l)}</span>
                    <span class="ev-c-go">\u2197</span>
                  </button>
                  <button class="ev-c-b" title="Copy the Discord link itself" onclick="event.stopPropagation();copyText('${l.url}');flashSaved('Discord link copied')">Copy link</button>
                  ${also.length ? `<span class="ev-c-tag box" title="Your Discord message named more than one claim, so this photo set is evidence for the whole box and is attached to every claim it names. It is on this claim AND on ${esc(also.join(', '))} \u2014 that is correct, not a mix-up.">\u25a3 also on ${esc(shown.join(' '))}${extra > 0 ? ` +${extra}` : ''}</span>` : ''}
                  ${l.gone ? `<span class="ev-c-tag del" title="The Discord message was deleted${l.goneAt ? ' on ' + fmtDate(String(l.goneAt).slice(0,10)) : ''}. The record is kept so nothing disappears without trace, but it no longer counts as evidence.">Deleted</span>` : ''}
                  ${l.how === 'manual' ? `<span class="ev-c-hand" title="Linked here by hand, not matched by the bot">by hand</span>` : ''}
                  <button class="ev-c-b" title="Wrong claim? Move it straight onto the right one" onclick="event.stopPropagation();reassignEvidence('${r.id}',${i})">Wrong claim →</button>
                  <button class="ev-c-b" title="Not sure whose it is? Send it back to the Unmatched queue to place later" onclick="event.stopPropagation();moveEvidence('${r.id}',${i})">Move</button>
                  <button class="ev-c-b x" title="Remove this link from the claim" onclick="event.stopPropagation();removeEvidenceLink('${r.id}',${i})">\u00d7</button>
                </div>`;
            }).join('');

            const adder = links.length
              ? `<div class="ev-add ev-add-min">
                   <button class="ev-addbtn" title="A second message for the same claim \u2014 more photos, or the box shot" onclick="event.stopPropagation();this.parentElement.classList.add('open');this.parentElement.querySelector('input').focus()">+ link</button>
                   <input class="inl-input ev-in" type="text" placeholder="Paste another message link"
                     onclick="event.stopPropagation()"
                     onkeydown="if(event.key==='Enter'){event.preventDefault();addEvidenceLink('${r.id}',this)}"
                     onblur="addEvidenceLink('${r.id}',this)"></div>`
              : `<div class="ev-add ev-add-lead">
                   <input class="inl-input ev-in" type="text" placeholder="Paste the Discord message link"
                     onclick="event.stopPropagation()"
                     onkeydown="if(event.key==='Enter'){event.preventDefault();addEvidenceLink('${r.id}',this)}"
                     onblur="addEvidenceLink('${r.id}',this)"
                     title="Right-click the message in Discord \u2192 Copy Message Link \u2192 paste here"></div>`;

            // The old right-hand column, reduced to one pill that sizes itself.
            const invoice = inv
              ? `<span class="ev-inv has">
                   <button class="ev-inv-b main" title="Open the supplier invoice" onclick="event.stopPropagation();window.open('${inv}','_blank')">\u25a4 Invoice \u2197</button>
                   <button class="ev-inv-b" title="Download it straight from Drive" onclick="event.stopPropagation();window.open(driveDownloadUrl('${inv}'),'_blank')">\u2193</button>
                   <button class="ev-inv-b" title="Replace the invoice link" onclick="event.stopPropagation();this.closest('.ev-inv').classList.add('edit');this.closest('.ev-inv').querySelector('input').focus()">\u270e</button>
                   <input class="inl-input ev-inv-in" type="text" value="${esc(inv)}" placeholder="Paste Google Drive link"
                     onclick="event.stopPropagation()" onchange="upd('${r.id}','invoice_link',this.value);flashSaved(this);renderReimb()"></span>`
              : `<span class="ev-inv${invNeeded ? ' needed edit' : ''}">
                   <button class="ev-inv-b main" title="Attach the supplier invoice (optional)" onclick="event.stopPropagation();this.closest('.ev-inv').classList.add('edit');this.closest('.ev-inv').querySelector('input').focus()">\u25a4 + Invoice link</button>
                   <input class="inl-input ev-inv-in" type="text" placeholder="${invNeeded ? 'Paste the supplier invoice link \u2014 Amazon needs it to look at this claim' : 'Paste the supplier invoice link (Google Drive)'}"
                     onclick="event.stopPropagation()" onchange="upd('${r.id}','invoice_link',this.value);flashSaved(this);renderReimb()"></span>`;

            return `<div class="ev-bar${live.length ? '' : ' need'}">
                ${verdict}
                <div class="ev-chips">${chips}${adder}</div>
                ${invoice}
              </div>
              ${evidenceColumnsReady() ? '' : `<div class="ev-warn">\u26a0 Not saving yet \u2014 the two evidence columns are missing from Supabase. Links and text will vanish on refresh until the SQL is run.</div>`}`;
          })()}
          <label class="rc-note-wrap">
            <span class="rc-note-l">What was written in Discord<em>feeds the Case Generator \u2014 nobody rewrites it for Amazon</em></span>
            <textarea class="ev-note" placeholder="Paste what you wrote in Discord, or add anything Sarah needs to know \u2014 optional"
              onchange="upd('${r.id}','rmv_evidence_note',this.value);flashSaved(this)">${(r.rmv_evidence_note||'').replace(/</g,'&lt;')}</textarea>
          </label>
          ${r.damage?`<div class="rc-f rc-f-wide"><span class="rc-f-l">Damage notes</span><span class="rc-f-v rc-f-calc" style="justify-content:flex-start;font-weight:500">${r.damage}</span></div>`:''}
        </div>
      </div>

    </div>
    <div class="rc-footer">
      <button class="btn btn-sm btn-blue" onclick="navTo('case');setTimeout(()=>prefillCase('${r.id}'),150)">Case msg</button>
      <button class="btn btn-sm" onclick="openAddCase('${r.id}')">+ Case</button>
      ${(()=>{const _a=(r.msc_attempts||[]).filter(x=>x&&x.outcome);const _l=_a.length?_a[_a.length-1]:null;
        const _agreed=_l&&(_l.outcome==='approved'||_l.outcome==='approved-reduced');
        return _agreed
          ? `<button class="btn btn-sm" style="opacity:.4" title="The MSC is already agreed \u2014 nothing to log here. Only needed again if Amazon reopens the cost." onclick="event.stopPropagation();openAddMsc('${r.id}')">+ MSC</button>`
          : `<button class="btn btn-sm" style="background:var(--amber-bg);border-color:var(--amber);color:var(--amber)" onclick="event.stopPropagation();openAddMsc('${r.id}')">+ MSC</button>`;})()}
      <button class="btn btn-sm" onclick="openDetail('${r.id}')">Details</button>
      <button class="btn btn-sm" style="background:#a78bfa22;border-color:#a78bfa55;color:var(--c-purple);font-weight:600" onclick="moveReimbToActive('${r.id}')">← Active</button>
      <button class="btn btn-sm" style="background:#3dd68c22;border-color:#3dd68c55;color:var(--c-green);font-weight:600" onclick="markReimbursed('${r.id}')">✓ Reimbursed</button>
      <button class="btn btn-sm rc-loss" title="We are not getting this money. Records why and closes the claim into History." onclick="event.stopPropagation();takeTheLoss('${r.id}')">Take the loss</button>
      <input class="inl-input" style="flex:1;font-size:11px;min-width:0" value="${esc(r.mscnotes||'')}" placeholder="Notes / urgent action..." onchange="upd('${r.id}','mscnotes',this.value)">
    </div>
  </div>`;
}

const REASON_LABELS = {damaged:'Damaged',missing:'Missing',wrong:'Wrong item',nolpn:'No LPN',notracking:'No tracking',notarrived:'Never arrived',unknown:'To assess',
  // Amazon's own removal reasons, spelled out. "Expired" alone sat next to the
  // deadline counter and read as though the CLAIM had expired.
  'Expired':'Expired stock', 'expired':'Expired stock'};

function setReimbFilter(f) { REIMB_FILTER=f; renderReimb(); }

function openCaseLink(caseId){ if(caseId) window.open('https://sellercentral.amazon.co.uk/cu/case-dashboard/view-case?caseID='+caseId,'_blank'); }
function toggleStatusPop(id) {
  const pop = document.getElementById('pop-'+id);
  if (!pop) return;
  const isOpen = pop.classList.contains('open');
  document.querySelectorAll('.rc-pop.open').forEach(p=>p.classList.remove('open'));
  if (!isOpen) {
    pop.classList.add('open');
    const close = (e)=>{ if(!pop.contains(e.target)){ pop.classList.remove('open'); document.removeEventListener('click',close); } };
    setTimeout(()=>document.addEventListener('click',close),0);
  }
}

function markReimbursed(id) {
  const r = DB.find(x=>x.id===id);
  if(!r) return;
  document.getElementById('markreimb-rid').value = id;
  document.getElementById('markreimb-name').textContent = r.name;
  document.getElementById('markreimb-asin').textContent = r.asin||'--';
  document.getElementById('markreimb-fnsku').textContent = r.fnsku||'--';
  document.getElementById('markreimb-sku').textContent = r.sku||'--';
  // Fall back to the SKU rather than making her look up a cost the app can read.
  document.getElementById('markreimb-cog').value = cogVal(r) || '';
  // Amazon already named the figure when the MSC was agreed — type it in for
  // her. Editable, because what actually lands sometimes differs.
  const _att = (r.msc_attempts||[]).filter(a => a && a.outcome);
  const _ok  = [..._att].reverse().find(a => a.outcome === 'approved' || a.outcome === 'approved-reduced');
  const _agreed = _ok ? (Number(_ok.approved_amt) || Number(_ok.cog) || 0) : 0;
  document.getElementById('markreimb-ramt').value = r.ramt || (_agreed > 0 ? _agreed.toFixed(2) : '');
  document.getElementById('markreimb-reimbid').value = r.reimbid || '';
  const _agEl = document.getElementById('markreimb-agreed');
  if (_agEl) _agEl.textContent = _agreed > 0
    ? `Amazon agreed ${fmtMoney(_agreed)} at the MSC — change the figure only if what landed differs.`
    : '';
  document.getElementById('markreimb-overlay').classList.remove('h');
}

function confirmReimbursed() {
  const cog = document.getElementById('markreimb-cog').value.trim();
  const ramt = document.getElementById('markreimb-ramt').value.trim();
  
  if(!cog || !ramt) {
    alert('Please fill in both COG and Reimbursed amount');
    return;
  }
  
  const id = document.getElementById('markreimb-rid').value;
  const r = DB.find(x=>x.id===id);
  if(!r) return;
  
  r.cog = parseFloat(cog)||0;
  r.ramt = parseFloat(ramt)||0;
  const _rid2 = (document.getElementById('markreimb-reimbid')||{value:''}).value.trim();
  if (_rid2) r.reimbid = _rid2;
  r.status = 'reimbursed';
  // Auto-stamp dreim as today if not already set — editable later in detail modal
  if (!r.dreim) r.dreim = new Date().toISOString().split('T')[0];

  const timestamp = new Date().toISOString();
  r.status_changed_at = timestamp;
  if (!r.status_log) r.status_log = [];
  r.status_log.push(`${timestamp} | → reimbursed (COG: ${fmtMoney(r.cog)}, Reimb: ${fmtMoney(r.ramt)}, Date: ${r.dreim})`);
  
  if (SUPABASE_READY && window.sbClient) {
    updateInSupabase(id, {
      cog: r.cog,
      ramt: r.ramt,
      dreim: r.dreim,
      status: 'reimbursed',
      status_log: r.status_log,
      status_changed_at: timestamp
    });
  }
  
  closeModal('markreimb-overlay');
  renderReimb();
  renderHist();
  renderActive();
  renderPage(CURRENT_PAGE);   // the Overview was the one page this never redrew
  updateBadges();
}

function moveRimbBack() {
  const id = document.getElementById('markreimb-rid').value;
  const r = DB.find(x=>x.id===id);
  if(!r) return;
  if (!r.status_log) r.status_log = [];
  r.status_log.push(`${new Date().toISOString()} | ${r.status} \u2192 arrived (put back to Active)`);
  r.status_changed_at = new Date().toISOString();
  r.status = 'arrived';
  
  if (SUPABASE_READY && window.sbClient) {
    updateInSupabase(id, { status: 'arrived', status_changed_at: r.status_changed_at, status_log: r.status_log });
  }
  
  closeModal('markreimb-overlay');
  renderActive();
  renderReimb();
  updateBadges();
}

function moveReimbToActive(id) {
  const r = DB.find(x=>x.id===id);
  if(!r) return;
  if (!r.status_log) r.status_log = [];
  r.status_log.push(`${new Date().toISOString()} | ${r.status} \u2192 transit (moved back to in transit)`);
  r.status_changed_at = new Date().toISOString();
  r.status = 'transit';
  r.checking_date = '';
  r.darr = '';

  if (SUPABASE_READY && window.sbClient) {
    updateInSupabase(id, { status: 'transit', checking_date: null, darr: null, status_changed_at: r.status_changed_at, status_log: r.status_log });
  }

  renderPage(CURRENT_PAGE);
  renderReimb();
  renderActive();
  updateBadges();
}

function moveHistToReimb(id) {
  const r = DB.find(x=>x.id===id);
  if(!r) return;
  // Same rule as everywhere else: the reimbursement flow starts at a check-in.
  // This route used to walk straight past it.
  if (!r.checking_date) {
    appDialog('This removal has no check-in date, so it cannot go back into Reimbursements.\n\nSend it to Active instead and check it in there \u2014 that is what starts the claim clock.',
      { tone:'stop', title:'Check it in first' });
    return;
  }
  if (!r.status_log) r.status_log = [];
  r.status_log.push(`${new Date().toISOString()} | ${r.status} \u2192 checkdiscord (reopened from History)`);
  r.status_changed_at = new Date().toISOString();
  r.status = 'checkdiscord';
  
  if (SUPABASE_READY && window.sbClient) {
    updateInSupabase(id, { status: 'checkdiscord', status_changed_at: r.status_changed_at, status_log: r.status_log });
  }
  
  renderHist();
  renderReimb();
  updateBadges();
}

function moveHistToActive(id) {
  const r = DB.find(x=>x.id===id);
  if(!r) return;
  if (!r.status_log) r.status_log = [];
  r.status_log.push(`${new Date().toISOString()} | ${r.status} \u2192 arrived (reopened from History to Active)`);
  r.status_changed_at = new Date().toISOString();
  r.status = 'arrived';
  
  if (SUPABASE_READY && window.sbClient) {
    updateInSupabase(id, { status: 'arrived', status_changed_at: r.status_changed_at, status_log: r.status_log });
  }
  
  renderHist();
  renderActive();
  updateBadges();
}

