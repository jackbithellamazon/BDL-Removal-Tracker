// THE MD MESSAGE: written from what is already on the claim. Sarah checks it and
// saves it, Jack sends it. Nothing here sends anything, and a fact the app does
// not have is listed for a person to add, never guessed or left as a gap.
const mdDay = d => { const t = new Date(String(d).slice(0, 10) + 'T12:00:00'); return isNaN(t) ? '' : t.toLocaleDateString('en-GB', { day:'numeric', month:'long', year:'numeric' }); };
function mdFacts(r) {
  const q = qtyOf(r), ok = [...(r.msc_attempts || [])].reverse().find(a => a && /^approved/.test(a.outcome || ''));
  const ag = agreedFor(r), agreed = ag.any.length === 1 && (q === 1 || (ok && +ok.units === q)) ? ag.any[0] : null;
  const got = pence(r.ramt) || 0, cs = [...new Set(caseIds(r))], x = r.rmv_evidence_note ? cgExtract(r.rmv_evidence_note, r) : null;
  return { q, ok, agreed, got, cs, kase: cs[cs.length - 1] || '', first: (r.cases || []).find(c => c && c.id && c.date), found: x ? x.quote.join('\n').trim() : '', photos: hasEvidencePhotos(r) };
}
function mdMissing(r) {
  const f = mdFacts(r);
  return [!f.kase && 'Case ID', !r.oid && 'Removal order ID', !r.asin && 'ASIN', !f.found && 'What was wrong with it',
    f.ok && f.agreed === null && `The agreed cost: the app has ${f.ok ? agreedFor(r).text : 'nothing'}`,
    f.got > 0 && f.agreed !== null && f.got >= f.agreed && `This claim already shows ${pounds(f.got)} paid, which covers what was agreed. Check before sending`,
    f.got > 0 && f.agreed === null && `This claim already shows ${pounds(f.got)} paid. Check before sending`].filter(Boolean);
}
function mdMessage(r, said) {
  const f = mdFacts(r), u = `${f.q} unit${f.q !== 1 ? 's' : ''}`, short = f.agreed !== null && f.got > 0 && f.got < f.agreed;
  const s = String(said || '').trim().replace(/[.\s]+$/, '');
  const when = [r.dsub && `${mdDay(r.dsub)}: removal requested`, shippedOn(r) && `${mdDay(shippedOn(r))}: shipped to us`,
    r.checking_date && `${mdDay(r.checking_date)}: checked on arrival`,
    f.ok && f.ok.date && `${mdDay(f.ok.date)}: sourcing cost approved${f.agreed !== null ? `, ${pounds(f.agreed)}${f.q > 1 ? ` for ${u}` : ''}` : ''}`,
    f.first && `${mdDay(f.first.date)}: case ${f.first.id} opened`,
    f.got > 0 && `${r.dreim ? mdDay(r.dreim) + ': ' : ''}${pounds(f.got)} reimbursed`].filter(l => l && !l.startsWith(':'));
  const ask = short ? `Please pay the remaining ${pounds(f.agreed - f.got)}, or explain in writing how ${pounds(f.got)} was worked out.`
    : f.agreed !== null && !f.got ? `Please reimburse the approved ${pounds(f.agreed)} for ${u}, or explain in writing which policy prevents it.`
    : `Please have this investigated and reimburse the ${f.q === 1 ? 'unit' : 'units'} if eligible. If not, please explain in writing which policy prevents it.`;
  return [`Subject: ${[f.kase && `Case ${f.kase}`, r.oid && `removal order ${r.oid}`, short ? 'short payment' : 'reimbursement not resolved'].filter(Boolean).join(', ')}`,
    'Hello,',
    `Please review ${f.kase ? `case ${f.kase}` : 'this claim'}. ${short ? `We were paid less than the approved cost for ${u}` : `Seller Support has not resolved our claim for ${u}`} from ${r.oid ? `removal order ${r.oid}` : 'a removal order'}.${s ? ` Support told us: ${s}.` : ''}`,
    [r.name && `Product: ${r.name}`, r.asin && `ASIN: ${r.asin}`, r.fnsku && `FNSKU: ${r.fnsku}`, r.tracking && `Tracking: ${r.tracking}`, `Units claimed: ${f.q}`].filter(Boolean).join('\n'),
    f.found && `What we found:\n${f.found}`, when.length && `What happened:\n${when.map(l => '- ' + l).join('\n')}`,
    f.photos && 'We have photos from when we checked it in and can send them again.', ask, 'Thank you.'].filter(Boolean).join('\n\n');
}
async function saveMdMessage(id, text) {
  const r = DB.find(x => x.id === id);
  if (!r || !isSavableField('md_message')) return false;      // the column is not in Supabase yet: never say saved
  const up = { md_message: text, status_log: [...safeList(r.status_log), `${new Date().toISOString()} | MD message written | by ${whoLabel()}`] };
  Object.assign(r, up);
  return updateInSupabase(id, up);      // if the connection drops it stays on the claim and is tried again
}
function openMdMessage(id) {
  const r = DB.find(x => x.id === id); if (!r) return;
  const jack = whoAmI() !== 'sarah', miss = mdMissing(r), saved = String(r.md_message || '');
  appDialog('', { tone:'ask', title:`Message to the MD: ${esc((r.name || '').slice(0, 40))}`, ok: jack ? 'I\u2019ve emailed it' : 'Save it for Jack', cancel:'Close',
    onClose: async yes => { if (!yes) return; const text = (document.getElementById('md-text') || t).value;
      if (!text.trim()) return flashSaved('Nothing to save');
      if (text !== saved && !(await saveMdMessage(id, text))) { copyText(text); return flashSaved('Not saved yet. Your message has been copied so it is not lost.'); }
      if (jack && r.status !== 'mdsent') markMdSent(id); else flashSaved('Saved. Jack will see it when he opens this claim'); } });
  const m = document.querySelector('.dlg-msg'); if (!m) return;
  m.innerHTML = `${miss.length ? `<div class="md-need"><b>Check first</b>${miss.map(x => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
    ${saved ? '<div class="ch-s">This is the saved message.</div>' : '<label class="md-l" for="md-said">What did support say? (optional)</label><input class="md-i" id="md-said" placeholder="e.g. they said the units were delivered">'}
    <textarea class="ch-t" id="md-text" rows="14" aria-label="Message to the MD"></textarea>
    <div class="md-b"><button class="btn btn-blue" id="md-copy">Copy message</button>${saved ? '<button class="btn" id="md-again">Write it again</button>' : ''}<span id="md-count"></span></div>`;
  const t = document.getElementById('md-text'), said = document.getElementById('md-said'); let typed = !!saved;
  const count = () => { document.getElementById('md-count').textContent = `${t.value.split(/\s+/).filter(Boolean).length} words`; };
  t.value = saved || mdMessage(r); count();
  t.addEventListener('input', () => { typed = true; count(); });
  [t, said].filter(Boolean).forEach(e => e.addEventListener('keydown', k => { if (k.key === 'Enter') k.stopPropagation(); }));
  if (said) said.addEventListener('input', () => { if (!typed) { t.value = mdMessage(r, said.value); count(); } });   // never over what a person has typed
  document.getElementById('md-copy').onclick = () => { copyText(t.value); flashSaved('Copied'); };
  const again = document.getElementById('md-again'); if (again) again.onclick = () => { t.value = mdMessage(r); typed = false; count(); };
}

// ── Amazon's own last day, shown beside our deadline and never instead of it ──
// Never arrived: 74 days from shipping. Damaged or wrong: 60 days from delivery.
// With no delivery date, 60 days from shipping is the earliest it can run out.
function amazonLastDay(r) {
  if (HIST_STATUSES.includes(r.status)) return null;
  const plus = (d, n) => { const t = new Date(String(d).slice(0, 10) + 'T12:00:00'); if (isNaN(t)) return null; t.setDate(t.getDate() + n); return t; };
  const on = shippedOn(r), way = ACTIVE_STATUSES.includes(r.status) && !r.checking_date;
  const d = way ? (on ? plus(on, 74) : null) : r.ddeliv ? plus(r.ddeliv, 60) : on ? plus(on, 60) : null;
  if (!d) return null;
  const left = Math.ceil((d - Date.now()) / 864e5), day = d.toLocaleDateString('en-GB', { day:'numeric', month:'short' });
  const sure = way || !!r.ddeliv;
  return { left, day, sure, text: way ? `If lost, claim by ${day}` : sure ? `Amazon\u2019s last day ${day}` : left < 0 ? `Amazon may have closed it from ${day}` : `Safe with Amazon until ${day}`,
    why: way ? 'Amazon allows 74 days from shipping for a parcel that never arrives' : sure ? 'Amazon allows 60 days from delivery' : 'Amazon allows 60 days from delivery. The app has no delivery date, so this counts from shipping and is the earliest it can end' };
}
function amazonDayHtml(r) { const a = amazonLastDay(r); return a ? `<div class="az-d${a.left < 0 ? ' gone' : a.left <= 10 ? ' soon' : ''}" title="${esc(a.why)}">${esc(a.text)}</div>` : ''; }

// ── Phone menu: four pages and More ──────────────────────────────────────────
function navMore(on) {
  const n = document.querySelector('.sidebar-nav'), b = document.getElementById('nav-more'); if (!n || !b) return;
  const open = on === undefined ? !n.classList.contains('more') : on;
  n.classList.toggle('more', open); b.setAttribute('aria-expanded', open);
  b.classList.toggle('active', open || ['hist', 'caselog', 'pdf', 'auditlog', 'settings'].includes(CURRENT_PAGE));
}
document.addEventListener('click', e => { const n = document.querySelector('.sidebar-nav.more'); if (n && !n.contains(e.target)) navMore(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.sidebar-nav.more')) navMore(false); });
