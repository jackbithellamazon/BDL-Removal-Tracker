// CHECK-IN DECISION — every outcome asks "how many units?" and splits so the
// remaining units stay Active until they're dealt with separately.
const CHECKIN_MAP = {
  new:          {status:'sentnew',          cond:'New',  label:'Sent back as New',    dest:'History'},
  used:         {status:'sentused',         cond:'Used', label:'Sent back as Used',   dest:'History'},
  claim:        {status:'checkdiscord',     cond:'',     label:'Claim reimbursement', dest:'Reimbursements'},
  na:           {status:'na',               cond:'',     label:'N/A — not claimable', dest:'History'},
  alreadyreimb: {status:'alreadyreimbursed',cond:'',     label:'Already reimbursed',  dest:'History'},
};

function openCheckin(id, parcel) {
  const r = DB.find(x=>x.id===id);
  if(!r) return;
  if (whoAmI() === 'sarah') {
    // Not a wall — a stop-and-think. Check-in is Jack's call because he has the
    // box in his hands; if he has asked her to do one, she carries on and her
    // name goes on it (which is what feeds his Overview strip).
    appDialog('Only check this in if Jack has told you to check this one in \u2014 he does it stood at the box, and it starts the claim clock.\n\nIf he has not asked, press Back.', {
      tone:'warn', title:'Did Jack ask you to check this in?', ok:'Jack asked me \u2014 carry on', cancel:'Back',
      onClose: yes => { const rr = yes && DB.find(x=>x.id===id); if (rr) openCheckinInner(id, parcel); else CIB_SCAN = ''; }
    });
    return;
  }
  openCheckinInner(id, parcel);
}
// ── Evidence codes ───────────────────────────────────────────────────────────
// Generated the moment "Claim reimbursement" is chosen, because that is the
// moment Jack is stood at the unit about to photograph it. The code is what
// joins his phone to Sarah's queue: he types A-123 into the Discord post, and
// the message finds its own claim instead of somebody matching it by eye
// against two near-identical Dove records.
//
// It belongs to the claim for good — it survives a split, so 15 units and the
// remaining 5 each carry their own.
// ── Evidence codes, designed for a thumb ────────────────────────────────────
// Jack, 2026-08-15: "max 100 numbers, very very max" — then "happy with a double
// letter then move onto a triple, then quadruple, use all combos possible."
//
// So: the number never passes 100, and when a block fills the next one starts.
// Blocks are a REPEATED letter — AA, SS, DD … then AAA, SSS … then AAAA — in
// keyboard order with the home row first.
//
// Repeating one key is the easiest thing a thumb can do: no travel between
// letters, no shift (capitals are ignored), and it scales without ever getting
// hard — AAA is no more effort than AA.
//
// It is also the only shape that is safe here. Two ARBITRARY letters and a
// number is exactly what product models look like, and 34 of the 286 records in
// this database would collide with it: Logitech A50, NIVEA Q10, Samsung S10,
// Hoover H13, Stanley H2.0, Garmin S12, Astro A10, L'Oréal X3. A repeated-letter
// run followed by a number under 101 matches none of them — verified against
// every name, SKU, ASIN, FNSKU and note in the database.
//
// 26 letters x 3 lengths x 100 = 7,800 codes. At 100 a month that is 65 years.
// EVERY BLOCK IS ORDERED BY HOW EASY IT IS TO REACH WITH A THUMB. That is the
// rule this list is built from, so keep it if you ever extend it.
//
// Jack, 2026-08-15: "near the thumb — we don't have to start with A as we haven't
// done it for real yet." He is right, and A was the wrong choice: on a phone the
// home row runs A S D F G H J K L and A sits at the far left edge, one of the
// two worst reaches on it. Nothing has been issued yet, so the order starts in
// the MIDDLE of each row and works outwards:
//
//   home    G F H D J S K A L        (G is dead centre)
//   top     T Y R U E I W O Q P
//   bottom  V C B X N Z M
//
//   Tier 1  GG FF HH DD JJ …          26 doubles
//   Tier 2  GGG FFF HHH …             26 triples
//   Tier 3  GGGG FFFF HHHH …          26 quadruples
//   Tier 4  GF FG GH HG …            650 mixed pairs, closest keys first
//
// Repeating one key is the easiest thing a thumb can do, which is why tiers 1-3
// are repeats; mixed pairs come last because two different letters and a number
// is the shape of a product model number.
const CODE_ROWS = ['ASDFGHJKL', 'QWERTYUIOP', 'ZXCVBNM'];
const centreOut = row => [...row]
  .map((ch, i) => ({ ch, d: Math.abs(i - (row.length - 1) / 2), i }))
  .sort((a, b) => a.d - b.d || a.i - b.i)
  .map(x => x.ch).join('');
const CODE_KEYS = CODE_ROWS.map(centreOut).join('');
const CODE_MIN_RUN = 2, CODE_MAX_RUN = 4;
const CODE_BLOCK_MAX = 100;
const CODE_POS = (() => {
  const m = {};
  CODE_ROWS.forEach((row, r) => [...row].forEach((ch, c) => { m[ch] = { r, c, off: Math.abs(c - (row.length - 1) / 2) }; }));
  return m;
})();
// Thumb travel: a row apart costs more than a column apart, and both keys being
// far from the middle of their row costs on top.
const codeEffort = (a, b) => {
  const A = CODE_POS[a], B = CODE_POS[b];
  return Math.abs(A.c - B.c) + 3 * Math.abs(A.r - B.r) + A.r + B.r + (A.off + B.off) / 2;
};
const CODE_BLOCKS = (() => {
  const out = [];
  for (let len = CODE_MIN_RUN; len <= CODE_MAX_RUN; len++)
    for (const ch of CODE_KEYS) out.push(ch.repeat(len));       // tiers 1-3
  const mixed = [];
  for (const a of CODE_KEYS) for (const b of CODE_KEYS) if (a !== b) mixed.push(a + b);
  mixed.sort((x, y) => codeEffort(x[0], x[1]) - codeEffort(y[0], y[1])
                    || CODE_KEYS.indexOf(x[0]) - CODE_KEYS.indexOf(y[0])
                    || CODE_KEYS.indexOf(x[1]) - CODE_KEYS.indexOf(y[1]));
  return out.concat(mixed);                                     // tier 4
})();

const CODE_NUM = '(?:100|[1-9][0-9]?)';
// Everything a product could be described by. If a code could be confused with
// any of this, it must never be issued.
const codeScanText = r => [r.name, r.sku, r.asin, r.fnsku, r.reason,
                           r.rmv_evidence_note, r.damage, r.mscnotes, r.unit_note]
                          .filter(Boolean).join(' ');

// ── Jack's idea, and it is the one that makes tier 4 safe ───────────────────
// "if we add a removal that could have a code, it auto takes it off the list of
// codes we can use."
//
// So the catalogue gets a veto. Every product name, SKU, ASIN and note is scanned
// for anything shaped like a code, and that block is struck off. "Wahl 3-in-1"
// removes IN. "Canon Speedlite EL-10" removes EL. It runs on every code we issue,
// so a removal logged tomorrow protects itself from the day it arrives.
function blockedCodeBlocks() {
  const bad = new Set();
  const re = new RegExp('\\b([A-Z]{2,4})-?' + CODE_NUM + '\\b', 'ig');
  DB.forEach(r => {
    const t = codeScanText(r);
    if (!t) return;
    re.lastIndex = 0;
    let m; while ((m = re.exec(t))) bad.add(m[1].toUpperCase());
  });
  return bad;
}
// A mixed pair is only READ as a code once a claim actually holds one from that
// block. Until then "EL-10" is just a flash gun. Repeated runs never need this —
// nothing in the data looks like one.
function liveMixedBlocks() {
  const s = new Set();
  DB.forEach(r => {
    const c = String(r.rmv_code || '').toUpperCase().replace(/-/g, '');
    const m = /^([A-Z]{2})\d{1,3}$/.exec(c);
    if (m && m[1][0] !== m[1][1]) s.add(m[1]);
  });
  return [...s];
}
function codePattern(flags) {
  const mixed = liveMixedBlocks();
  return new RegExp('\\b(?:([A-Z])\\1{1,3}-?' + CODE_NUM
    + (mixed.length ? '|(?:' + mixed.join('|') + ')-?' + CODE_NUM : '')
    + '|A-\\d+)\\b', flags || 'i');
}
// Stored and shown without a dash, because that is what gets typed.
function normEvidenceCode(raw) {
  const c = String(raw || '').trim().toUpperCase().replace(/-/g, '');
  const m = /^([A-Z]{2,4})(\d{1,3})$/.exec(c);
  if (m && CODE_BLOCKS.includes(m[1]) && +m[2] >= 1 && +m[2] <= CODE_BLOCK_MAX)
    return m[1] + (+m[2]);
  const one = /^A(\d+)$/.exec(c);
  return one ? 'A-' + (+one[1]) : null;                  // legacy form keeps its dash
}
// Waiting on Jack to post the photos: it has a code, nothing has ever been
// attached, and it has had a couple of days to happen.
const AWAIT_PHOTOS_DAYS = 2;
const nothingCame = r => /^\s*(?:(?:it|the (?:box|parcel|item)|box|parcel|all|both|\d+)\s+)?(?:has\s+|have\s+)?(?:never|not|didn'?t)\s+(?:arrived?|came|come|turned up|turn up)\s*\.?\s*$/i.test(r.rmv_evidence_note || r.damage || '');
function awaitingJacksPhotos(r) {
  if (!r || !r.rmv_code) return false;
  if (!REIMB_STATUSES.includes(r.status)) return false;
  if (hasEvidencePhotos(r)) return false;
  if (nothingCame(r)) return false;      // nothing arrived, so there is nothing to photograph
  const since = r.checking_date || r.status_changed_at || r.darr || r.dsub;
  if (!since) return false;
  return Math.floor((Date.now() - new Date(since)) / 86400000) >= AWAIT_PHOTOS_DAYS;
}
function nextEvidenceCode(alsoTaken) {
  const blocked = blockedCodeBlocks();
  const usable = i => { for (let k = i; k < CODE_BLOCKS.length; k++) if (!blocked.has(CODE_BLOCKS[k])) return k; return -1; };
  let bi = -1, n = 0, legacyMax = 0;
  DB.concat(alsoTaken || []).forEach(r => {
    const c = String(r.rmv_code || '').trim().toUpperCase().replace(/-/g, '');
    const run = /^([A-Z]{2,4})(\d{1,3})$/.exec(c);
    if (run) {
      const k = CODE_BLOCKS.indexOf(run[1]);
      if (k >= 0 && (k > bi || (k === bi && +run[2] > n))) { bi = k; n = +run[2]; }
      return;
    }
    const one = /^A(\d+)$/.exec(c);
    if (one) legacyMax = Math.max(legacyMax, +one[1]);
  });
  if (bi < 0) { const k = usable(0); return k < 0 ? 'A-' + (legacyMax + 1) : CODE_BLOCKS[k] + '1'; }
  if (n < CODE_BLOCK_MAX && !blocked.has(CODE_BLOCKS[bi])) return CODE_BLOCKS[bi] + (n + 1);
  const k = usable(bi + 1);
  if (k >= 0) return CODE_BLOCKS[k] + '1';
  console.warn('Every code block is used or blocked — falling back to the old counter.');
  return 'A-' + (legacyMax + 1);
}
// A message deleted in Discord keeps its record — Jack: "don't silently delete
// the historical evidence record, flag it so Sarah knows" — but it must not
// count as evidence the claim actually has.
const liveEvidenceLinks = r => evidenceLinks(r).filter(l => l && !l.gone);
// Words are not photos. The bot counts the pictures in each post: a post with a
// count of 0 is wording only. No count at all (linked by hand) gets the benefit.
const hasEvidencePhotos = r => liveEvidenceLinks(r).some(l => l.files !== 0);
function evidenceState(r) {
  if (!r || !r.rmv_code) return null;
  return hasEvidencePhotos(r) ? 'received' : 'awaiting';
}
function evidenceCodeChip(r, opts) {
  if (!r || !r.rmv_code) return '';
  const st = evidenceState(r);
  const big = opts && opts.big;
  const n = liveEvidenceLinks(r).length;
  return `<span class="evc ${st}${big?' evc-big':''}" title="Evidence code — put this in the Discord message. Click to copy."
     onclick="event.stopPropagation();copyText('${r.rmv_code}');flashSaved('${r.rmv_code} copied')">
     <b>${r.rmv_code}</b><span class="evc-st">${st==='received'?`✓ ${n} message${n!==1?'s':''}`:n?'words in, photos needed':'awaiting evidence'}</span></span>`;
}

// ── Paste from Discord ───────────────────────────────────────────────────────
// The same routing a bot would do, driven by a paste for now. Whatever is
// pasted gets scanned for an A-123 and a message permalink; if the code finds a
// claim the link and the wording attach themselves, and if it doesn't the
// message lands in the unmatched list rather than disappearing.
//
// When the bot exists it writes into exactly these fields, so nothing here is
// throwaway — it just stops being a paste.
let UNMATCHED_EVIDENCE = [];
let UNMATCHED_ERROR = null;      // set when the queue could not be read at all
let UNMATCHED_TOTAL = 0;         // rows in the table, before the date filter
// The Discord evidence process began on this date. The bot's first run looked
// back 25 messages and caught 9 posts from the week before, which are nothing to
// do with the new workflow. They stay in the table — they are simply not shown.
const EVIDENCE_START = '2026-08-15';
// Pulled from removals_unmatched_evidence — the table the Discord bot parks
// anything it cannot place into. Without this the bot would be filing messages
// into a list nobody ever sees.
//
// Text-only chat never lands here: the bot ignores a message with no code and no
// photos. So this only ever holds evidence that lost its way, never conversation.
async function pollUnmatched() {
  if (!window.sbClient) return;
  try {
    const { data, error, count } = await window.sbClient
      .from('removals_unmatched_evidence')
      .select('*', { count: 'exact' }).order('posted_at', { ascending: false }).limit(200);
    // An empty queue and a queue that could not be read looked identical: no
    // strip, no badge, no error. The whole point of this feature is that nothing
    // goes quiet, so a failure has to say so.
    if (error) { UNMATCHED_ERROR = error.message || 'could not be read'; updateDiscordSidebar(); return; }
    UNMATCHED_ERROR = null;
    UNMATCHED_TOTAL = typeof count === 'number' ? count : (data||[]).length;
    UNMATCHED_EVIDENCE = (data || [])
      .filter(r => String(r.posted_at || r.created_at || '').slice(0,10) >= EVIDENCE_START)
      .map(r => ({
      id:    r.id,
      url:   r.message_url,
      note:  r.message_text || '',
      code:  r.code_seen || null,
      at:    r.posted_at || r.created_at,
      by:    r.author || null,
      files: r.attachments || 0,
      fromBot: true,
    }));
    updateDiscordSidebar();
  } catch (e) { /* never let this break the page */ }
}
// Linking or dismissing one has to remove it from the table too, or the bot's
// copy reappears on the next poll and Sarah does the same job twice.
async function clearUnmatchedRow(item) {
  if (!item || !item.id || !window.sbClient) return;
  try { await window.sbClient.from('removals_unmatched_evidence').delete().eq('id', item.id); }
  catch (e) { /* leave it; the next poll will simply show it again */ }
}

// ── Working out which claim a codeless message belongs to ───────────────────
// A message lands here because the code was missed or mistyped. The information
// needed to place it is nearly always still IN the message — Jack writes the
// product name, and often pastes the ASIN or the removal ID straight from
// Seller Central. Reading that and offering one button is the difference
// between "she scrolls a 60-item dropdown" and "she clicks yes".
//
// It suggests, it never links on its own: a wrong auto-link puts the wrong
// photos on an Amazon claim, which is worse than no link at all.
const UM_STOP = new Set(['this','that','with','from','they','have','been','item','items','unit','units',
  'only','arrived','missing','damaged','damage','removal','removals','return','returned','order','amazon',
  'please','there','their','were','was','and','the','for','not','but','all','one','two','back','sent',
  'photo','photos','picture','pictures','slip','tracking','inside','empty','wrong','received','check',
  'number','looks','like','still','also','just','some','none','nothing','into','when','what','they',
  'send','case','claim','test','checking']);
function umWords(s) {
  return (String(s||'').toLowerCase().match(/[a-z][a-z0-9]{3,}/g) || []).filter(w => !UM_STOP.has(w));
}
// The candidates are the live reimbursement queue, NOT the claims holding an
// evidence code — codes only exist from check-in onwards, so keying off them
// would have meant one candidate in the whole database and a feature that never
// fired. Claims still missing their photos come first, because that is what a
// stray message nearly always belongs to.
function umCandidates() {
  // liveEvidenceLinks, not evidenceLinks: a claim whose only message was deleted
  // in Discord is WAITING for evidence, and its own card already says so. Using
  // the raw list filed it under "already has evidence", so the app refused to
  // suggest the very claim a re-post belonged to and buried it at the bottom of
  // the picker — while contradicting itself on the card.
  const live = DB.filter(r => REIMB_STATUSES.includes(r.status));
  return { waiting: live.filter(r => !liveEvidenceLinks(r).length), all: live };
}
// Claims checked in within a day either side of the post that still have no
// photos. One is a suggestion, several is a short pick list, none is an honest
// "nobody can tell from this".
function umByTiming(item) {
  const at = item && item.at ? String(item.at).slice(0,10) : '';
  if (!at) return [];
  const { waiting } = umCandidates();
  return waiting.filter(r => {
    const ci = r.checking_date || r.darr; if (!ci) return false;
    const d = daysApart(String(ci).slice(0,10), at);
    return d !== null && Math.abs(d) <= 1;
  }).sort((a,b) => String(b.checking_date||b.darr||'').localeCompare(String(a.checking_date||a.darr||'')));
}

function guessClaimForUnmatched(item) {
  const t = String(item && item.note || '').trim();
  if (!t) {
    // Photos with no wording. Timing is all there is, so only offer it when it
    // points at exactly one claim — two would be a coin toss on real evidence.
    const near = umByTiming(item);
    return near.length === 1
      ? { r: near[0], why: 'it was checked in the same day and still has no photos', soft: true }
      : null;
  }
  const up = t.toUpperCase();
  const { waiting, all } = umCandidates();
  if (!all.length) return null;

  // A hard identifier beats any amount of word matching — but the same ASIN can
  // be removed twice, so a single match is a suggestion and two is a question.
  const hardHit = (pool) => {
    for (const key of [['asin','the ASIN'], ['fnsku','the FNSKU'], ['oid','the removal ID']]) {
      const hits = pool.filter(r => r[key[0]] && String(r[key[0]]).length >= 6
                                 && up.includes(String(r[key[0]]).toUpperCase()));
      if (hits.length === 1) return { r: hits[0], why: `${key[1]} is in the message` };
      if (hits.length > 1)   return null;              // ambiguous — let her choose
    }
    return null;
  };
  const hard = hardHit(waiting) || hardHit(all);
  if (hard) return hard;

  // Otherwise the product name, and only against claims still missing photos.
  // Longer words count double: "straighteners" identifies a claim, "black" does not.
  const words = new Set(umWords(t));
  if (!words.size || !waiting.length) return null;
  let best = null, runnerUp = 0;
  waiting.forEach(r => {
    const nameWords = new Set(umWords(r.name));
    let score = 0; const hits = [];
    words.forEach(w => { if (nameWords.has(w)) { score += w.length >= 6 ? 2 : 1; hits.push(w); } });
    if (!score) return;
    if (!best || score > best.score) { runnerUp = best ? best.score : 0; best = { r, score, hits }; }
    else if (score > runnerUp) runnerUp = score;
  });
  // Two products matching equally well means it is a guess, not a suggestion.
  if (!best || best.score < 3 || best.score === runnerUp) return null;
  return { r: best.r, why: `“${best.hits.slice(0,2).join('”, “')}” matches the product name` };
}

// Discord text is somebody's typing, not markup. "box arrived <3 units short"
// used to swallow the rest of the row and take the buttons with it.
function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
// Rows are addressed by the message URL, never by their position in the array.
// The queue refreshes on a timer now, so an index captured when the row was
// drawn can point at a different message by the time it is clicked — which
// would link the wrong photos to a claim.
function umIndexOf(url) { return UNMATCHED_EVIDENCE.findIndex(x => x && x.url === url); }
function umItemHtml(x) {
  const g = guessClaimForUnmatched(x);
  const already = sharedWith(x.url, null);
  const u = esc(x.url);
  const photos = x.files ? `${x.files} photo${x.files!==1?'s':''}` : 'No photos';
  const who = x.by ? String(x.by).replace(/_+$/,'') : 'someone';
  const when = x.at ? fmtDate(String(x.at).slice(0,10)) : '';
  const note = String(x.note||'').split('\n').map(t=>t.trim()).filter(Boolean)[0] || '';

  // Why it is sitting here, said once and quietly. It is the reason, not the news —
  // the row used to lead with what was MISSING and bury the nine photos that arrived.
  const reason = already.length ? `already on ${already.join(', ')}`
               : x.code ? `${x.code} matches no claim`
               : 'no code written in the message';

  // With no wording, timing may still point somewhere. Several candidates are
  // offered as a list rather than the app choosing for her.
  const near = (!note && !g) ? umByTiming(x).slice(0,3) : [];

  return `<div class="um-item">
      <div class="um-main">
        <div class="um-head">
          <span class="um-photos${x.files?'':' none'}">${x.files?'\u25a3':'\u25cb'} ${esc(photos)}</span>
          <span class="um-from">from ${esc(who)}${when?` \u00b7 ${esc(when)}`:''}</span>
          <span class="um-reason ${already.length?'ok':(x.code?'bad':'')}">${esc(reason)}</span>
        </div>
        ${note ? `<div class="um-note" title="${esc(x.note||'')}">\u201c${esc(note.slice(0,90))}${note.length>90?'\u2026':''}\u201d</div>`
               : `<div class="um-note none">No wording \u2014 open it to see what the photos show</div>`}
        ${near.length ? `<div class="um-near"><span class="um-near-l">Checked in around then, still waiting for photos:</span>
          ${near.map(r=>`<button class="um-sug soft" onclick="linkUnmatchedTo('${u}','${esc(r.id)}')"
            title="Checked in ${esc(fmtDate(String(r.checking_date||r.darr||'').slice(0,10)))} and still has no photos. Attach this message to it.">${r.rmv_code?esc(r.rmv_code)+' \u00b7 ':''}${esc((r.name||'').slice(0,24))}</button>`).join('')}</div>` : ''}
      </div>
      <div class="um-acts">
        ${g ? `<button class="um-sug${g.soft?' soft':''}" onclick="linkUnmatchedTo('${u}','${esc(g.r.id)}')"
          title="Suggested because ${esc(g.why)}. Attaches it to this claim.">\u21b3 ${g.r.rmv_code?esc(g.r.rmv_code)+' \u00b7 ':''}${esc((g.r.name||'').slice(0,22))}</button>` : ''}
        <button class="ev-go" onclick="openDiscordWithLink('${u}')" title="Open it in Discord to see the photos">Open \u2197</button>
        <button class="btn btn-sm btn-green" onclick="assignUnmatched('${u}')" title="Pick the claim this belongs to">Choose claim</button>
        <button class="btn btn-sm" onclick="dismissUnmatched('${u}')" title="Not evidence for a claim, or already dealt with. Clears it from this list \u2014 the Discord message itself is never touched.">Not needed</button>
      </div>
    </div>`;
}
// The one-click version of assignUnmatched, for when the app already knows.
function linkUnmatchedTo(url, id) {
  const idx = umIndexOf(url); if (idx < 0) return;
  const item = UNMATCHED_EVIDENCE[idx]; if (!item) return;
  const r = DB.find(x => x.id === id); if (!r) return;
  attachEvidenceToClaim(id, item.url, item.note, 'manual',
    { by: item.by, files: item.files, at: item.at });
  clearUnmatchedRow(item);
  UNMATCHED_EVIDENCE.splice(idx, 1);
  updateDiscordSidebar();
  renderReimb();
  flashSaved(`Attached to ${r.rmv_code}`);
}

// A message parked by hand has to reach removals_unmatched_evidence, not just
// the array in this tab: pollUnmatched() replaces that array wholesale every 30
// seconds from the server, so an in-memory park was erased within half a minute
// and the paste was gone with no trace.
async function parkPastedMessage(p) {
  const at = new Date().toISOString();
  const entry = { url: p.url, note: p.note || '', code: p.code || null, at };
  if (SUPABASE_READY && window.sbClient) {
    try {
      const { data, error } = await window.sbClient
        .from('removals_unmatched_evidence')
        .upsert({ message_url: p.url, message_text: p.note || '', code_seen: p.code || null,
                  author: null, attachments: 0, posted_at: at },
                { onConflict: 'message_url' })
        .select('id').single();
      if (error) throw error;
      if (data && data.id) entry.id = data.id;
    } catch (e) {
      appDialog('That message could not be saved to the queue, so it would disappear on the next refresh.\n\nCopy the link somewhere safe and try again in a moment.',
        { tone:'stop', title:'Not saved — copy the link first' });
      return false;
    }
  }
  UNMATCHED_EVIDENCE.push(entry);
  return true;
}

function parseDiscordPaste(text) {
  const t = String(text || '');
  // A1 and A-1 both accepted — same rule as the bot, because Jack types this
  // on his phone and the dash does not survive that.
  // Every code in the paste, not just the first — Jack says which claims a
  // message belongs to by writing them all at the top of it, so one message
  // covering a shared box is "GG7 GG8" and belongs to both.
  const codes = [...new Set([...t.matchAll(codePattern('ig'))]
    .map(m => normEvidenceCode(m[0])).filter(Boolean))];
  const code = codes[0] || null;
  const url  = (t.match(/https?:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/channels\/[^\s]+/i) || [null])[0];
  // The wording is everything that is not the code and not the link.
  const note = t.replace(codePattern('ig'), '').replace(/https?:\/\/\S+/g, '').trim()
                .split('\n').map(l => l.trim()).filter(Boolean).join('\n');
  return { code: code ? code.toUpperCase() : null, codes, url, note };
}
function applyDiscordPaste() {
  const box = document.getElementById('dp-input');
  const raw = box ? box.value : '';
  if (!raw.trim()) { appDialog('Paste the Discord message first — the wording and the message link.'); return; }
  const p = parseDiscordPaste(raw);
  if (!p.url) { appDialog('No Discord message link in that paste.\n\nRight-click the message in Discord → Copy Message Link, and include it.'); return; }

  // Attach to every claim named in the message, so a shared box message lands on
  // all of them from one paste.
  const targets = (p.codes || []).map(c => DB.find(r => String(r.rmv_code || '').toUpperCase() === c.toUpperCase())).filter(Boolean);
  // Codes in the paste that match no claim used to be dropped in silence when at
  // least one other code did match — so the second claim of a shared box got
  // nothing and the app reported success. The bot has always parked them.
  const missing = (p.codes || []).filter(c =>
    !DB.some(r => String(r.rmv_code||'').toUpperCase() === c.toUpperCase()));
  if (targets.length && (targets.length > 1 || missing.length)) {
    targets.forEach(t2 => attachEvidenceToClaim(t2.id, p.url, p.note, 'manual'));
    box.value = '';
    // Codes alone are not enough to check by eye. "Attached to GG14 and GG15"
    // reads as two things; it was in fact the same product twice, and a Lemon box
    // stayed claimed as Gluten Free for eleven days because nothing on screen ever
    // said so. So the products get named.
    //
    // It NAMES and does not judge. A "these two are the same product" warning was
    // measured against the live data before being rejected: it would have fired on
    // 8 of the 15 coded claims, because claiming several units of one product out
    // of a multi-product removal is the normal way this job runs. A warning that is
    // wrong half the time only teaches you to click through it.
    const claimLine = t2 => `  ${t2.rmv_code} — ${(t2.name||'').slice(0,44)}${(t2.name||'').length>44?'…':''} ×${qtyOf(t2)||1}`;
    if (missing.length) {
      parkPastedMessage({ url:p.url, note:p.note, code:missing[0] });
      updateDiscordSidebar(); renderReimb();
      appDialog(`Attached to ${targets.length} claim${targets.length>1?'s':''}:\n\n`
        + targets.map(claimLine).join('\n') + `\n\n`
        + `${missing.join(', ')} ${missing.length>1?'match':'matches'} no claim, so the message is also waiting in the queue.`,
        { title:'Partly placed' });
    } else if (targets.length > 1) {
      appDialog(`Attached to ${targets.length} claims:\n\n` + targets.map(claimLine).join('\n'),
        { title:'Check these are the right items' });
    } else flashSaved(`Attached to ${targets.map(t2 => t2.rmv_code).join(' and ')}`);
    return;
  }
  const target = targets[0] || null;
  if (!target) {
    parkPastedMessage(p);
    box.value = '';
    renderReimb();
    appDialog(p.code
      ? `No claim is using ${p.code}, so the message is waiting in "Unmatched evidence" for you to place it.`
      : 'No A-123 code in that message, so it is waiting in "Unmatched evidence" for you to place it.');
    return;
  }
  attachEvidenceToClaim(target.id, p.url, p.note, 'manual');
  box.value = '';
  // The product name rides along in the toast. It costs no click and no wait, and
  // it is the only moment anybody is told WHAT the evidence just landed on.
  flashSaved(`Attached to ${target.rmv_code} — ${(target.name||'').slice(0,40)}`);
}
function attachEvidenceToClaim(id, url, note, how, extra) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const list = evidenceLinks(r).slice();
  const dupe = list.some(x => x.url === url);
  if (dupe) { appDialog('That message is already attached to this claim.'); return; }
  // Never overwrite: a second message is additional evidence, and it is flagged.
  const wasAlready = list.length > 0;
  // Carry the photo count, the author and the original post time across. Without
  // them a message placed by hand from the queue showed as "Message" while the
  // identical message matched by the bot showed "10 photos" — same evidence,
  // two different stories depending on the route it took.
  const e = extra || {};
  list.push({ url, at: e.at || new Date().toISOString(), how: how || 'manual',
              by: e.by || null, files: (typeof e.files === 'number' ? e.files : undefined) });
  saveEvidenceLinks(id, list);
  if (note) {
    const prev = (r.rmv_evidence_note || '').trim();
    r.rmv_evidence_note = prev ? prev + '\n\n' + note : note;
    if (SUPABASE_READY && window.sbClient) updateInSupabase(id, { rmv_evidence_note: r.rmv_evidence_note });
  }
  logActivity(r, `evidence ${how === 'auto' ? 'matched automatically' : 'linked by hand'}${wasAlready ? ' (additional message)' : ''}`);
  if (SUPABASE_READY && window.sbClient) updateInSupabase(id, { status_log: r.status_log });
  // The photos landing is what a Check Discord claim is waiting FOR — so the
  // moment they land, the claim moves to wherever its MSC answer already is.
  if (repairMscFirstClaims()) renderPage(CURRENT_PAGE);
  if (wasAlready) appDialog(`Another Discord message has been added to ${r.rmv_code}.\n\nThe original evidence is untouched — both are on the claim.`);
  renderReimb();
}
// Not everything posted needs linking — some of it is already claimed, or is
// simply not evidence. Dismissing clears it from HER QUEUE only: the Discord
// message stays exactly where it is and is never touched.
function dismissUnmatched(url) {
  const idx = umIndexOf(url); if (idx < 0) return;
  const item = UNMATCHED_EVIDENCE[idx]; if (!item) return;
  appConfirm(
    'This clears it from the unmatched list so it stops asking for attention.\n\nThe Discord message is not touched — it stays in the channel exactly as it is.',
    () => { clearUnmatchedRow(item); UNMATCHED_EVIDENCE.splice(idx,1); updateDiscordSidebar(); renderReimb(); flashSaved('Dismissed'); },
    { title:'Already dealt with?', ok:'Dismiss it', tone:'ask' }
  );
}

function assignUnmatched(url) {
  const idx = umIndexOf(url); if (idx < 0) return;
  const item = UNMATCHED_EVIDENCE[idx]; if (!item) return;
  // The list used to be "claims holding an evidence code", which today is one
  // record — so the only way to place a message was a dropdown with a single
  // wrong answer in it. It is the live reimbursement queue instead, photos-
  // missing first, with the app's own guess pushed to the top of them.
  const g = guessClaimForUnmatched(item);
  const { waiting, all } = umCandidates();
  if (!all.length) { appDialog('No claims are open in the reimbursement queue.'); return; }
  const byNewest = (a,b) => String(b.dsub||'').localeCompare(String(a.dsub||''));
  const wait = waiting.slice().sort(byNewest);
  const done = all.filter(r => liveEvidenceLinks(r).length).sort(byNewest);
  if (g) { const k = wait.findIndex(r => r.id === g.r.id); if (k > 0) wait.unshift(wait.splice(k,1)[0]); }
  const opt = r => `<option value="${esc(r.id)}">${r.rmv_code ? esc(r.rmv_code) + ' · ' : ''}${esc((r.name||'').slice(0,52))}${r.asin ? ' · ' + esc(r.asin) : ''}</option>`;
  const opts = (wait.length ? `<optgroup label="Waiting for evidence">${wait.slice(0,80).map(opt).join('')}</optgroup>` : '')
             + (done.length ? `<optgroup label="Already has evidence">${done.slice(0,40).map(opt).join('')}</optgroup>` : '');
  appDialog(g ? `Top of the list is ${g.r.rmv_code} — ${g.why}.\n\nChange it if that is not the one.`
              : 'Choose the claim this message belongs to.', {
    tone: 'ask', title: 'Link this evidence', ok: 'Link it', cancel: 'Cancel',
    onClose: yes => {
      if (!yes) return;
      const sel = document.getElementById('unmatched-pick');
      if (!sel) return;
      // One Amazon box can hold three removals, and the photos of the box, the
      // label and the slip are evidence for every claim that came out of it.
      // Linking used to remove the message from the list, which stranded the
      // second claim — so a shared message can now be kept and linked again.
      const keep = !!(document.getElementById('unmatched-keep') || {}).checked;
      const target = DB.find(x => x.id === sel.value);
      attachEvidenceToClaim(sel.value, item.url, item.note, 'manual',
        { by: item.by, files: item.files, at: item.at });
      if (!keep) {
        clearUnmatchedRow(item);         // so the bot's copy does not come back
        // Re-find NOW — the queue may have reshuffled since the dialog opened,
        // and splicing the stale index removed somebody else's message.
        const nowIdx = umIndexOf(item.url);
        if (nowIdx >= 0) UNMATCHED_EVIDENCE.splice(nowIdx, 1);
      } else {
        flashSaved(`Linked to ${target ? target.rmv_code || 'the claim' : 'the claim'} — still here for the next one`);
      }
      updateDiscordSidebar();
      renderReimb();
    }
  });
  const msg = document.querySelector('.dlg-msg');
  if (msg) msg.insertAdjacentHTML('afterend',
    `<select id="unmatched-pick" class="dlg-pick">${opts}</select>
     <label class="dlg-keep" title="Photos of the outer box, the label and the removal slip belong to every claim that came out of that box. Tick this and the message stays in the list so you can link it to the next one.">
       <input type="checkbox" id="unmatched-keep"> Shared box evidence — keep it here so I can link it to another claim too</label>
     <div class="dlg-quote">${(item.note||'(no wording)').slice(0,180).replace(/</g,'&lt;')}</div>`);
}
// MOVE USED TO DESTROY EVIDENCE. The unlink was written to Supabase; the
// replacement queue entry was pushed into a browser array and never saved. One
// refresh and the message was in no state at all — not on the claim, not in the
// queue, and the bot never brings it back because its bookmark is long past.
// The comment on the old line claimed the opposite of what the code did.
//
// It now writes the queue row FIRST and only unlinks if that write succeeded.
// ── Wrong claim picked the message up ───────────────────────────────────────
// Jack, 6 Sep: "can we add an unlinking thing for if the wrong code picks up the
// message on removals."
//
// "Move" already existed but only sends it back to the Unmatched queue, so
// correcting a mis-linked message meant unlinking here, going to find it in the
// queue, then assigning it — three screens for one mistake, with the message
// homeless in between. This does it in one step, straight onto the right claim.
//
// The note is deliberately NOT carried across: rmv_evidence_note is the claim's
// whole accumulated wording from every message on it, so copying it would move
// the OTHER messages' text onto the destination and leave the source describing
// photos it no longer holds — both claims then go to Amazon describing the wrong
// product. Same reasoning as moveEvidence.
function reassignEvidence(id, idx) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const link = evidenceLinks(r)[idx]; if (!link) return;
  const { waiting, all } = umCandidates();
  // Never offer the claim it is already on.
  const pool = all.filter(x => x.id !== id);
  if (!pool.length) { appDialog('There is no other open claim to move it to.'); return; }
  const byNewest = (a,b) => String(b.dsub||'').localeCompare(String(a.dsub||''));
  const wait = waiting.filter(x => x.id !== id).sort(byNewest);
  const done = pool.filter(x => liveEvidenceLinks(x).length).sort(byNewest);
  const opt = x => `<option value="${esc(x.id)}">${x.rmv_code ? esc(x.rmv_code) + ' · ' : ''}${esc((x.name||'').slice(0,52))}${x.asin ? ' · ' + esc(x.asin) : ''}</option>`;
  const opts = (wait.length ? `<optgroup label="Waiting for evidence">${wait.slice(0,80).map(opt).join('')}</optgroup>` : '')
             + (done.length ? `<optgroup label="Already has evidence">${done.slice(0,40).map(opt).join('')}</optgroup>` : '');

  appDialog(`This message is on ${r.rmv_code || 'this claim'} — ${(r.name||'').slice(0,44)}.\n\n`
    + 'Pick the claim it should be on. It moves straight there, and both claims record the move.', {
    tone:'ask', title:'Wrong claim — move it', ok:'Move it', cancel:'Cancel',
    onClose: yes => {
      if (!yes) return;
      const sel = document.getElementById('reassign-pick');
      const destId = sel ? sel.value : '';
      const dest = DB.find(x => x.id === destId); if (!dest) return;

      const unlinkFromSource = () => {
        const now = new Date().toISOString();
        if (!r.status_log) r.status_log = [];
        r.status_log.push(`${now} | edit · evidence moved to ${dest.rmv_code || (dest.name||'').slice(0,28)} — wrong claim | by ${whoLabel()}`);
        removeEvidenceLink(id, idx, true);
        if (SUPABASE_READY && window.sbClient) updateInSupabase(id, { status_log: r.status_log });
        updateDiscordSidebar(); renderReimb(); updateBadges();
        flashSaved(`Moved to ${dest.rmv_code || 'the other claim'}`);
      };

      // The destination already holding this message is a real case — a shared
      // box post the bot put on both claims. attachEvidenceToClaim refuses it and
      // says so on screen, and unlinking the source anyway made the app do the
      // opposite of what that dialog had just said. It is a different question,
      // so it gets asked instead of assumed.
      if (evidenceLinks(dest).some(x => x && x.url === link.url)) {
        appDialog(`${dest.rmv_code || 'That claim'} already has this message.\n\n`
          + `Take it off ${r.rmv_code || 'this claim'} so it is only on ${dest.rmv_code || 'the other one'}?`,
          { tone:'ask', title:'It is on both already',
            ok:`Remove it from ${r.rmv_code || 'this claim'}`, cancel:'Leave it on both',
            onClose: yes2 => { if (yes2) unlinkFromSource(); } });
        return;
      }

      // Attach FIRST, and only unlink once the destination really holds it —
      // a refusal here would otherwise delete the only copy.
      attachEvidenceToClaim(destId, link.url, '', 'manual',
        { by: link.by, files: link.files, at: link.at });
      if (!evidenceLinks(dest).some(x => x && x.url === link.url)) return;
      unlinkFromSource();
    }
  });
  const msg = document.querySelector('.dlg-msg');
  if (msg) msg.insertAdjacentHTML('afterend',
    `<select id="reassign-pick" class="dlg-pick">${opts}</select>`);
}

async function moveEvidence(id, idx) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const link = evidenceLinks(r)[idx]; if (!link) return;

  // The note is NOT carried across. rmv_evidence_note is the claim's whole
  // accumulated wording from every message on it, so copying it moved the other
  // messages' text onto the destination claim — and it stays on the original,
  // which now describes photos it no longer holds. Both claims would go to
  // Amazon describing the wrong product. Sarah re-reads the message via Open.
  const row = {
    message_url:  link.url,
    message_text: '',
    code_seen:    null,
    author:       link.by || null,
    attachments:  link.files || 0,
    posted_at:    new Date().toISOString(),   // queue-entry time — the original post date stays on the link; using it here made pre-cutover moves vanish
  };
  if (SUPABASE_READY && window.sbClient) {
    try {
      const { error } = await window.sbClient
        .from('removals_unmatched_evidence')
        .upsert(row, { onConflict: 'message_url' });
      if (error) throw error;
    } catch (e) {
      appDialog('Could not put that message back in the queue, so nothing has been unlinked.\n\n'
        + 'The evidence is still on this claim. Try again in a moment.',
        { tone:'stop', title:'Move failed — nothing changed' });
      return;
    }
  }
  UNMATCHED_EVIDENCE.push({
    url: link.url, note: '', code: null, at: row.posted_at,
    by: link.by || null, files: link.files || 0,
    gone: !!link.gone, goneAt: link.goneAt || null,   // a deleted message stays flagged as one
  });
  removeEvidenceLink(id, idx, true);
  logActivity(r, 'evidence unlinked and returned to unmatched');
  if (SUPABASE_READY && window.sbClient) updateInSupabase(id, { status_log: r.status_log });
  updateDiscordSidebar();
  renderReimb();
  flashSaved('Back in the queue — the wording stayed on this claim, edit it if it is wrong');
}

// ── Checking in, saved before it is announced ────────────────────────────────
// It used to change the screen, show the evidence code, and save afterwards. If
// the save failed Jack had already posted a code that no claim held. Now the
// cloud says yes first, and the code appears second.
let CHECKIN_BUSY = false;
let PENDING_CHECKIN = null;     // a check-in whose answer never came back
const checkinUnsure = 'If the box leaves Active by itself in the next minute, it did save: this screen will tell you its code.';

// Runs after every refresh. If a check-in we could not confirm turns out to have
// landed, finish it and give Jack the code.
async function finishPendingCheckin(serverIds) {
  const p = PENDING_CHECKIN; if (!p) return;
  const rec = DB.find(x => x.id === p.id);
  if (!rec || !serverIds.has(p.id) || (p.code && rec.rmv_code !== p.code) || rec.status !== p.status) return;
  PENDING_CHECKIN = null;
  if (p.split && !(await reduceParent(p.rid, p.total, p.qty)).ok) return;
  renderActive(); updateBadges();
  if (typeof CIB !== 'undefined' && CIB) closeCheckinBox();
  if (rec.rmv_code && p.type === 'claim') showEvidenceCode(rec);
  else flashSaved('That check-in did save after all');
}
// Take the split-off units away from the original line, but only if the line still
// says what it said when Jack pressed the button.
async function reduceParent(rid, total, qty) {
  const local = () => DB.find(x => x.id === rid);
  try {
    const { data, error } = await window.sbClient.from('removals')
      .update({ qord: total - qty }).eq('id', rid).eq('qord', total).select('id,qord');
    if (!error && data && data.length) {
      const r = local(); if (r) { r.qord = total - qty; r._savedAt = Date.now(); }
      return { ok: true };
    }
    if (!error) {
      const row = await rowOnServer(rid, 'id,qord');
      if (row && +row.qord === total - qty) return { ok: true };          // it had already landed
      return { ok: false, changed: true, now: row ? row.qord : null };
    }
  } catch (e) { /* no connection: queue it below */ }
  // The new claim is safe. Only the smaller number on the old line is waiting, and
  // that one is kept and re-sent by itself.
  const r = local(); if (r) r.qord = total - qty;
  await updateInSupabase(rid, { qord: total - qty }, { quiet: true });
  return { ok: true, waiting: true };
}

// One outcome for some of the units on one line. Everything that checks stock in
// goes through here. Answers { ok, rec, undo } or { ok:false, title, why, changed }.
async function checkinPart(rid, type, qty, opts) {
  opts = opts || {};
  const r = DB.find(x => x.id === rid);
  const m = CHECKIN_MAP[type];
  const no = (why, more) => Object.assign({ ok:false, title:'Not saved, do not post yet', why }, more || {});
  if (!r || !m) return no('That line is no longer on this screen.', { changed:true });
  const total = qtyOf(r);
  const orig = Math.max(opts.orig || total, total);   // what the line held before this check-in began
  if (!Number.isInteger(qty) || qty < 1 || qty > total) return no(`It has to be a whole number between 1 and ${total}.`);
  const live = SUPABASE_READY && window.sbClient;
  if (live) {
    if (r._neverSaved && !(await saveToSupabase(r, { quiet:true }))) {
      return no('This removal has not reached the cloud yet, so it cannot be checked in.');
    }
    // Somebody else may have checked part of it in since this screen last refreshed.
    const now = await rowOnServer(rid, 'id,qord,status');
    if (now === null) return no('The cloud could not be reached.');
    if (now === false || +(now.qord || 1) !== total || (now.status||'') !== (r.status||'')) {
      if (r._pendingUpdate) return no('An earlier change to this line has not saved yet.');
      return no('This line has been changed on another screen since you opened it.', { changed:true });
    }
  }

  const timestamp = new Date().toISOString();
  const today = timestamp.split('T')[0];
  const note = qty < orig ? `${qty} of ${orig} units` : '';
  // Stamp who checked it in. Read back by jackCheckinAlerts() so a check-in Jack
  // did not do surfaces on his Overview instead of passing unnoticed.
  const who = whoLabel();
  const logMsg = `${timestamp} | → ${m.status} (${m.label}${note?' — '+note:''}${opts.what?': '+opts.what:''}) | checked in by ${who}`;

  // Where a claim should land, given what Amazon has ALREADY said about its MSC.
  // Anything else makes Jack redo work the process told him to do up front.
  const statusFromMsc = (rec) => {
    if (type !== 'claim') return m.status;          // send-backs are unaffected
    // No photos on it yet? Then Check Discord, whatever the MSC says — somebody
    // has to confirm the evidence arrived before the claim moves on.
    if (!hasEvidencePhotos(rec)) return m.status;
    const att = (rec.msc_attempts || []).filter(a => a && a.outcome);
    const last = att.length ? att[att.length - 1] : null;
    if (!last) return m.status;                              // no MSC yet — Check Discord
    return last.outcome === 'approved'         ? 'mscapproved'
         : last.outcome === 'approved-reduced' ? 'mscreduced'
         : last.outcome === 'denied'           ? 'mscdenied'
         : last.outcome === 'error'            ? 'mscdenied'
         : last.outcome === 'needsdoc'         ? 'mscneedsdoc'
         : (last.outcome === 'review' || last.outcome === 'pending') ? 'mscreview'
         : m.status;
  };

  const applyTo = (rec) => {
    // Only claims get a code — a send-back has no evidence to gather.
    if (type === 'claim' && !rec.rmv_code) rec.rmv_code = nextEvidenceCode();
    rec.status = statusFromMsc(rec);
    rec.status_changed_at = timestamp;
    rec.checking_date = today;
    rec.darr = rec.darr || today;
    if(m.cond) rec.cond = m.cond;
    if (opts.lpn && !rec.lpn) rec.lpn = opts.lpn;
    if(!rec.status_log) rec.status_log = [];
    rec.status_log.push(rec.status === m.status ? logMsg
      : logMsg.replace(`\u2192 ${m.status}`, `\u2192 ${rec.status}`) + ' \u00b7 MSC already answered, so it skipped ahead');
  };

  let savedRec = r, undo = null;
  if(qty < total) {
    // Split — actioned units become their own record; original keeps the rest (stays Active)
    const child = {
      ...r,
      id: crypto.randomUUID(),
      // The spread copies the PARENT'S evidence code, and applyTo only mints one
      // when the field is empty. A new record is a new claim and gets its own code.
      rmv_code: null,
      qord: qty,
      unit_note: note,            // local-only display tag (also recoverable from status_log)
      orig_qty: orig,
      // A claim keeps the MSC history of the line it came from, or Sarah would be
      // told to ask Amazon again for a cost they have already agreed.
      msc_attempts: type === 'claim' ? JSON.parse(JSON.stringify(r.msc_attempts || [])) : [],
      cases: [],
      // The spread copies the PARENT'S settled money. Carried onto the child it
      // was counted a second time in every total. A split unit starts from nothing.
      ramt: 0, reimbid: '', dreim: '', md_message: null,
      status_log: (r.status_log||[]).slice(),
    };
    LOCAL_ONLY_FIELDS.forEach(k => { delete child[k]; });
    applyTo(child);
    if (type === 'claim' && (r.msc_attempts || []).some(a => /^approved/.test(a && a.outcome || '')))
      child.status_log.push(`${timestamp} | MSC was agreed when this line held ${total} units, this claim is ${qty}: check the amount`);
    if (live) {
      // New claim first, smaller number on the old line second. If it stops half
      // way there is one claim too many on screen for a moment, never one lost.
      const res = await insertCoded(child);
      if (!res.ok) {
        PENDING_CHECKIN = { id: child.id, code: child.rmv_code, status: child.status, type, split: true, rid, total, qty };
        return no('The cloud did not confirm the save.', { unsure:true });
      }
      const cut = await reduceParent(rid, total, qty);
      if (!cut.ok) {
        // Changed in the last second. Take back the row we just made (nobody has
        // seen it) rather than leave the same units counted twice.
        await deleteFromSupabase(child.id);
        return no('This line was changed on another screen at the same moment.', { changed:true });
      }
      child._savedAt = Date.now();
      if (!DB.some(x => x.id === child.id)) DB.push(child);
    } else {
      r.qord = total - qty;
      DB.push(child);
    }
    savedRec = DB.find(x => x.id === child.id) || child;
    undo = { kind:'split', id: child.id, rid, qty, status: child.status };
  } else {
    const FIELDS = ['status','status_changed_at','checking_date','darr','rmv_code','cond','lpn'];
    if (orig > total) { FIELDS.push('orig_qty', 'unit_note'); }
    const before = {}; FIELDS.forEach(k => { before[k] = r[k]; });
    const logBefore = (r.status_log || []).slice();
    applyTo(r);
    if (orig > total) { r.orig_qty = orig; r.unit_note = note; }
    undo = { kind:'whole', id: rid, before, status: r.status };
    if (live) {
      let ok = false, res = null;
      for (let go = 0; go < 4 && !ok; go++) {
        const pack = { status_log: r.status_log };
        // rmv_code has to be in here: this save lists its fields, and the code was
        // once missing from the list, so it vanished on the next refresh.
        FIELDS.forEach(k => { pack[k] = r[k] || null; });
        r._localWriteAt = Date.now();
        try { ({ error: res } = await window.sbClient.from('removals').update(cleanForSave(pack)).eq('id', rid)); }
        catch (e) { res = e; }
        if (!res) { ok = true; break; }
        if (before.rmv_code || !codeIsTaken(res)) break;
        r.rmv_code = await freshCode();
      }
      if (!ok) {
        const row = await rowOnServer(rid, 'id,rmv_code,status');         // did it land anyway?
        ok = !!(row && row.status === r.status && (row.rmv_code || null) === (r.rmv_code || null));
      }
      const cur = DB.find(x => x.id === rid) || r;
      if (!ok) {
        PENDING_CHECKIN = { id: rid, code: r.rmv_code, status: r.status, type };
        [r, cur].forEach(o => { Object.assign(o, before); o.status_log = logBefore.slice(); delete o._localWriteAt; });
        return no('The cloud did not confirm the save.', { unsure:true });
      }
      if (cur !== r) { FIELDS.forEach(k => { cur[k] = r[k]; }); cur.status_log = r.status_log; }
      delete cur._localWriteAt; cur._savedAt = Date.now();
      setSyncState(countUnsaved() ? 'error' : 'ok', 'trying again by itself');
      savedRec = cur;
    }
  }
  PENDING_CHECKIN = null;

  return { ok:true, rec: savedRec, undo };
}

// Put one saved part back. The number on the old line goes up first and the split
// row goes second, so a dropped connection can never lose a unit.
async function undoCheckinPart(u) {
  const live = SUPABASE_READY && window.sbClient;
  const rec = DB.find(x => x.id === u.id);
  if (!rec) return { ok:false, why:'It has already gone from this screen.' };
  const stamp = `${new Date().toISOString()} | check-in undone by ${whoLabel()}`;
  if (live) {
    const row = await rowOnServer(u.id, 'id,status,cases,rmv_discord_links');
    if (row === null) return { ok:false, why:'The cloud could not be reached, so nothing has been put back.' };
    if (!row || row.status !== u.status || safeList(row.cases).length > safeList(u.before && u.before.cases || rec.cases).length)
      return { ok:false, why:'Somebody has already worked on it, so it has been left alone.' };
    if (u.kind === 'split' && safeList(row.rmv_discord_links).length)
      return { ok:false, why:'Photos have already been attached to it, so it has been left alone.' };
  }
  if (u.kind === 'whole') {
    const back = Object.assign({}, u.before, { status_log: [...(rec.status_log || []), stamp] });
    // The evidence code stays with this line: it may already be typed into Discord,
    // and it must never be handed to a different box.
    delete back.rmv_code;
    if (live) {
      let res; const pack = {}; Object.keys(back).forEach(k => { pack[k] = back[k] || null; });
      try { res = await window.sbClient.from('removals').update(cleanForSave(pack)).eq('id', u.id).eq('status', u.status).select('id'); }
      catch (e) { res = { error:e }; }
      if (res.error) {
        const row = await rowOnServer(u.id, 'id,status');
        if (!row || row.status !== u.before.status) return { ok:false, why:'The cloud did not confirm it. Check the line before you try again.' };
      } else if (!res.data || !res.data.length) return { ok:false, why:'Somebody has already worked on it, so it has been left alone.' };
    }
    const cur = DB.find(x => x.id === u.id) || rec;
    Object.assign(cur, back); cur._savedAt = Date.now();
    return { ok:true };
  }
  // A split: join it back together.
  const parent = DB.find(x => x.id === u.rid);
  if (!parent) return { ok:false, why:'The line it came from is no longer on this screen.' };
  const was = qtyOf(parent), keepCode = !parent.rmv_code && rec.rmv_code;
  if (live) {
    let res;
    try { res = await window.sbClient.from('removals').update({ qord: was + u.qty }).eq('id', u.rid).eq('qord', was).select('id'); }
    catch (e) { res = { error:e }; }
    if (res.error) {
      const row = await rowOnServer(u.rid, 'id,qord');
      if (!row || +row.qord !== was + u.qty) return { ok:false, why:'The cloud did not confirm it, so nothing has been put back.' };
    } else if (!res.data || !res.data.length) return { ok:false, why:'The line it came from has changed, so it has been left alone.' };
    let gone;
    try { gone = await window.sbClient.from('removals').delete().eq('id', u.id); } catch (e) { gone = { error:e }; }
    if (gone.error && (await rowOnServer(u.id)) !== false) {
      // Could not remove the copy: put the number back so nothing is counted twice.
      await reduceParent(u.rid, was + u.qty, u.qty);
      return { ok:false, why:'The cloud did not confirm it, so it has been left checked in.' };
    }
  }
  const p = DB.find(x => x.id === u.rid) || parent;
  p.qord = was + u.qty; p._savedAt = Date.now();
  DB = DB.filter(x => x.id !== u.id);
  p.status_log = [...(p.status_log || []), stamp + ` (${u.qty} put back)`];
  const upd = { status_log: p.status_log };
  if (keepCode) { p.rmv_code = keepCode; upd.rmv_code = keepCode; }
  if (live) await updateInSupabase(p.id, upd, { quiet:true });
  return { ok:true };
}

const codeIsTaken = e => /rmv_code/i.test(String((e.message||'') + (e.details||'')))
  && /duplicate|unique|23505/i.test(String((e.message||'') + (e.code||'')));
// The code this screen was about to use has been given out on another one.
async function freshCode() {
  let rows = [];
  try { rows = (await window.sbClient.from('removals').select('id,rmv_code')).data || []; } catch (e) {}
  return nextEvidenceCode(rows);
}
async function insertCoded(rec) {
  let res = { ok:false };
  for (let go = 0; go < 4; go++) {
    res = await insertRemoval(rec);
    if (res.ok || !res.codeTaken) break;
    rec.rmv_code = await freshCode();
  }
  return res;
}

// Big, copyable, impossible to miss. This is the handover point between the
// laptop and the phone.
// ── The evidence code, explained once, properly ─────────────────────────────
// Jack types this into Discord on his phone with one hand while holding a box.
// So the two things that matter are: the code is big and copyable, and it is
// obvious that the dash is optional — he does not type it and never will.
//
// The code is a plain counter: A-1, A-2 … A-99, A-100, A-1000. It NEVER changes
// format and never resets, however many a month we do. The matcher reads any
// number of digits with the dash optional and case ignored, so "A-1247", "a1247"
// and "A1247" are all the same claim. Nothing about 100 a month breaks it.
function showEvidenceCode(rec) {
  const code = rec.rmv_code;
  const bare = code.replace('-', '').toLowerCase();   // exactly what a thumb types
  const note = (evidenceNote(rec) || '').split('\n')[0].trim();
  const example = note ? note.slice(0, 60) : 'What is wrong with it, in your words';
  appDialog('', {
    tone:'ask', title:'Evidence code for this claim', ok:'Copy ' + code, cancel:'Close',
    onClose: yes => { if (yes) { copyText(code); flashSaved(code + ' copied'); } }
  });
  const msg = document.querySelector('.dlg-msg');
  if (!msg) return;
  // Wider, and without the question-mark bubble: .dlg-msg is styled pre-wrap for
  // prose, which turned every source line break in this markup into a ragged
  // line on screen. The variant class undoes both.
  const shell = msg.closest('.dlg');
  if (shell) shell.classList.add('evc2-dlg');
  msg.innerHTML = `
    <button class="evc2-x" onclick="closeAppDialog()" title="Close (or press Escape)" aria-label="Close">✕</button>
    <div class="evc2-code" onclick="copyText('${code}');flashSaved('${code} copied');closeAppDialog()"
         title="Copy it and close">
      <span class="evc2-c">${code}</span>
      <span class="evc2-copy">Tap to copy &amp; close</span>
    </div>
    <div class="evc2-alt"><b>${bare}</b> works too — capitals and dashes make no difference</div>
    <div class="evc2-item"><span>for</span> ${(rec.name||'').slice(0,60).replace(/</g,'&lt;')}</div>

    <div class="evc2-eg-h">Post it in <b>#removals</b> like this</div>
    <div class="evc2-eg">
      <div class="evc2-eg-line evc2-eg-code">${bare}</div>
      <div class="evc2-eg-line">${example.replace(/</g,'&lt;')}</div>
      <div class="evc2-eg-photos"><span>📷</span><span>📷</span><span>🏷</span>your photos — item + LPN label</div>
    </div>
    <div class="evc2-foot">Photograph the item <b>and the LPN label</b>. The bot finds the code, attaches
      your photos and your wording to this claim, and flips it to Evidence received — within the hour.</div>`;
}

// Active "Already reimbursed?" per-row flag. Best-effort persistence: if the
// Supabase table has no `already_reimbursed` column it stays local for the session.
function toggleAlreadyReimb(id, ev) {
  if(ev) ev.stopPropagation();
  const r = DB.find(x=>x.id===id);
  if(!r) return;
  r.already_reimbursed = !r.already_reimbursed;
  if(SUPABASE_READY && window.sbClient){
    window.sbClient.from('removals').update({ already_reimbursed: r.already_reimbursed }).eq('id', id)
      .then(({error})=>{ if(error) console.warn('already_reimbursed not synced (add an `already_reimbursed` boolean column to persist):', error.message); });
  }
  renderActive();
}

function checkinConfirm() {
  // Legacy - no longer used
}

