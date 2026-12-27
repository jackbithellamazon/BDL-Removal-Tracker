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
      .from('removals_bot_status').select('*').in('id', ['discord', 'parcels']);
    if (error) return;                       // table missing / not set up yet — stay silent
    BOT_STATUS = (data || []).find(x => x.id === 'discord') || null;
    setParcelBot((data || []).find(x => x.id === 'parcels'));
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
  paintPayments();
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

