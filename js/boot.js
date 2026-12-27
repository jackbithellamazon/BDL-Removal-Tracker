// START-UP: loaded last, so every page is ready before anything runs.
setTimeout(updateWhoChip, 300);
setTimeout(() => { try {
  const wrap = (name, ev, metaFn) => {
    const fn = window[name]; if (typeof fn !== 'function' || fn.__tracked) return;
    const w = function(){ try { track(ev, metaFn ? metaFn(arguments) : null); } catch(e){}
      return fn.apply(this, arguments); };
    w.__tracked = true; window[name] = w;
  };
  wrap('navTo',              'page_view',       a => ({ p: a[0] }));
  wrap('changeStatus',       'status_change',   a => ({ to: a[1] }));
  wrap('markReimbursed',     'reimb_open',      a => ({ id: a[0] }));
  wrap('openAddMsc',         'msc_open',        a => ({ id: a[0] }));
  wrap('openAddCase',        'case_open',       a => ({ id: a[0] }));
  wrap('openDiscordWithLink','evidence_opened', null);
  wrap('dismissUnmatched',   'queue_dismiss',   null);
  wrap('assignUnmatched',    'queue_link_open', null);
  wrap('linkUnmatchedTo',    'queue_link_click',null);
  wrap('openDetail',         'claim_detail',    a => ({ id: a[0] }));
  wrap('openWhereWeAre',     'wwa_open',        null);
  wrap('openShiftLog',       'shift_open',      null);
  wrap('openCheckinInner',     'checkin_open',    a => { popOpen('ci'); return { id: a[0] }; });
  wrap('checkinPart',          'checkin_verdict', a => { if (POP.ci) popDone('ci', 'checkin_time'); return { v: a[1] }; });
  wrap('openAdd',              'add_open',        () => { popOpen('add'); return null; });
  wrap('saveAdd',              'add_save',        () => { if (POP.add) POP.add.done = Date.now(); return null; });
  const _cm = window.closeModal;
  if (typeof _cm === 'function' && !_cm.__tracked) {
    window.closeModal = function(id){ try {
        if (id === 'checkin-overlay' && POP.ci && !POP.ci.done) popDone('ci', 'checkin_left');
        if (id === 'add-overlay' && POP.add) popDone('add', POP.add.done && Date.now() - POP.add.done < 3000 ? 'add_time' : 'add_left');
      } catch(e){}
      return _cm.apply(this, arguments); };
    window.closeModal.__tracked = true;
  }
  const _updO = window.upd;
  if (typeof _updO === 'function' && !_updO.__tracked) {
    window.upd = function(id, field){ try { if (['cog','ramt','reimbid','reupdate'].includes(field)) track('field_edit', { field }); } catch(e){}
      return _updO.apply(this, arguments); };
    window.upd.__tracked = true;
  }
} catch(e){} }, 1200);

// INIT --
(async () => {
  if (window.PART_FAILED) return;   // never start half an app on real data
  setSyncState('connecting');
  const sbReady = await initSupabase();
  
  if (sbReady && window.sbClient) {
    await Promise.race([whoIsSignedIn(), new Promise(r => setTimeout(r, 6000))]);
    updateWhoChip(); paintSignIn();
    try {
      const { data, error } = await window.sbClient
        .from('removals')
        .select('*')
        .order('created_at', { ascending: false });
      
      if (error) {
        console.error('Failed to load removals:', error);
        if (shutOut(error)) lockedOut();
        setSyncState('error', error.message.slice(0, 30));
        if (!shutOut(error)) showError('Failed to load data: ' + error.message + ' \u2014 retrying automatically');
        DB = [];
        // Without this a single failed first load leaves the app permanently
        // frozen with an empty board and no retry. supabase-js reports HTTP
        // failures here rather than throwing, so this is the likelier path.
        try { startSyncPolling(); } catch(e) {}
      } else {
        if (data && !data.length && AUTH_STRANGER) askSignIn(true);
        // First row tells us exactly which columns exist (see isSavableField).
        if (data && data.length) SCHEMA_COLS = new Set(Object.keys(data[0]));

        // Per-field, per-row parsing. One row with a malformed JSON column used
        // to throw out of this map into the catch below, leaving DB = [] — every
        // record gone from the screen because of a single bad string.
        const _arr = (v) => Array.isArray(v) ? v
          : (typeof v === 'string' ? (() => { try { return JSON.parse(v || '[]'); } catch(e) { return []; } })() : []);
        DB = (data || []).map(r => ({
          ...r,
          cases: _arr(r.cases),
          msc_attempts: _arr(r.msc_attempts),
          status_log: _arr(r.status_log)
        }));
        DB.forEach(r => { r._base = baseOf(r); });
        console.log(`✓ Loaded ${DB.length} removals from Supabase`);
        fillCogFromSku();   // same reason as in pullFromSupabase — one source of truth
        repairMscFirstClaims();   // claims whose MSC answer was overwritten at check-in
        pollBotStatus();    // heartbeat, so a dead bot shows up on the Reimbursements page
        pollUnmatched();    // whatever the bot could not place
        setSyncState('ok');
        startSyncPolling();
        replayWaiting();
      }
    } catch (e) {
      console.error('Supabase load error:', e);
      setSyncState('error', e.message.slice(0, 30));
      showError('Load error: ' + e.message + ' — retrying every 30 seconds.');
      DB = [];
      // Start the poll ANYWAY. Without this a single failed first load left the
      // app permanently frozen with no retry, and nothing on screen said so.
      startSyncPolling();
    }
  } else {
    console.warn('Supabase not ready, running offline');
    setSyncState('offline');
    seed();
  }
  
  await loadCaseLog();
  loadReturns().then(loadPayments).then(loadSfLines);                 // read only, and the app works without either
  setInterval(() => loadReturns().then(loadPayments).then(loadSfLines), 30 * 60000);
  // Apply saved theme to toggle UI
  const savedTheme = localStorage.getItem('bdl-theme');
  updateThemeToggle(savedTheme === 'light');
  if(localStorage.getItem('sb-collapsed')==='1'){
    const sb=document.getElementById('sidebar');
    sb.classList.add('collapsed');
    const btn=sb.querySelector('.sidebar-toggle');
    if(btn) btn.textContent='›';
  }
  const vEl=document.getElementById('app-version');
  if(vEl) vEl.textContent = 'v'+APP_VERSION;
  navTo('overview');
})();
