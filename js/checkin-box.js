// CHECK-IN: one screen for a whole box. Every product on the removal, + and - for
// what turned up, saved in one press, with an undo.
const CIB_KINDS = [
  { k:'new',     t:'New',          s:'Send back as new',         type:'new',          here:true  },
  { k:'used',    t:'Used',         s:'Send back as used',        type:'used',         here:true  },
  { k:'damaged', t:'Damaged',      s:'Claim it',                 type:'claim',        here:true  },
  { k:'wrong',   t:'Wrong item',   s:'Claim it',                 type:'claim',        here:true  },
  { k:'missing', t:'Missing',      s:'Not in the box: claim it', type:'claim',        here:false },
  { k:'wait',    t:'Not here yet', s:'Stays on Active',          type:null,           here:false },
  { k:'na',      t:'Can\u2019t claim',    s:'Here, but N/A',            type:'na',           here:true, more:true },
  { k:'paid',    t:'Already paid', s:'Amazon paid before',       type:'alreadyreimb', here:true, more:true },
];
const CIB_CLAIMS = { damaged:'damaged', wrong:'wrong item', missing:'missing' };
let CIB = null;            // the check-in that is open
let LAST_CHECKIN = null;   // the one just saved
let CIB_TIMER = null;
let CIB_SCAN = '';         // the LPN label that opened it

function openCheckinInner(id, parcel) {
  const r = DB.find(x => x.id === id); if (!r) return;
  if (CHECKIN_BUSY) { flashSaved('Still saving the last one, try again in a second'); return; }
  const same = parcel ? DB.filter(x => x.id !== id && parcel.ids.includes(x.id)) : r.oid ? DB.filter(x => x.id !== id && x.oid === r.oid && ACTIVE_STATUSES.includes(x.status)) : [];
  CIB = { oid: r.oid || '', open: id, done: false, parcel: parcel || null,
    lines: [r, ...same].map(x => ({ id: x.id, orig: qtyOf(x), n: {}, counted: '', lpns: [] })) };
  if (CIB_SCAN) cibHeard(CIB_SCAN, true);
  CIB_SCAN = '';
  document.getElementById('checkin-rid').value = id;
  document.getElementById('checkin-overlay').classList.remove('h');
  paintCheckinBox();
}
function closeCheckinBox() {
  if (CHECKIN_BUSY) return;
  CIB = null;
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  closeModal('checkin-overlay');
  readyToScan(true);
}

// What is typed on one line, and whether it can be saved.
function cibState(l) {
  const r = DB.find(x => x.id === l.id);
  const total = r ? qtyOf(r) : 0;
  const sum = f => CIB_KINDS.filter(f).reduce((t, k) => t + (l.n[k.k] || 0), 0);
  const placed = sum(() => true), here = sum(k => k.here), left = total - placed;
  const typed = String(l.counted).trim() !== '', counted = Number(l.counted);
  const badCount = typed && (!Number.isInteger(counted) || counted < 0 || counted > total);
  const s = { r, total, placed, here, left, typed, counted, badCount, touched: placed > 0 || typed, ok: false, msg: '' };
  if (!r) return s;
  if (badCount) s.msg = `This line only holds ${total}`;
  else if (!s.touched) s.msg = '';
  else if (typed && here > counted) s.msg = `You counted ${counted} but marked ${here} as here`;
  else if (typed && here < counted) s.msg = `${counted - here} more to mark`;
  else if (left > 0) s.msg = typed ? `${left} did not turn up: Missing, or Not here yet?` : `${left} more to mark`;
  else s.ok = true;
  s.saves = s.ok && placed > (l.n.wait || 0);
  return s;
}
function cibStep(id, k, by) {
  if (!CIB || CIB.done || CHECKIN_BUSY) return;
  const l = CIB.lines.find(x => x.id === id), s = l && cibState(l); if (!s || !s.r) return;
  if (s.total === 1) {
    const on = !!l.n[k]; l.n = {}; l.counted = '';
    if (!on) l.n[k] = 1;
    // One unit on its own: the tap is the whole check-in, as it always was.
    if (!on && CIB.lines.length === 1 && k !== 'wait') { saveCheckinBox(); return; }
  } else {
    if (by > 0 && s.left < 1) return;
    l.n[k] = Math.max(0, (l.n[k] || 0) + by);
  }
  paintCheckinBox();
}
function cibCount(id, v) {
  const l = CIB && CIB.lines.find(x => x.id === id); if (!l) return;
  l.counted = v; paintCheckinBox(true);
}
// "Rest are all New". Only after a count has been typed: otherwise a missing one
// would be passed as good.
function cibRest(id) {
  const l = CIB && CIB.lines.find(x => x.id === id); if (!l) return;
  const s = cibState(l);
  if (!s.typed || s.badCount) {
    flashSaved('Type how many you counted first');
    const i = document.getElementById('cib-count-' + id); if (i) i.focus();
    return;
  }
  const more = Math.min(s.counted - s.here, s.left);
  if (more > 0) l.n.new = (l.n.new || 0) + more;
  paintCheckinBox();
}
function cibOpen(id) { if (CIB) { CIB.open = id; paintCheckinBox(); } }

const cibPhotos = l => (l.n.damaged ? ['the damage close up', 'the whole item', 'the LPN label'] : [])
  .concat(l.n.wrong ? ['the item you got', 'its label or model number', 'the LPN label'] : [])
  .concat(l.n.missing ? ['the Amazon slip', 'everything that did arrive', 'the courier label'] : [])
  .filter((x, i, a) => a.indexOf(x) === i);

function cibLineHtml(l) {
  const s = cibState(l), r = s.r; if (!r) return '';
  const open = CIB.open === l.id, one = s.total === 1;
  const tile = k => {
    const n = l.n[k.k] || 0;
    return one
      ? `<button class="cib-tile k-${k.k}${n ? ' on' : ''}" onclick="cibStep('${l.id}','${k.k}',1)"><b>${k.t}</b><span>${k.s}</span></button>`
      : `<div class="cib-tile k-${k.k}${n ? ' on' : ''}"><b>${k.t}</b><span>${k.s}</span>
          <div class="cib-step"><button ${n ? '' : 'disabled'} aria-label="One less ${k.t}" onclick="cibStep('${l.id}','${k.k}',-1)">\u2212</button><i>${n}</i><button ${s.left > 0 ? '' : 'disabled'} aria-label="One more ${k.t}" onclick="cibStep('${l.id}','${k.k}',1)">+</button></div></div>`;
  };
  const sum = CIB_KINDS.filter(k => l.n[k.k]).map(k => `${l.n[k.k]} ${k.t}`).join(', ');
  const photos = cibPhotos(l);
  return `<div class="cib-line${open ? ' open' : ''}">
    <div class="cib-hd" ${open ? '' : `role="button" tabindex="0" onclick="cibOpen('${l.id}')"`}>
      <div class="cib-name">${esc(r.name)}</div>
      <div class="cib-qty">${s.total} unit${s.total !== 1 ? 's' : ''}</div>
      ${open ? '' : `<div class="cib-sum${s.touched && !s.ok ? ' bad' : ''}">${sum || 'Tap to check in'}</div>`}
    </div>
    ${open ? `
      ${CIB.parcel && CIB.parcel.units[l.id] && CIB.parcel.units[l.id] < s.total ? `<div class="cib-pc">This parcel should hold ${CIB.parcel.units[l.id]} of the ${s.total}</div>` : ''}
      <div class="cib-ids">${[r.fnsku, r.sku].filter(Boolean).map(esc).join(' \u00b7 ')}</div>
      ${returnHint(r)}
      ${l.lpns && l.lpns.length ? `<div class="cib-scan">${l.lpns.length === 1 ? `LPN ${lpnLast4(l.lpns[0])} scanned` : `${l.lpns.length} labels scanned`}</div>` : ''}
      ${one ? '' : `<div class="cib-count"><label for="cib-count-${l.id}">How many did you count?</label>
        <input id="cib-count-${l.id}" type="text" inputmode="numeric" autocomplete="off" value="${esc(l.counted)}" oninput="cibCount('${l.id}',this.value)">
        <span>of ${s.total}</span><button class="btn btn-sm btn-blue" onclick="cibRest('${l.id}')">Rest are all New</button></div>`}
      <div class="cib-tiles">${CIB_KINDS.filter(k => !k.more).map(tile).join('')}</div>
      <div class="cib-tiles small">${CIB_KINDS.filter(k => k.more).map(tile).join('')}</div>
      <div class="cib-photos">${photos.length ? `Photograph: ${photos.join(', ')}` : ''}</div>` : ''}
    <div class="cib-msg">${s.msg}</div>
  </div>`;
}
function paintCheckinBox(keepInput) {
  const el = document.getElementById('checkin-box'); if (!el || !CIB) return;
  if (CIB.done) { el.innerHTML = cibDoneHtml(); return; }
  CIB.lines = CIB.lines.filter(l => { const r = DB.find(x => x.id === l.id); return r && ACTIVE_STATUSES.includes(r.status); });
  const st = CIB.lines.map(cibState), bad = st.some(s => s.touched && !s.ok), save = st.filter(s => s.saves);
  const units = CIB.lines.reduce((t, l, i) => t + (st[i].saves ? st[i].placed - (l.n.wait || 0) : 0), 0);
  const a = document.activeElement, focus = keepInput && a && a.id, at = focus ? a.selectionStart : 0;
  el.innerHTML = `<div class="cib-top"><div><div class="modal-title" id="checkin-title">Check in${CIB.oid ? ` removal ${esc(CIB.oid)}` : ''}</div>
      <div class="cib-sub">${CIB.parcel ? `Parcel ${esc(CIB.parcel.no)}. ` : ''}${CIB.parcel && CIB.lines.length > 1 ? `${CIB.lines.length} products in it. Anything you leave alone stays on Active.` : CIB.lines.length > 1 ? `${CIB.lines.length} products on this removal. Anything you leave alone stays on Active.` : 'Say what turned up.'}</div></div>
      <button class="cib-x" onclick="closeCheckinBox()" aria-label="Close">\u2715</button></div>
    <div class="cib-lines">${CIB.lines.map(cibLineHtml).join('')}</div>
    <div class="cib-foot"><button class="btn" onclick="closeCheckinBox()">Cancel</button>
      <button class="btn btn-primary" id="cib-save" ${bad || !save.length || CHECKIN_BUSY ? 'disabled' : ''} onclick="saveCheckinBox()">${CHECKIN_BUSY ? 'Saving\u2026' : units ? `Check in ${units} unit${units !== 1 ? 's' : ''}` : 'Check in'}</button></div>`;
  if (focus) { const i = document.getElementById(focus); if (i) { i.focus(); try { i.setSelectionRange(at, at); } catch (e) {} } }
}

async function saveCheckinBox() {
  if (!CIB || CIB.done || CHECKIN_BUSY) return;
  const st = CIB.lines.map(cibState);
  if (st.some(s => s.touched && !s.ok) || !st.some(s => s.saves)) return;
  CHECKIN_BUSY = true; paintCheckinBox();
  const done = [], undos = []; let fail = null;
  try {
    for (let i = 0; i < CIB.lines.length && !fail; i++) {
      const l = CIB.lines[i], s = st[i]; if (!s.saves) continue;
      const out = { name: s.r.name, orig: l.orig, parts: [], code: '' };
      const save = async (type, qty, what, keys) => {
        // One unit and one label scanned: that label is this claim's proof. Any more and nobody knows which is which.
        const lpn = type === 'claim' && l.orig === 1 && l.lpns.length === 1 && !keys.includes('missing') ? lpnLast4(l.lpns[0]) : '';
        const res = await checkinPart(l.id, type, qty, { orig: l.orig, what, lpn });
        if (!res.ok) { fail = Object.assign(res, { name: s.r.name, what: what || CHECKIN_MAP[type].label }); return; }
        undos.push(res.undo); keys.forEach(k => { l.n[k] = 0; }); l.counted = '';
        if (!done.includes(out)) done.push(out);
        if (type === 'claim') { out.code = res.rec.rmv_code; out.claim = what; }
        else out.parts.push(`${qty} ${CHECKIN_MAP[type].label.toLowerCase()}`);
      };
      for (const k of CIB_KINDS) if (!fail && k.type && k.type !== 'claim' && l.n[k.k]) await save(k.type, l.n[k.k], '', [k.k]);
      // The claim goes last, so when nothing is left over it IS the original line
      // and keeps everything already recorded on it.
      const ck = Object.keys(CIB_CLAIMS).filter(k => l.n[k]);
      if (!fail && ck.length) await save('claim', ck.reduce((t, k) => t + l.n[k], 0),
        ck.map(k => `${l.n[k]} of ${l.orig} ${CIB_CLAIMS[k]}`).join(', '), ck);
    }
  } finally { CHECKIN_BUSY = false; }
  if (done.length) {
    LAST_CHECKIN = { lines: done, undos, until: Date.now() + 20000, state: 'saved' };
    startCheckinClock();
  }
  if (typeof track === 'function') track('checkin_box', { lines: done.length, parts: undos.length, failed: !!fail });
  renderActive(); renderHist(); updateBadges(); paintLastCheckin();
  if (fail) {
    const saved = done.map(d => `${d.name.slice(0, 40)}: ${[...d.parts, d.claim && `${d.claim} (${d.code})`].filter(Boolean).join(', ')}`).join('\n');
    if (fail.changed) { CIB = null; closeModal('checkin-overlay'); await pullFromSupabase(); } else paintCheckinBox();
    appDialog(`${fail.why}\n\nNot saved: ${fail.name.slice(0, 40)}, ${fail.what}.\n${saved ? `\nSaved:\n${saved}\n` : 'Nothing has changed: the box is still on Active.\n'}\n${
      fail.changed ? 'The list has been refreshed. Check it and press check in again.' : `Do not post the unsaved one in Discord yet. ${checkinUnsure}`}`,
      { tone: fail.changed ? 'warn' : 'stop', title: fail.changed ? 'It changed on another screen' : 'Not saved, do not post yet', ok:'OK' });
    return;
  }
  if (done.some(d => d.code)) { CIB.done = true; paintCheckinBox(); }
  else closeCheckinBox();
}

// ── After it has saved ───────────────────────────────────────────────────────
const discordText = d => `${d.code}, ${d.claim}. ${d.name}`;
function copyForDiscord(i) {
  const d = LAST_CHECKIN && LAST_CHECKIN.lines[i]; if (!d || !d.code) return;
  copyText(discordText(d)); flashSaved(d.code + ' copied, add your photos');
}
const undoLeft = () => LAST_CHECKIN && LAST_CHECKIN.state === 'saved' ? Math.max(0, Math.ceil((LAST_CHECKIN.until - Date.now()) / 1000)) : 0;
const undoBtn = () => undoLeft() ? `<button class="btn btn-sm cib-undo" onclick="undoLastCheckin()">\u21a9 Undo <span class="cib-left">${undoLeft()}</span></button>` : '';
function cibDoneHtml() {
  const L = LAST_CHECKIN;
  return `<div class="cib-top"><div><div class="modal-title">Saved. Post the photos in #removals</div>
      <div class="cib-sub">Send one post per code. Scanning the next box closes this.</div></div>
      <button class="cib-x" onclick="closeCheckinBox()" aria-label="Close">\u2715</button></div>
    ${L.lines.map((d, i) => d.code ? `<div class="cib-code"><b>${d.code}</b><div><div class="cib-name">${esc(d.name)}</div>
        <div class="cib-claim">${esc(d.claim)}</div></div><button class="btn btn-blue" onclick="copyForDiscord(${i})">Copy for Discord</button></div>` : '').join('')}
    ${L.lines.filter(d => d.parts.length).map(d => `<div class="cib-also">${esc(d.name.slice(0, 60))}: ${d.parts.join(', ')}</div>`).join('')}
    <div class="cib-foot">${undoBtn()}<button class="btn btn-primary" onclick="closeCheckinBox()">Next box</button></div>`;
}
function paintLastCheckin() {
  const el = document.getElementById('last-checkin'); if (!el) return;
  const L = LAST_CHECKIN;
  if (!L || L.state === 'undone') { el.innerHTML = ''; return; }
  el.innerHTML = `<span class="lc-t">Last check-in</span>` + L.lines.map((d, i) =>
    `<span class="lc-i">${d.code ? `<b>${d.code}</b> ` : ''}${esc(d.name.slice(0, 34))}: ${esc([...d.parts, d.claim].filter(Boolean).join(', '))}${
      d.code ? ` <button class="lnkbtn" onclick="copyForDiscord(${i})">Copy for Discord</button>` : ''}</span>`).join('') + undoBtn();
}
function startCheckinClock() {
  clearInterval(CIB_TIMER);
  CIB_TIMER = setInterval(() => {
    const n = undoLeft();
    document.querySelectorAll('.cib-left').forEach(x => { x.textContent = n; });
    if (!n) { clearInterval(CIB_TIMER); document.querySelectorAll('.cib-undo').forEach(x => x.remove()); }
  }, 500);
}
async function undoLastCheckin() {
  const L = LAST_CHECKIN;
  if (!L || L.state !== 'saved' || !undoLeft() || CHECKIN_BUSY) return;
  L.state = 'undoing'; CHECKIN_BUSY = true;
  document.querySelectorAll('.cib-undo').forEach(x => { x.disabled = true; });
  let bad = null, n = 0;
  try {
    for (const u of L.undos.slice().reverse()) {      // newest first
      const res = await undoCheckinPart(u);
      if (!res.ok) { bad = res; break; }
      n++;
    }
  } finally { CHECKIN_BUSY = false; }
  L.state = bad ? 'part' : 'undone';
  const codes = L.lines.map(d => d.code).filter(Boolean);
  if (CIB) closeCheckinBox();
  renderActive(); renderHist(); updateBadges(); paintLastCheckin();
  if (bad) appDialog(`${bad.why}\n\n${n ? `${n} of ${L.undos.length} parts were put back. Check this removal on Active before you go on.` : 'Nothing has been undone.'}`,
    { tone:'warn', title:'Could not undo all of it' });
  else flashSaved(codes.length ? `Put back on Active. Do not post ${codes.join(', ')}` : 'Put back on Active');
}

// ── Scanning things out of the open box ──────────────────────────────────────
// An FNSKU goes to that product. An LPN goes to it and counts one, once per label.
function cibHeard(code, quiet) {
  if (!CIB || CIB.done || CHECKIN_BUSY) return false;
  const lpn = scannedLpn(code), s = squashText(code), hit = lpn && returnByLpn(lpn);
  const line = CIB.lines.find(l => { const r = DB.find(x => x.id === l.id); if (!r) return false;
    return lpn ? !!hit && (returnsFor(r).includes(hit) || (CIB.lines.filter(y => (DB.find(z => z.id === y.id) || {}).sku === hit.sku).length === 1 && hit.sku === r.sku))
      : [r.fnsku, r.ean, r.asin].some(v => { const k = squashText(v); return k.length >= 8 && s.includes(k); }); });
  if (!line) { if (!quiet) flashSaved(lpn && !hit ? 'That LPN is not in the returns file. Scan the FNSKU' : 'That is not on this removal'); return false; }
  CIB.open = line.id;
  if (lpn && !line.lpns.includes(hit.lpn)) {
    const st = cibState(line);
    if (line.lpns.length >= st.total) flashSaved(`That is more than the ${st.total} on this line`);
    else { line.lpns.push(hit.lpn); if (st.total > 1) line.counted = String(line.lpns.length); }
  }
  if (!quiet) paintCheckinBox();
  return true;
}
// A scanner types a whole code in a fraction of a second and then presses Enter.
let KEYS = { s: '', first: 0, last: 0, id: '', was: '' };
document.addEventListener('keydown', e => {
  if (!CIB || CIB.done || document.querySelector('.dlg-back')) { KEYS.s = ''; return; }
  const now = performance.now(), a = document.activeElement;
  if (e.key === 'Enter') {
    const fast = KEYS.s.length >= 8 && now - KEYS.last < 120 && (KEYS.last - KEYS.first) / KEYS.s.length < 40, code = KEYS.s, was = KEYS; KEYS = { s: '', first: 0, last: 0, id: '', was: '' };
    if (!fast) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const l = was.id && CIB.lines.find(x => 'cib-count-' + x.id === was.id);      // the box is redrawn on every key, so go by its name
    if (l) { l.counted = was.was; if (a) a.blur(); }
    cibHeard(code); paintCheckinBox(); return;
  }
  if (e.key.length !== 1 || e.metaKey || e.ctrlKey || e.altKey) return;
  if (now - KEYS.last > 120) KEYS = { s: '', first: now, last: now, id: a && /^cib-count-/.test(a.id) ? a.id : '', was: a && a.value || '' };
  KEYS.s += e.key; KEYS.last = now;
}, true);

document.addEventListener('keydown', e => {
  if (!CIB || document.querySelector('.dlg-back')) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCheckinBox(); return; }
  if (CIB.done) {
    // The next box is being scanned: get out of the way and let it land in the search box.
    if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) closeCheckinBox();
    return;
  }
  const a = document.activeElement;
  if (e.key === 'Enter' && a && /^cib-count-/.test(a.id)) {
    e.preventDefault();
    const b = document.getElementById('cib-save');
    if (b && !b.disabled) saveCheckinBox(); else cibRest(a.id.slice(10));
  }
}, true);
