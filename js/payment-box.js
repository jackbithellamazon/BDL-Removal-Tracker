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

// Reads money the way it is written. Anything it is not sure of comes back null.
function readMoney(v) {
  const t = String(v == null ? '' : v).replace(/[\u00a3\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
  return /^-?\d+(\.\d{1,2})?$/.test(t) ? Number(t) : null;
}
// Everything about this payment worth a second look before it is saved.
function reimbDoubts(r, ramt, reimbid) {
  const out = [], worth = cogVal(r) * qtyOf(r);
  if (ramt === 0) out.push('The amount is \u00a30, so this closes with nothing recovered.');
  if (Number.isInteger(ramt) && ramt >= 100000) out.push(`${fmtMoney(ramt)} looks like an ID, not an amount.`);
  else if (worth > 0 && ramt > worth * 3 && ramt - worth > 20) out.push(`${fmtMoney(ramt)} is a lot more than this claim is worth (${fmtMoney(worth)}).`);
  if (!reimbid) out.push('There is no reimbursement ID, so nobody can check the payment later.');
  const ids = idsIn(reimbid), twin = ids.length && DB.find(x => x.id !== r.id && x.status === 'reimbursed' && idsIn(x.reimbid).some(i => ids.includes(i)) && (x.sku === r.sku || x.asin === r.asin));
  if (twin) out.push(`This payment is already on ${twin.rmv_code || (twin.name || '').slice(0, 40)} (${fmtMoney(Number(twin.ramt || 0))}).`);
  return out;
}
function confirmReimbursed(sure) {
  const cog = readMoney(document.getElementById('markreimb-cog').value);
  const ramt = readMoney(document.getElementById('markreimb-ramt').value);
  if (cog === null || ramt === null || cog < 0 || ramt < 0) {
    appDialog(cog === null || cog < 0 ? 'Cost has to be an amount like 12.50.' : 'Amount paid has to be an amount like 12.50. If Amazon took money back, leave this claim open and tell Jack.', { tone:'need', title:'Check the amount' });
    return;
  }
  const id = document.getElementById('markreimb-rid').value;
  const r = DB.find(x=>x.id===id);
  if(!r) return;
  
  const typedId = (document.getElementById('markreimb-reimbid')||{value:''}).value.trim();
  const doubts = sure === true ? [] : reimbDoubts(r, ramt, typedId);
  if (doubts.length) {
    appDialog(doubts.join('\n\n'), { tone:'ask', title:'Is this right?', ok:'Yes, save it', cancel:'Go back',
      onClose: yes => { if (yes) confirmReimbursed(true); } });
    return;
  }

  r.cog = cog;
  r.ramt = ramt;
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
      reimbid: r.reimbid || null,     // typed on this form and then never saved until v11.5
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

function moveReimbToActive(id, sure) {
  if (sure !== true) {
    appDialog('It goes back to in transit and its check-in date is cleared, so the box has to be checked in again. The code and the case stay with it.',
      { tone:'ask', title:'Move this back to Active?', ok:'Yes, move it', cancel:'Leave it here', onClose: yes => { if (yes) moveReimbToActive(id, true); } });
    return;
  }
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
  const back = r.status === 'cancelled' ? 'transit' : 'arrived';
  r.status_log.push(`${new Date().toISOString()} | ${r.status} \u2192 ${back} (reopened from History to Active)`);
  r.status_changed_at = new Date().toISOString();
  r.status = back;
  
  if (SUPABASE_READY && window.sbClient) {
    updateInSupabase(id, { status: back, status_changed_at: r.status_changed_at, status_log: r.status_log });
  }
  
  renderHist();
  renderActive();
  updateBadges();
}

