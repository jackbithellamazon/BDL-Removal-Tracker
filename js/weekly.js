// LAST WEEK, in a few lines: Monday to Sunday, counted from what is already saved.
// Nothing is sent anywhere. Copy puts the words on the clipboard.
let WEEK_OPEN = null;
function lastWeek(now) {
  const m = new Date(now || Date.now()); m.setHours(12, 0, 0, 0); m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  const day = n => { const t = new Date(m); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
  return { from: day(-7), to: day(-1), before: day(-14), beforeTo: day(-8) };
}
function weekFacts(now) {
  const w = lastWeek(now), inn = (d, a, b) => { const s = String(d || '').slice(0, 10); return s >= a && s <= b; };
  const of = (a, b) => {
    const inBox = DB.filter(r => inn(r.checking_date, a, b)), paid = DB.filter(r => r.status === 'reimbursed' && inn(r.dreim, a, b));
    const cases = new Set(); DB.forEach(r => (r.cases || []).forEach(c => { if (c && c.id && inn(c.date, a, b)) cases.add(String(c.id)); }));
    return { items: inBox.reduce((n, r) => n + qtyOf(r), 0), cases: cases.size, paid: paid.length, money: paid.reduce((n, r) => n + Number(r.ramt || 0), 0),
      short: paid.filter(r => cogVal(r) > 0 && Number(r.ramt || 0) < cogVal(r) * qtyOf(r) - 0.005) };
  };
  const open = DB.filter(r => REIMB_STATUSES.includes(r.status) && !claimExpired(r));
  const soon = open.filter(r => { const d = deadline60(r); return d !== null && d >= 0 && d <= 7; });
  return { w, now: of(w.from, w.to), was: of(w.before, w.beforeTo), open: open.length, openMoney: open.reduce((n, r) => n + cogVal(r) * qtyOf(r), 0),
    soon: soon.length, jack: DB.filter(r => !HIST_STATUSES.includes(r.status) && (needsJack(r) || r.status === 'escalated')).length, late: lateParcels().length, landed: landedParcels().length };
}
function weekLines(f) {
  const s = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`, short = f.now.short.reduce((n, r) => n + cogVal(r) * qtyOf(r) - Number(r.ramt || 0), 0);
  return [
    ['Checked in', `${s(f.now.items, 'item')} (${f.was.items} the week before)`],
    ['Cases opened', `${f.now.cases} (${f.was.cases} the week before)`],
    ['Paid', `${fmtMoney(f.now.money)} on ${s(f.now.paid, 'claim')} (${fmtMoney(f.was.money)} the week before)`],
    f.now.short.length && ['Paid short', `${s(f.now.short.length, 'claim')}, ${fmtMoney(short)} under cost`],
    ['Still open', `${s(f.open, 'claim')}, ${fmtMoney(f.openMoney)} at cost`],
    f.soon && ['Running out', `${s(f.soon, 'claim')} with 7 days or less`],
    f.jack && ['Waiting on Jack', s(f.jack, 'claim')],
    f.landed && ['Delivered, not checked in', s(f.landed, 'parcel')],
    f.late && ['Late parcels', `${f.late}`],
  ].filter(Boolean);
}
const weekTitle = f => `Removals, ${fmtDate(f.w.from)} to ${fmtDate(f.w.to)}`;
function copyWeek() { const f = weekFacts(); copyText([weekTitle(f), ...weekLines(f).map(([a, b]) => `${a}: ${b}`)].join('\n')); flashSaved('Copied'); }
function paintWeek() {
  const el = document.getElementById('week-panel'); if (!el) return;
  if (!DB.length) { el.innerHTML = ''; return; }
  const f = weekFacts(), open = WEEK_OPEN === null ? new Date().getDay() === 1 : WEEK_OPEN;
  el.innerHTML = `<details class="nw wk" ${open ? 'open' : ''} ontoggle="WEEK_OPEN=this.open"><summary><b>Last week</b><span>${fmtMoney(f.now.money)} paid, ${f.now.cases} case${f.now.cases !== 1 ? 's' : ''} opened</span></summary>
    <div class="nw-o"><dl class="wk-g">${weekLines(f).map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>
    <button class="btn btn-sm" onclick="copyWeek()">Copy for Discord</button></div></details>`;
}
