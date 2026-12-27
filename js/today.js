// TODAY: only what this person can do now. The full queue is underneath, and what
// Amazon is dealing with is one line at the bottom, not a job.
function todayJobs(who) {
  const open = DB.filter(r => !HIST_STATUSES.includes(r.status) && !claimExpired(r) && !isSnoozed(r));
  const J = [], add = (t, rs, s, go, b) => { if (rs.length) J.push({ t, rs, s, go, b }); };
  const card = r => `navToCard('${r.id}')`;
  if (who !== 'sarah') {
    add('Answer Sarah', open.filter(r => needsJack(r)), 'She has asked you something', card, 'Read');
    add('Escalated to you', open.filter(r => r.status === 'escalated'), 'Needs your email to the MD', r => `openMdMessage('${r.id}')`, 'Write it');
    add('Post the photos', open.filter(awaitingJacksPhotos), 'Checked in, but nothing in #removals yet', card, 'Open');
    add('Check these in', landedParcels().filter(p => claimLeft(p) >= 0).map(p => ({ id: 'pd:' + p.no, name: `${parcelName(p)}. ${claimWords(p)}` })), 'Delivered. The first to run out is at the top', () => 'goParcels()', 'Show');
    add(lookupsGone() ? 'Ask Claude to check these parcels' : 'Track these parcels', lateParcels().map(p => ({ id: 'pl:' + p.no, name: `${parcelName(p)}, ${p.days} days` })), lookupsGone() ? `All ${LOOKUPS_A_MONTH} free lookups are used this month` : `Shipped ${LATE_DAYS} days ago or more, not checked in`, () => 'goParcels()', 'Show');
  }
  if (who !== 'jack') {
    add('Add new removals', newOrders().map(o => ({ id: 'new:' + o.oid, name: `${o.oid}: ${o.lines.length} product${o.lines.length !== 1 ? 's' : ''}, shipped ${fmtDate(lastShip(o.lines[0]))}` })), 'Shipped by Amazon and not in the app', () => 'goNewRemovals()', 'Add');
    const paid = SF_PAY_STATE === 'ok' ? paidList() : [], pid = new Set(paid.map(x => x.r.id));
    add('Approve payments', paid.map(x => x.r), 'SellerFuse shows Amazon has paid', () => `goPayments()`, 'Approve');
    add('Chase Amazon', chasesDue(), `Agreed ${CHASE_FIRST} days ago or more, no money seen`, r => `openChase('${r.id}')`, 'Write it');
    const left = open.filter(r => !pid.has(r.id) && !needsJack(r)), rank = k => left.filter(r => actionRank(r) === k);
    add('Running out of time', [...rank(0), ...rank(1)], 'Do these first', card, 'Open');
    add('Open the case', rank(2), 'Amazon has agreed the cost', r => `openCaseGenModal('${r.id}')`, 'Write case');
    add('Add a missing cost', left.filter(r => !(cogVal(r) > 0)), 'No cost in the SKU, so it cannot be claimed for', r => `openDetail('${r.id}')`, 'Open');
    add('Add the invoice', rank(5), 'Amazon will not look without it', r => `openDetail('${r.id}')`, 'Open');
    add('Overdue with Amazon', [...rank(4), ...rank(6)], 'Log the answer or send it again', card, 'Open');
    add('Start the claim', rank(7).filter(hasEvidencePhotos), 'Jack\u2019s photos are in', card, 'Open');
  }
  return J;
}
function goPayments() { REIMB_FILTER = 'all'; navTo('reimb'); const el = document.getElementById('pay-panel'); if (el) el.scrollIntoView({ block:'start' }); }
function paintToday() {
  const el = document.getElementById('today-panel'); if (!el || typeof actionRank !== 'function') return;
  const who = whoAmI(), jobs = todayJobs(who), n = new Set(jobs.flatMap(j => j.rs.map(r => r.id))).size;
  const amazon = DB.filter(r => !HIST_STATUSES.includes(r.status) && !claimExpired(r) && [10, 11].includes(actionRank(r))).length;
  const other = who === 'sarah' ? DB.filter(r => !HIST_STATUSES.includes(r.status) && (needsJack(r) || r.status === 'escalated')).length : 0;
  el.innerHTML = `<section class="td"><div class="td-h"><b>Do these today</b><span>${n ? `${n} item${n !== 1 ? 's' : ''}` : 'Nothing needs you right now'}</span></div>
    ${jobs.map(j => `<div class="td-j"><div class="td-t"><b>${j.t}</b><span class="td-n">${j.rs.length}</span><div>${j.s}</div></div>
      <div class="td-l">${j.rs.slice(0, 3).map(r => `<button onclick="${j.go(r)}"><span>${r.rmv_code ? `<b>${esc(r.rmv_code)}</b> ` : ''}${esc((r.name || '').slice(0, 60))}</span><i>${j.b} \u2192</i></button>`).join('')}
      ${j.rs.length > 3 ? `<details><summary>${j.rs.length - 3} more</summary>${j.rs.slice(3).map(r => `<button onclick="${j.go(r)}"><span>${r.rmv_code ? `<b>${esc(r.rmv_code)}</b> ` : ''}${esc((r.name || '').slice(0, 60))}</span><i>${j.b} \u2192</i></button>`).join('')}</details>` : ''}</div></div>`).join('')}
    <div class="td-f">${amazon} with Amazon, nothing to do${other ? ` \u00b7 ${other} waiting on Jack` : ''}</div></section>`;
  paintWeek();
}
