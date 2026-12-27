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
            // the bot also owns the photo count and the "look at this" flag
            if (srv && JSON.stringify(srv) !== JSON.stringify(x)) now[i] = { ...x, ...srv }; });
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
function removeEvidenceLink(id, idx, sure) {
  if (sure !== true) {
    appDialog('The Discord post stays where it is, but this claim loses it and the bot will not put it back.',
      { tone:'ask', title:'Take this evidence off the claim?', ok:'Yes, take it off', cancel:'Keep it', onClose: yes => { if (yes) removeEvidenceLink(id, idx, true); } });
    return;
  }
  const r = DB.find(x => x.id === id); if (!r) return;
  const list = evidenceLinks(r).slice();
  const [gone] = list.splice(idx, 1);
  // Written down with the message number, so the bot can see a person took it off
  // and never puts it back. It used to leave no trace at all.
  const msgId = (String(gone && gone.url || '').match(/(\d{5,})\s*$/) || [])[1];
  if (msgId) {
    logActivity(r, `evidence taken off this claim (message ${msgId}) | by ${whoLabel()}`);
    if (SUPABASE_READY && window.sbClient) updateInSupabase(id, { status_log: r.status_log });
  }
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

