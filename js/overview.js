function renderOverview() {
  paintToday();
  const today = new Date().toISOString().split('T')[0];
  const nowMs = new Date().setHours(0,0,0,0);

  // Data slices
  const inTransit   = DB.filter(r=>r.status==='transit');
  const arrived     = DB.filter(r=>r.status==='arrived');
  const checkedin   = DB.filter(r=>r.status==='checkdiscord');
  const inReimb     = DB.filter(r=>REIMB_STATUSES.includes(r.status));
  const REUPDATE_NOT_NEEDED = ["mscapproved","mscreduced","caseopen","reimbpending","escalated","mdsent"];
  // An MSC update is due when the stored re-update date has passed, OR when the
  // 30-day rule says the wait is over — so a blank/stale reupdate can never hide one.
  const _reuDue = r => {
    if (HIST_STATUSES.includes(r.status) || REUPDATE_NOT_NEEDED.includes(r.status)) return false;
    if (r.reupdate && r.reupdate < today) return true;
    const w = mscWaitState(r);
    return !!(w && w.ready && r.status === 'mscdenied');
  };
  const overdueReu  = DB.filter(_reuDue);
  const needsDoc    = DB.filter(r=>r.status==='mscneedsdoc');
  const approaching = DB.filter(r=>{const d=deadline60(r);return d!==null&&d>=0&&d<=14;});
  // Was `deadline60(r) <= 7` — a different rule from the ranking's, so the band
  // and the sort held different claims under the same name.
  const critical    = DB.filter(r=>inDanger(r));
  const expiredClaims = DB.filter(r=>claimExpired(r));
  const totalActive = DB.filter(r=>!HIST_STATUSES.includes(r.status));
  const noCaseYet   = DB.filter(r=>r.status==='checkdiscord'&&!(r.cases&&r.cases.length));

  // Financials — recovery % only on completed reimbursements vs their COG
  const mtdStart = new Date(); mtdStart.setDate(1); mtdStart.setHours(0,0,0,0);
  // Match the History page's "This month" filter logic: use dsub (removal/submitted date).
  // This keeps the Overview MTD numbers consistent with what the History page shows for "This month".
  const reimbursedRecs = DB.filter(r=>r.status==='reimbursed');
  const totalRecov  = reimbursedRecs.reduce((s,r)=>s+Number(r.ramt||0),0);
  const totalRecovCog = reimbursedRecs.reduce((s,r)=>s+Number(r.cog||0),0);
  // MTD: same month/year as today, based on dsub (matches History page)
  const mtdRecs = reimbursedRecs.filter(r=>{
    if (!r.dsub) return false;
    const d = new Date(r.dsub);
    return d.getMonth()===mtdStart.getMonth() && d.getFullYear()===mtdStart.getFullYear();
  });
  const mtdRecov    = mtdRecs.reduce((s,r)=>s+Number(r.ramt||0),0);
  const mtdCog      = mtdRecs.reduce((s,r)=>s+Number(r.cog||0),0);
  const overallPct  = totalRecovCog>0 ? Math.min(100,Math.round((totalRecov/totalRecovCog)*100)) : 0;
  const mtdPct      = mtdCog>0 ? Math.min(100,Math.round((mtdRecov/mtdCog)*100)) : 0;
  // Helper for "this week" calc below — use dreim if present, otherwise dsub (when the work happened)
  const getReimbDate = r => r.dreim || r.dsub || '';

  // ── COMPUTE WORKLOAD METRICS (used by hero) ──────────────────────────
  const checkMscNow  = DB.filter(r=>(r.status==='mscreview'||r.status==='mscsubmit')&&r.status_changed_at&&Math.floor((new Date()-new Date(r.status_changed_at))/86400000)>=5);
  const checkReimbNow= DB.filter(r=>r.status==='reimbpending'&&r.status_changed_at&&Math.floor((new Date()-new Date(r.status_changed_at))/86400000)>=5);
  const dueToday     = DB.filter(r=>r.reupdate===today&&!HIST_STATUSES.includes(r.status));
  const escalatedRecs= DB.filter(r=>r.status==='escalated');
  const mdSentRecs   = DB.filter(r=>r.status==='mdsent');
  const escMax       = SETTINGS.escalatedMaxDays||14;
  const _ageDays     = r => r.status_changed_at ? Math.floor((Date.now()-new Date(r.status_changed_at))/86400000) : null;
  const escOverdue   = escalatedRecs.filter(r=>{const d=_ageDays(r); return d!==null && d>escMax;});
  // Open cases were the only stage in the pipeline with no clock on them — once a
  // case was opened nothing ever brought it back, and two reached 31 days unnoticed.
  const _caseMax     = SETTINGS.caseOpenMaxDays || 14;
  const _today       = new Date().toISOString().slice(0,10);
  const staleCases   = DB.filter(r=>{ if(r.status!=='caseopen') return false;
                                      const sn=caseSnoozedUntil(r); if(sn && sn>_today) return false;
                                      const d=_ageDays(r); return d!==null && d>=_caseMax; });
  const mscApprovedRecs = DB.filter(r=>
    (r.status==='mscapproved'||r.status==='mscreduced') &&
    r.checking_date && // must be physically checked in
    !(r.cases&&r.cases.length) // no case already opened
  );

  // ACTION REQUIRED = things Sarah must DO today (submit, check, log)
  // WAITING = things sitting with Amazon that just need monitoring
  // Count DISTINCT records so an item in two buckets isn't counted twice, and cover
  // every bucket the Action Queue renders — otherwise the hero and the queue disagree.
  // Three sets the queue now surfaces that the hero did not know about, so the
  // big number and the list underneath it agreed on nothing.
  const _noMscTransit = DB.filter(r=>r.status==='transit' && !(r.msc_attempts||[]).length);
  const _pendingAll   = DB.filter(r=>r.status==='reimbpending');

  // Straight off the ladder, so the big number IS the list underneath it. Every
  // previous version of this was a union of hand-picked arrays that drifted.
  const _actionIds = new Set(DB.filter(r => actionRank(r) <= ACTION_WORK_MAX).map(r => r.id));
  const actionNowCount = _actionIds.size;
  // Genuinely with Amazon and inside the normal reply time — an MSC not yet at
  // day 5, or a case that has not gone quiet. Reimbursement pending moved out:
  // confirming the money is a job, not a wait.
  const monitoringCount = DB.filter(r => actionRank(r) === 10).length;
  const lockedCount     = DB.filter(r => actionRank(r) === 11).length;

  // Workload classification — no emojis, just labels and colors
  let workloadLevel = 'LIGHT', workloadColor = 'var(--green)', workloadSubtitle = 'Quiet day — get ahead of upcoming items';
  if (actionNowCount >= 20)      { workloadLevel = 'HEAVY';    workloadColor = 'var(--red)';    workloadSubtitle = 'High load — focus on overdues first'; }
  else if (actionNowCount >= 10) { workloadLevel = 'MODERATE'; workloadColor = 'var(--amber)';  workloadSubtitle = 'Steady workload — work through systematically'; }
  else if (actionNowCount >= 5)  { workloadLevel = 'STEADY';   workloadColor = 'var(--blue)';   workloadSubtitle = 'Manageable day — tackle priorities first'; }

  // Used below for month label on MTD tile
  const _now = new Date();

  // Sub-breakdown for workload (interactive — click to drill into each category)
  const workloadBreakdown = [
    {label:'Overdue',      val:overdueReu.length,    col:'var(--red)',    fn:"showTileDrill('overdue')"},
    {label:'Check MSC',    val:checkMscNow.length,   col:'var(--amber)',  fn:"showTileDrill('checkmsc')"},
    {label:'To confirm',   val:_pendingAll.length,   col:'var(--cyan)',   fn:"REIMB_FILTER='reimbpending';setTimeout(()=>navTo('reimb'),0)"},
    {label:'No MSC yet',   val:_noMscTransit.length, col:'var(--c-purple)',fn:"navTo('active')"},
    {label:'Due today',    val:dueToday.length,      col:'var(--green)',  fn:"REIMB_FILTER='overdue';setTimeout(()=>navTo('reimb'),0)"},
    {label:'Arrived',      val:arrived.length,       col:'var(--amber)',  fn:"showTileDrill('arrived')"},
    {label:'No case',      val:noCaseYet.length,     col:'var(--cyan)',   fn:"showTileDrill('nocase')"},
    {label:'Needs doc',    val:needsDoc.length,      col:'var(--purple)', fn:"showTileDrill('needsdoc')"},
    // These two only existed in the old "Do now" banner. Folded in here so the
    // Overview states each number once instead of twice in different words.
    {label:'MSC approved', val:mscApprovedRecs.length,col:'var(--green)', fn:"REIMB_FILTER='mscapproved';setTimeout(()=>navTo('reimb'),0)"},
    {label:'Window shut',  val:expiredClaims.length,  col:'var(--red)',   fn:"showTileDrill('expired')", alarm:true},
    {label:'Closing <7d',  val:critical.length,       col:'var(--red)',   fn:"showTileDrill('critical')", alarm:true},
  ].filter(b=>b.val>0);

  // ── ANALYTICS for Total Recovered & MTD tiles ───────────────────────
  // Avg recovery per case
  const avgRecov = reimbursedRecs.length>0 ? totalRecov / reimbursedRecs.length : 0;
  const netTotalPL = totalRecov - totalRecovCog;
  // Last month comparison (using same dsub-based logic as MTD)
  const lastMonthStart = new Date(mtdStart); lastMonthStart.setMonth(lastMonthStart.getMonth()-1);
  const lastMonthEnd   = new Date(mtdStart); lastMonthEnd.setMilliseconds(-1);
  const lastMonthRecs = reimbursedRecs.filter(r=>{
    if (!r.dsub) return false;
    const d = new Date(r.dsub);
    return d.getMonth()===lastMonthStart.getMonth() && d.getFullYear()===lastMonthStart.getFullYear();
  });
  const lastMonthRecov = lastMonthRecs.reduce((s,r)=>s+Number(r.ramt||0),0);
  // MTD vs last month delta
  const mtdDeltaPct = lastMonthRecov>0 ? Math.round(((mtdRecov-lastMonthRecov)/lastMonthRecov)*100) : null;
  const mtdNetPL = mtdRecov - mtdCog;

  // ── MONEY-AT-RISK framing for the workload hero ─────────────────────────
  // COG sitting in the action queue (overdue + due-today + checks + needs-doc + arrived + no-case)
  // The money in the queue must be the money behind THIS number, so it comes off
  // the same set of records the big figure counts — it used to be six hand-picked
  // buckets, which is how the tile could say 63 jobs and price up about half.
  // Per-unit COG x units, never the raw field.
  const actionCogAtRisk = [..._actionIds]
    .map(id => DB.find(r => r.id === id))
    .filter(Boolean)
    .reduce((s,r) => s + cogVal(r)*qtyOf(r), 0);
  const overdueCog = overdueReu.reduce((s,r)=>s+Number(r.cog||0),0);
  const worstOverdueDays = overdueReu.length ? Math.max(...overdueReu.map(r=>Math.ceil((nowMs-new Date(r.reupdate).setHours(0,0,0,0))/86400000))) : 0;

  document.getElementById('overview-financials').innerHTML = `
    <!-- HERO ROW: workload (dominant) + total recovered + MTD recovered -->
    <div style="display:grid;grid-template-columns:1.55fr 1fr 1fr;gap:12px;align-items:stretch">

      <!-- ════ TODAY'S WORKLOAD — the command tile (most important) ════ -->
      <div style="background:
            radial-gradient(130% 100% at 0% 0%, ${withAlpha(workloadColor,'1f')}, transparent 60%),
            linear-gradient(160deg,var(--bg2),var(--bg3));
          border:1px solid ${withAlpha(workloadColor,'55')};border-radius:15px;padding:14px 16px;position:relative;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 0 0 1px ${withAlpha(workloadColor,'18')}, var(--shadow-tile)">
        <span style="position:absolute;top:0;left:0;right:0;height:3px;background:linear-gradient(90deg,${workloadColor},transparent)"></span>

        <!-- TOP LABEL ROW -->
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
          <div style="display:flex;align-items:center;gap:9px">
            <span style="position:relative;display:flex;width:9px;height:9px">
              <span style="position:absolute;inset:-3px;border-radius:50%;background:${workloadColor};opacity:.4;animation:pulse 2s infinite"></span>
              <span style="position:relative;width:9px;height:9px;border-radius:50%;background:${workloadColor}"></span>
            </span>
            <span style="font-size:11px;font-weight:800;color:var(--text);text-transform:uppercase;letter-spacing:.09em">Today's Workload</span>
            <button class="wwa-btn" style="--wb:var(--c-cyan);margin-left:12px"
              onclick="event.stopPropagation();openWhereWeAre()" title="A calm read of where every claim actually stands"><i></i>Where are we up to?</button>
            <button class="wwa-btn" style="--wb:var(--c-purple)"
              onclick="event.stopPropagation();openShiftLog()" title="Everything logged against a removal in the last 24 hours"><i></i>What has Sarah done?</button>
          </div>
          <div style="font-size:10px;color:${workloadColor};font-weight:800;text-transform:uppercase;letter-spacing:.08em;background:${withAlpha(workloadColor,'22')};border:1px solid ${withAlpha(workloadColor,'88')};border-radius:6px;padding:3px 9px">${workloadLevel}</div>
        </div>

        <!-- THE HEADLINE: how many, and what it is worth, on one line. The money
             used to sit in a bordered bar of its own underneath, which cost 59px
             to say a number that belongs next to the number it describes. -->
        <div class="wl-head" style="--rc:${actionCogAtRisk>0?'var(--red)':'var(--c-green)'}">
          <div class="wl-num" style="color:${workloadColor};text-shadow:0 0 26px ${withAlpha(workloadColor,'44')}">${actionNowCount}</div>
          <div class="wl-lbl">
            <div class="wl-lbl-t">action${actionNowCount!==1?'s':''} needed today</div>
            <div class="wl-lbl-s"><b>${monitoringCount}</b> waiting on Amazon${lockedCount?` · <b>${lockedCount}</b> locked` :''} · <b>${totalActive.length}</b> open</div>
          </div>
          <div class="wl-money">
            <span class="wl-money-v">${fmtMoney(actionCogAtRisk)}</span>
            <span class="wl-money-t">sitting in the queue</span>
          </div>
        </div>

        <!-- BREAKDOWN CHIPS (interactive drill-down) -->
        <div class="wl-chips">
          ${workloadBreakdown.length ? `<span class="wl-brk-h">Tap to filter</span>` : ''}
          ${workloadBreakdown.length ? workloadBreakdown.map(b=>`
            <button class="wl-chip${b.alarm?' alarm':''}" onclick="${b.fn}" style="--cc:${b.col}" title="${b.alarm?'Needs attention now':'Tap to filter'}">
              <b>${b.val}</b><span>${b.label}</span></button>`).join('')
            : `<div class="wl-clear"><svg viewBox="0 0 16 16" fill="none" style="width:14px;height:14px"><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.4"/><path d="M5 8l2 2 4-4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>Queue clear — nothing needs action</div>`}
        </div>

      </div>

      <!-- ════ TOTAL RECOVERED — emerald ════ -->
      <div style="background:radial-gradient(120% 90% at 100% 0%, var(--green-bg), transparent 55%), var(--bg2);border:1px solid var(--green-dim);border-radius:15px;padding:13px 15px;display:flex;flex-direction:column;box-shadow:var(--shadow-tile)">
        <span style="position:absolute"></span>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:7px">
          <div style="display:flex;align-items:center;gap:7px">
            <span style="display:inline-flex;width:20px;height:20px;border-radius:6px;background:var(--green-bg);border:1px solid var(--green-dim);align-items:center;justify-content:center"><svg viewBox="0 0 16 16" fill="none" style="width:11px;height:11px;color:var(--green)"><path d="M11.2 4.4c-.5-1-1.4-1.6-2.6-1.6-1.7 0-2.9 1.2-2.9 2.9v2.8c0 1.4-.6 2.6-1.6 3.3h8.2M4.6 8.2h5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg></span>
            <div style="font-size:10px;font-weight:800;color:var(--text2);text-transform:uppercase;letter-spacing:.07em">Total Recovered</div>
          </div>
          <div style="font-size:9.5px;color:var(--green);background:var(--green-bg);border:1px solid var(--green-dim);border-radius:5px;padding:2px 7px;font-weight:800;letter-spacing:.06em">ALL TIME</div>
        </div>

        <div style="display:flex;align-items:baseline;gap:9px;margin-bottom:3px">
          <div style="font-size:28px;font-weight:800;color:var(--green);letter-spacing:-.04em;line-height:1">${fmtMoney(totalRecov)}</div>
          <div style="font-size:13px;font-weight:800;color:var(--green);opacity:.75">${overallPct}%</div>
        </div>
        <div style="font-size:10.5px;color:var(--text3);margin-bottom:9px">recovered of ${fmtMoney(totalRecovCog)} claimed COG</div>

        <div style="background:var(--bg4);border-radius:4px;height:4px;overflow:hidden;margin-bottom:9px">
          <div style="background:linear-gradient(90deg,var(--green),var(--cyan));width:${overallPct}%;height:100%;border-radius:4px;transition:width .7s cubic-bezier(.4,0,.2,1)"></div>
        </div>

        <!-- The two stat boxes stretch into whatever height the workload tile
             sets, instead of sitting at the top with a hole underneath them. -->
        <div class="kpi-line">
          <span><b>${reimbursedRecs.length}</b> claims won</span>
          <span><b>${fmtMoney(avgRecov)}</b> average</span>
          <span class="kpi-pl" style="color:${netTotalPL>=0?'var(--green)':'var(--red)'}">${netTotalPL>=0?'+':''}${fmtMoney(netTotalPL)}<em>net</em></span>
        </div>
      </div>

      <!-- ════ MONTH TO DATE — teal/cyan surface (no more purple-on-grey clash) ════ -->
      <div style="background:radial-gradient(120% 90% at 100% 0%, var(--cyan-bg), transparent 55%), var(--bg2);border:1px solid var(--cyan-dim);border-radius:15px;padding:13px 15px;display:flex;flex-direction:column;box-shadow:var(--shadow-tile)">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:7px">
          <div style="display:flex;align-items:center;gap:7px">
            <span style="display:inline-flex;width:20px;height:20px;border-radius:6px;background:var(--cyan-bg);border:1px solid var(--cyan-dim);align-items:center;justify-content:center"><svg viewBox="0 0 16 16" fill="none" style="width:11px;height:11px;color:var(--cyan)"><path d="M3 6h10M3 6V4a1 1 0 011-1h8a1 1 0 011 1v2M3 6v7a1 1 0 001 1h8a1 1 0 001-1V6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg></span>
            <div style="font-size:10px;font-weight:800;color:var(--text2);text-transform:uppercase;letter-spacing:.07em">Month to Date</div>
          </div>
          <div style="font-size:9.5px;color:var(--cyan);background:var(--cyan-bg);border:1px solid var(--cyan-dim);border-radius:5px;padding:2px 7px;font-weight:800;letter-spacing:.06em">${_now.toLocaleDateString('en-GB',{month:'short'}).toUpperCase()}</div>
        </div>

        <div style="display:flex;align-items:baseline;gap:9px;margin-bottom:3px">
          <div style="font-size:28px;font-weight:800;color:var(--cyan);letter-spacing:-.04em;line-height:1">${fmtMoney(mtdRecov)}</div>
          <div style="font-size:13px;font-weight:800;color:var(--cyan);opacity:.75">${mtdPct}%</div>
        </div>
        <div style="font-size:10.5px;color:var(--text3);margin-bottom:9px">recovered of ${fmtMoney(mtdCog)} claimed this month</div>

        <div style="background:var(--bg4);border-radius:4px;height:4px;overflow:hidden;margin-bottom:9px">
          <div style="background:linear-gradient(90deg,var(--cyan),var(--green));width:${mtdPct}%;height:100%;border-radius:4px;transition:width .7s cubic-bezier(.4,0,.2,1)"></div>
        </div>

        <!-- The two stat boxes stretch into whatever height the workload tile
             sets, instead of sitting at the top with a hole underneath them. -->
        <div class="kpi-line">
          <span><b>${mtdRecs.length}</b> won</span>
          <span><b>${fmtMoney(lastMonthRecov)}</b> last month</span>
          <span class="kpi-pl" style="color:${mtdNetPL>=0?'var(--green)':'var(--red)'}">
            ${mtdDeltaPct!==null ? `<i style="color:${mtdDeltaPct>=0?'var(--green)':'var(--red)'}">${mtdDeltaPct>=0?'▲':'▼'}${Math.abs(mtdDeltaPct)}%</i>` : ''}
            ${mtdNetPL>=0?'+':''}${fmtMoney(mtdNetPL)}<em>net</em></span>
        </div>
      </div>
    </div>

    ${mscMovedHtml()}
    ${checkinAlertHtml()}
    ${jackWaitingHtml()}
    ${neverCheckedInHtml()}
    ${(escalatedRecs.length || mdSentRecs.length || DB.some(awaitingJacksPhotos))
        ? jackSectionHtml([], mdSentRecs, escOverdue, escMax) : ''}`;   // escalated now lives in the bottleneck block above

  // Clock lives in topbar (started once on page load by initTopbarClock) — no overview-specific clock needed here.
  // ── URGENT ALERT BANNER ───────────────────────────────────────────────
  // Split into ACTION-NOW alerts (Sarah must do something) vs MONITORING alerts (just info)
  const G = {
    clock:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5"/><path d="M8 5v3.2l2 1.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    cal:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    search:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><circle cx="7" cy="7" r="4.2" stroke="currentColor" stroke-width="1.5"/><path d="M10.2 10.2L13.5 13.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    coin:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.4"/><path d="M10.1 6c-.3-.7-1-1.1-1.8-1.1-1.1 0-2 .8-2 1.9v1.8c0 .9-.4 1.7-1.1 2.2h5.4M5.5 8.3h3.2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
    doc:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><path d="M4 2.5h5l3 3v8a.5.5 0 01-.5.5h-7a.5.5 0 01-.5-.5v-11a.5.5 0 01.5-.5z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M9 2.5v3h3" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    warn:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><path d="M8 2l6.5 11.5h-13L8 2z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M8 6.5v3M8 11.5v.3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    box:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><path d="M8 1.8l5.5 3v6.4L8 14.2l-5.5-3V4.8L8 1.8z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M2.7 4.9L8 7.8l5.3-2.9M8 7.8v6.4" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  };
  const actionAlerts = [];
  const monitorAlerts = [];
  if (mscApprovedRecs.length) actionAlerts.unshift({icon:G.coin, color:'var(--green)', text:`${mscApprovedRecs.length} MSC approved — open Seller Support case${mscApprovedRecs.length>1?'s':''} now`, fn:"REIMB_FILTER='mscapproved';setTimeout(()=>navTo('reimb'),0)"});
  if (expiredClaims.length) actionAlerts.unshift({icon:G.warn, color:'var(--red)', text:`${expiredClaims.length} claim${expiredClaims.length>1?'s':''} may have EXPIRED — 60d window passed`, fn:"showTileDrill('expired')"});
  if (overdueReu.length)     actionAlerts.push({icon:G.clock, color:'var(--red)',    text:`${overdueReu.length} overdue re-update${overdueReu.length>1?'s':''}`, fn:"REIMB_FILTER='overdue';setTimeout(()=>navTo('reimb'),0)"});
  if (dueToday.length)       actionAlerts.push({icon:G.cal, color:'var(--amber)',  text:`${dueToday.length} re-update${dueToday.length>1?'s':''} due TODAY`,           fn:"REIMB_FILTER='overdue';setTimeout(()=>navTo('reimb'),0)"});
  if (checkMscNow.length)    actionAlerts.push({icon:G.search, color:'var(--amber)',  text:`${checkMscNow.length} MSC result${checkMscNow.length>1?'s':''} ready to check`, fn:"REIMB_FILTER='mscreview';setTimeout(()=>navTo('reimb'),0)"});
  if (checkReimbNow.length)  actionAlerts.push({icon:G.coin, color:'var(--cyan)',   text:`${checkReimbNow.length} reimbursement${checkReimbNow.length>1?'s':''} to verify in Amazon`, fn:"REIMB_FILTER='reimbpending';setTimeout(()=>navTo('reimb'),0)"});
  if (needsDoc.length)       actionAlerts.push({icon:G.doc, color:'var(--purple)', text:`${needsDoc.length} claim${needsDoc.length>1?'s':''} blocked — needs document`, fn:"REIMB_FILTER='mscneedsdoc';setTimeout(()=>navTo('reimb'),0)"});
  if (critical.length) monitorAlerts.push({icon:G.warn, color:'var(--red)', text:`${critical.length} deadline${critical.length>1?'s':''} closing in <7 days`, fn:"navTo('active')"});

  // The old "Do now" strip repeated five of the breakdown chips in different
  // wording, and the action queue below now spells each one out as an instruction.
  // Only the all-clear is worth its own line.
  const banner = document.getElementById('overview-alert-banner');
  if (actionAlerts.length || monitorAlerts.length) {
    banner.innerHTML = '';
  } else {
    banner.innerHTML = `<div style="background:linear-gradient(100deg,var(--green-bg),var(--bg2) 75%);border:1px solid var(--green-dim);border-radius:12px;padding:11px 16px;display:flex;align-items:center;gap:11px;margin-bottom:12px">
      <span style="display:inline-flex;width:24px;height:24px;border-radius:7px;background:var(--green-bg);border:1px solid var(--green-dim);align-items:center;justify-content:center;color:var(--green);font-weight:800">\u2713</span>
      <span style="font-size:12.5px;font-weight:800;color:var(--green)">Queue clear \u2014 nothing needs action right now</span>
      <span style="font-size:11px;color:var(--text3);margin-left:auto">All claims are on track</span>
    </div>`;
  }

  // ── KPI TILES ─────────────────────────────────────────────────────────
  // Each tile is tagged action (Sarah must do something) or wait (just monitor)
  const cogOf = recs => recs.reduce((s,r)=>s+Number(r.cog||0),0);
  const checkDiscordRecs = DB.filter(r=>r.status==='checkdiscord');
  const tiles = [
    // ACTION-NOW tiles — coloured by urgency
    {v:overdueReu.length,      l:'Overdue Re-updates',     sub:'Re-push MSC to Amazon now',  c:'tile-red',    tv:'tv-red',    key:'overdue',      border:'var(--red)',    kind:'action', urgent:overdueReu.length>0,      cog:cogOf(overdueReu)},
    {v:checkDiscordRecs.length,l:'Check Discord',           sub:'Photos, LPN, damage notes',  c:'tile-purple', tv:'tv-purple', key:'checkdiscord',  border:'var(--purple)', kind:'action', urgent:checkDiscordRecs.length>0, cog:cogOf(checkDiscordRecs)},
    {v:checkMscNow.length,     l:'MSC Results to Check',   sub:'In review 5+ days',          c:'tile-amber',  tv:'tv-amber',  key:'checkmsc',      border:'var(--amber)',  kind:'action', urgent:checkMscNow.length>0,      cog:cogOf(checkMscNow)},
    {v:checkReimbNow.length,   l:'Reimbursements to Verify',sub:'Confirm funds in Amazon',   c:'tile-cyan',   tv:'tv-cyan',   key:'checkreimb',    border:'var(--cyan)',   kind:'action', urgent:checkReimbNow.length>0,    cog:cogOf(checkReimbNow)},
    {v:needsDoc.length,        l:'Needs Document',          sub:'Invoice required',           c:'tile-purple', tv:'tv-purple', key:'needsdoc',      border:'var(--purple)', kind:'action', urgent:needsDoc.length>0,         cog:cogOf(needsDoc)},
    // WAITING tiles — monitor only
    {v:inTransit.length,       l:'In Transit',              sub:'Returning to BDL',           c:'tile-blue',   tv:'tv-blue',   key:'transit',       border:'var(--blue)',   kind:'wait', cog:cogOf(inTransit)},
    {v:inReimb.length,         l:'Claims in Progress',      sub:'Open with Amazon',           c:'tile-blue',   tv:'tv-blue',   key:'reimb',         border:'var(--blue)',   kind:'wait', cog:cogOf(inReimb)},
    {v:approaching.length,     l:'Deadline < 14 Days',      sub:'60-day window closing',      c:'tile-amber',  tv:'tv-amber',  key:'deadline',      border:'var(--amber)',  kind:'wait', urgent:approaching.length>0, cog:cogOf(approaching)},
  ];

  document.getElementById('overview-tiles').innerHTML = tiles.map(t=>{
    const kindBadge = t.kind==='action'
      ? `<span style="position:absolute;top:9px;right:9px;font-size:9.5px;font-weight:800;color:var(--red);background:var(--red-bg);border:1px solid var(--red);border-radius:4px;padding:1px 5px;letter-spacing:.06em">ACT</span>`
      : `<span style="position:absolute;top:9px;right:9px;font-size:9.5px;font-weight:800;color:var(--text3);background:var(--bg4);border:1px solid var(--border2);border-radius:4px;padding:1px 5px;letter-spacing:.06em">WATCH</span>`;
    const dim = t.v===0;
    return `<div class="tile ${t.c}" onclick="showTileDrill('${t.key}')" title="Click for the full list" style="${dim?'opacity:.62;':''}${t.urgent&&t.v>0?'border-color:'+withAlpha(t.border,'66')+';':''}">
      ${kindBadge}
      ${t.urgent&&t.v>0?`<div style="position:absolute;top:9px;left:11px;width:6px;height:6px;border-radius:50%;background:${t.border};box-shadow:0 0 8px ${t.border};animation:pulse 2s infinite"></div>`:''}
      <div class="tile-v ${dim?'tv-white':t.tv}" style="margin-top:9px;${dim?'opacity:.5':''}">${t.v}</div>
      <div class="tile-l">${t.l}</div>
      <div class="tile-sub">${t.sub}</div>
      ${t.cog>0?`<div style="font-size:10px;font-weight:700;color:${t.border};margin-top:6px;padding-top:6px;border-top:1px solid var(--border)">${fmtMoney(t.cog)} <span style="color:var(--text3);font-weight:500">COG</span></div>`:''}
    </div>`;
  }).join('');

  // ── SARAH'S ACTION LIST ───────────────────────────────────────────────
  const actions = [];

  // Priority -2 — closed as reimbursed but the money was never recorded. Jack's
  // rule: it gets filled in, or it goes back to waiting to confirm. Nothing else
  // outranks this because a blank here quietly understates everything we recovered.
  DB.filter(r=>r.status==='reimbursed' && (!r.dreim || !(Number(r.ramt)>0)))
    .filter(r=>{ const t=r.status_changed_at?new Date(r.status_changed_at):null;
                 return t && (Date.now()-t)/86400000 <= 30; })   // legacy rows are not Sarah's to chase
    .forEach(r=>{
      const miss = [!r.dreim?'the date it landed':null, !(Number(r.ramt)>0)?'the amount paid':null].filter(Boolean).join(' and ');
      actions.push({r, dot:'ad-red', pri:-2,
        label:`Marked reimbursed but missing ${miss}. Fill it in, or put it back to Reimbursement pending until the money actually lands.`,
        meta:fmtDate(r.dreim||r.status_changed_at), urg:{t:'NO RECORD',c:'var(--red)'}});
    });

  // Priority -1 — MSC APPROVED: open a case immediately (highest priority, money waiting)
  mscApprovedRecs.forEach(r=>{
    const _amt = r.cog>0?fmtMoney(cogVal(r)*qtyOf(r)):'';
    const _age = r.status_changed_at ? Math.floor((Date.now()-new Date(r.status_changed_at))/86400000) : null;
    const label = `Open a Seller Support case${_amt?` and claim ${_amt}`:''} — Amazon has already agreed it${r.status==='mscreduced'?' (reduced)':''}${_age>=2?`. This should have been done ${_age} days ago`:''}`;
    actions.push({r, dot:'ad-green', label, meta:fmtDate(r.checking_date||r.darr), pri:-1, urg:{t:'CLAIM NOW',c:'var(--green)'}});
  });

  // Priority 0 — 5-day checks (MSC review 5+ days = result should be ready)
  const p0Mscs = [];
  DB.filter(r=>r.status==='mscreview'||r.status==='mscsubmit').forEach(r=>{
    if (!r.status_changed_at) return;
    const days = Math.floor((new Date()-new Date(r.status_changed_at))/86400000);
    // Always show MSC review items with day count so Sarah knows to check at day 5
    if (days >= 5) p0Mscs.push({r, days, type:'msc'});
    else p0Mscs.push({r, days, type:'msc-watching'});
  });
  // Confirming the money landed is Jack's stated number-one job for Sarah, so it
  // appears the day it is marked pending — not on day 5. The 5-day gate meant
  // "Close it today" was empty every single day the queue had nothing older than
  // that, which today is all 11 of them, £248.89 sitting unconfirmed.
  DB.filter(r=>r.status==='reimbpending').forEach(r=>{
    const days = r.status_changed_at
      ? Math.floor((new Date()-new Date(r.status_changed_at))/86400000) : null;
    p0Mscs.push({r, days: days===null ? 0 : days, type:'reimb', dated:days!==null});
  });
  // Most days-waiting first
  p0Mscs.sort((a,b)=>b.days-a.days).forEach(({r,days,type})=>{
    if (type==='msc') {
      actions.push({r, dot:'ad-amber', label:`Check the MSC result now — it has been in review ${days} days and Amazon answers within 5`, meta:fmtDate(r.reupdate||r.darr), pri:0, sortKey:-days, urg:{t:`${days}d`,c:'var(--amber)'}});
    } else if (type==='msc-watching') {
      actions.push({r, watch:true, dot:'ad-blue', label:`Nothing to do yet — Amazon has ${5-days} day${5-days!==1?'s':''} left to answer this MSC`, meta:fmtDate(r.reupdate||r.darr), pri:5, sortKey:-days, urg:{t:`day ${days}`,c:'var(--blue)'}});
    } else {
      const when = days >= 5 ? `it has been pending ${days} days` : days >= 1 ? `pending ${days} day${days!==1?'s':''}` : 'marked pending today';
      actions.push({r, dot:'ad-cyan', closeable:true,
        label:`Check Amazon paid this and close it — ${when}. If the money has landed, put in the amount and the date and it is finished.`,
        meta:fmtDate(r.reupdate||r.darr), pri:0, sortKey:-days,
        urg:{t:days>=5?`${days}d`:'CONFIRM', c:days>=5?'var(--red)':'var(--cyan)'}});
    }
  });

  // In-transit claims: the MSC now goes in before the box lands, so a result can
  // be due on an item that is nowhere near the Reimbursements page.
  DB.filter(r=>ACTIVE_STATUSES.includes(r.status)).forEach(r=>{
    const att = r.msc_attempts||[]; if(!att.length) return;
    const last = att[att.length-1];
    // An MSC that Amazon has ALREADY AGREED while the box is still in transit had
    // no entry anywhere: not on Reimbursements (wrong status), not in the approved
    // band (that filters on status, not on the attempt). Three claims worth
    // £187.57 were invisible, two of them with the 60-day window already shut.
    if (last.outcome==='approved' || last.outcome==='approved-reduced') {
      if (r.cases && r.cases.length) return;
      const shut = claimExpired(r);
      const left = deadline60(r);
      actions.push({r, watch:!shut, dot:shut?'ad-red':'ad-green', pri:shut?1:5,
        label:shut
          ? `Amazon agreed this MSC on ${fmtDate(last.date)} but the 60-day window has already shut and the box is still in transit. Decide what happens to it.`
          : `Amazon has already agreed this MSC${last.cog?` at ${fmtMoney(last.cog)}`:''} — nothing to claim until the box lands${left!==null?`, and there ${left===1?'is':'are'} ${left} day${left!==1?'s':''} left on the window`:''}.`,
        meta:fmtDate(last.date), urg:{t:shut?'WINDOW SHUT':'AGREED',c:shut?'var(--red)':'var(--c-green)'}});
      return;
    }
    if (last.outcome!=='review' && last.outcome!=='pending') return;
    const d = daysApart(last.date, today); if (d===null) return;
    const sla = SETTINGS.mscResultDays||5;
    if (d >= sla) actions.push({r, dot:'ad-amber', pri:3.7, sortKey:-d,
      label:`Check this MSC result \u2014 it has been with Amazon ${d} days and they answer within ${sla}. The box has not landed yet, but the claim clock has been running.`,
      meta:fmtDate(last.date), urg:{t:`${d}d`,c:'var(--amber)'}});
    else actions.push({r, watch:true, dot:'ad-blue', pri:5, sortKey:-d,
      label:`Nothing to do yet \u2014 MSC submitted ${fmtDate(last.date)}, Amazon has ${sla-d} day${sla-d!==1?'s':''} left to answer. Box still in transit.`,
      meta:fmtDate(last.date), urg:{t:`day ${d}`,c:'var(--blue)'}});
  });

  // Open cases still inside the normal reply time. Nothing to do on them, but
  // leaving them out entirely made the day read as "6 waiting on Amazon" when 17
  // things were actually with Amazon — and £1,551 of open cases showed nowhere.
  // An MSC in review at day 2 was already listed this way; a case was not.
  const _staleIds = new Set(staleCases.map(r=>r.id));
  DB.filter(r=>r.status==='caseopen' && !_staleIds.has(r.id)).forEach(r=>{
    const d = r.status_changed_at ? Math.floor((Date.now()-new Date(r.status_changed_at))/86400000) : null;
    const limit = SETTINGS.caseOpenMaxDays||5;
    actions.push({r, watch:true, dot:'ad-blue', pri:5, sortKey:d===null?0:-d,
      label:`Nothing to do yet — the case is open with Amazon${d!==null?` and has been ${d===0?'opened today':`${d} day${d!==1?'s':''} old`}`:''}. It comes back here if they go quiet past ${limit} days.`,
      meta:fmtDate(r.checking_date||r.darr), urg:{t:d===null?'OPEN':`day ${d}`,c:'var(--blue)'}});
  });

  // A denial that carries no 30-day wait — Amazon refused on policy, not on
  // attempts — leaves the claim with no clock and, until now, no queue entry at
  // all. It is immediately actionable: the MSC can go straight back in.
  DB.filter(r=>r.status==='mscdenied').forEach(r=>{
    if (mscWaitState(r)) return;                       // has a wait; handled below
    if (overdueReu.some(x=>x.id===r.id) || dueToday.some(x=>x.id===r.id)) return;
    if (claimExpired(r)) return;                       // window shut; nothing to resubmit into
    const att = r.msc_attempts||[];
    actions.push({r, dot:'ad-amber', pri:2,
      label:`Update the MSC and resubmit — this was refused on a policy reason, not on attempts, so there is no 30-day wait to sit through${att.length?` · attempt #${att.length+1}`:''}`,
      meta:fmtDate(r.darr||r.dsub), urg:{t:'NO WAIT',c:'var(--amber)'}});
  });

  // Logged, still in transit, and no MSC has ever been submitted on it. The
  // process is now MSC-first, so this is a missed submission, not a normal state.
  DB.filter(r=>r.status==='transit' && !(r.msc_attempts||[]).length).forEach(r=>{
    const d = r.dsub ? Math.floor((Date.now()-new Date(r.dsub))/86400000) : null;
    actions.push({r, dot:'ad-purple', pri:4.5, sortKey:d===null?0:-d,
      label:`No MSC has been submitted on this — it was logged${d!==null?` ${d} day${d!==1?'s':''} ago`:''} and the claim clock has not started. Submit it now, or mark it not eligible.`,
      meta:fmtDate(r.dsub), urg:{t:'NO MSC',c:'var(--c-purple)'}});
  });

  // Priority 1 — Critical deadlines
  critical.forEach(r=>{
    const _s = deadlineState(r) || {buffer:0, amazon:0, state:'red', headline:'', sub:''};
    const _lc = _s.state === 'lastchance';
    actions.push({r,dot:'ad-red',
      label: _lc
        ? `Claim this today — your safety margin has gone and Amazon shuts the window in ${_s.amazon} day${_s.amazon!==1?'s':''}. It is still claimable.`
        : `File this claim now — ${_s.buffer} day${_s.buffer!==1?'s':''} of your safety margin left, and Amazon shuts the window in ${_s.amazon}.`,
      meta:fmtDate(r.darr||r.dsub), pri: _lc ? 0.5 : 1,
      urg:{t: _lc ? `LAST CHANCE ${_s.amazon}d` : `${_s.buffer}d left`, c:'var(--red)'}});
  });

  // Priority 2 — Overdue re-updates (sorted worst first)
  overdueReu.sort((a,b)=>new Date(a.reupdate)-new Date(b.reupdate)).forEach(r=>{
    const days=Math.ceil((nowMs-new Date(r.reupdate).setHours(0,0,0,0))/86400000);
    const attempts = r.msc_attempts||[];
    const nextAttemptNum = attempts.length+1;
    const lastDenied = [...attempts].reverse().find(a=>a.outcome==='denied'&&a.cog);
    const prevCog = lastDenied ? fmtMoney(lastDenied.cog) : '';
    const attemptContext = attempts.length>0
      ? ` \u00b7 attempt #${nextAttemptNum}${prevCog?', last tried '+prevCog:''}`
      : '';
    actions.push({r,dot:'ad-red',label:`Re-push this MSC to Amazon today — it should have been done ${days} day${days!==1?'s':''} ago${attemptContext}`,meta:fmtDate(r.reupdate),pri:2, urg:{t:`${days}d late`,c:days>=14?'var(--red)':days>=7?'var(--red)':'var(--amber)'}});
  });

  // Priority 3 — Due today
  dueToday.forEach(r=>{
    const attempts = r.msc_attempts||[];
    const nextNum = attempts.length+1;
    actions.push({r,dot:'ad-amber',label:`Submit MSC attempt #${nextNum} today — the wait is over as of today`,meta:'Today',pri:3, urg:{t:'TODAY',c:'var(--amber)'}});
  });

  // Escalations are NOT in this queue any more. Jack asked for them as their own
  // section on the page, away from the action centre, because they are HIS work
  // and not Sarah's — they render in the Escalated to Jack / MD panel above,
  // which now lists every claim instead of only counting them.

  // Priority 3.6 — Open case that has gone quiet
  staleCases.forEach(r=>{
    const d=_ageDays(r);
    actions.push({r,dot:'ad-cyan',
      label:`Check this case in Seller Central — nothing has been logged against it for ${d} days. If Amazon has already replied, record the outcome; if not, chase it.`,
      meta:fmtDate(r.checking_date||r.darr), pri:3.6, urg:{t:`${d}d quiet`,c:'var(--c-cyan)'},
      extraBtn:{label:`Give it ${SETTINGS.caseSnoozeDays||3} more days`, fn:`snoozeCase('${r.id}')`}});
  });

  // Locked — inside the 30-day MSC wait. Shown so nobody wonders where they went,
  // and so the unlock date is visible without opening the claim.
  DB.filter(r=>r.status==='mscdenied').forEach(r=>{
    const w = mscWaitState(r);
    if(!w || w.ready) return;
    actions.push({r, watch:true, dot:'ad-blue', pri:6.5,
      label:`Nothing to do until ${fmtDate(w.eligibleOn)} — Amazon will not accept an updated MSC before then. Attempt #${w.nextNo} when it unlocks.`,
      meta:fmtDate(w.eligibleOn), urg:{t:`${w.daysLeft}d locked`,c:'var(--text3)'}});
  });

  // Priority 4 — Needs document
  needsDoc.forEach(r=>{
    actions.push({r,dot:'ad-purple',label:'Paste the supplier invoice Drive link — Amazon will not look at this claim without it',meta:fmtDate(r.darr||r.dsub),pri:4, urg:{t:'BLOCKED',c:'var(--purple)'}});
  });

  // Arrived, needs check-in. This sat at pri 5, which is the "waiting on Amazon,
  // nothing to do" band — checking stock in is the opposite of that. The status
  // is unused today (0 of 285) but if it is ever set the row must be actionable.
  arrived.forEach(r=>{
    actions.push({r,dot:'ad-amber',label:'Check this stock in — say what arrived and what condition it is in',meta:fmtDate(r.darr||r.dsub),pri:4, urg:{t:'CHECK IN',c:'var(--amber)'}});
  });

  // Priority 6 — Checked in no case
  noCaseYet.forEach(r=>{
    actions.push({r,dot:'ad-cyan',label:'Start the MSC on this — it is checked in but nothing has been claimed yet',meta:fmtDate(r.darr),pri:6});
  });

  const countEl = document.getElementById('actions-count');
  if (countEl) {
    // Off the ladder, exactly like the tile above and the bands below. Reading it
    // from each row's own watch flag instead put this one claim out of step,
    // because a row can be worded as watch-only on a claim the ladder ranks as work.
    const watchN = DB.filter(r => { const k = actionRank(r); return k > ACTION_WORK_MAX && k <= 11; }).length;
    countEl.textContent = `${actionNowCount} to action` + (watchN ? ` \u00b7 ${watchN} watching` : '');
  }

  if (!actions.length) {
    document.getElementById('overview-actions').innerHTML = `
      <div style="padding:40px 32px;text-align:center">
        <div style="display:inline-flex;width:48px;height:48px;border-radius:14px;background:var(--green-bg);border:1px solid var(--green-dim);align-items:center;justify-content:center;margin-bottom:14px">
          <svg viewBox="0 0 24 24" fill="none" style="width:24px;height:24px;color:var(--green)"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
        <div style="font-size:15px;font-weight:800;color:var(--green)">Queue is clear</div>
        <div style="font-size:12px;color:var(--text3);margin-top:5px;max-width:280px;margin-inline:auto">Nothing needs action right now. Every recoverable claim is on track.</div>
      </div>`;
    return;
  }

  // Icons per group
  const GI = {
    bell:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><path d="M4 6.5a4 4 0 018 0c0 3 1.2 4 1.2 4H2.8S4 9.5 4 6.5zM6.5 13a1.5 1.5 0 003 0" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    flame:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><path d="M8 1.5s4 3 4 7a4 4 0 11-8 0c0-1.3.7-2.3.7-2.3S6 8 6 9c0 0 2-1.5 2-7.5z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    clock:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.4"/><path d="M8 5v3.2l2 1.3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    cal:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" stroke="currentColor" stroke-width="1.3"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
    doc:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><path d="M4 2.5h5l3 3v8a.5.5 0 01-.5.5h-7a.5.5 0 01-.5-.5v-11a.5.5 0 01.5-.5z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M9 2.5v3h3" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    box:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><path d="M8 1.8l5.5 3v6.4L8 14.2l-5.5-3V4.8L8 1.8z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M2.7 4.9L8 7.8l5.3-2.9M8 7.8v6.4" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    chat:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><path d="M2.5 4a1.5 1.5 0 011.5-1.5h8A1.5 1.5 0 0113.5 4v5A1.5 1.5 0 0112 10.5H6l-3 3V10.5H4A1.5 1.5 0 012.5 9V4z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    coin:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.4"/><path d="M10.1 6c-.3-.7-1-1.1-1.8-1.1-1.1 0-2 .8-2 1.9v1.8c0 .9-.4 1.7-1.1 2.2h5.4M5.5 8.3h3.2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
    warn:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><path d="M8 2l6.5 11.5h-13L8 2z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M8 6.5v3M8 11.5v.3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    search:'<svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px"><circle cx="7" cy="7" r="4.2" stroke="currentColor" stroke-width="1.5"/><path d="M10.2 10.2L13.5 13.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  };
  // Money at stake must use the per-unit COG x quantity, not the raw cog field —
  // the raw field ignores the SKU-derived cost and the unit count.
  const cogSum = items => items.reduce((s,a)=>s+cogVal(a.r)*qtyOf(a.r),0);

  // ── THE DAY, IN ORDER OF HOW CLOSE EACH CLAIM IS TO BEING FINISHED ──────────
  // Grouped by what Sarah does next, not by what each claim technically is. The
  // top two bands are the whole to-do list; everything under them is Amazon's
  // turn, physically locked, or Jack's.
  // Nothing may be counted and then not shown. Any claim the ladder ranks that no
  // specific rule wrote a line for gets the band's own wording instead of
  // silently vanishing — which is how 39 of 89 open claims came to be invisible.
  const _rowIds = new Set(actions.map(a=>a.r.id));
  DB.forEach(r=>{
    const k = actionRank(r);
    if (k > 12 || _rowIds.has(r.id)) return;   // 12 has its own band; it must not fall through the net
    const band = ACTION_BANDS.find(b=>b.k===k);
    actions.push({r, dot:'ad-cyan', pri:k, watch:k>ACTION_WORK_MAX,
      label: band ? band.fallback : 'Needs looking at',
      meta: fmtDate(r.checking_date||r.darr||r.dsub)});
  });

  // ── THE DAY, IN THE ORDER THINGS NEED DOING ────────────────────────────────
  // Bands come from the ladder, not from filters written here, so the queue and
  // the workload tile cannot disagree. A record's rank is a property of the
  // record, so it lands in exactly one band — the duplicate rows are structurally
  // impossible now rather than deduped after the fact.
  const _GI = {warn:GI.warn, coin:GI.coin, clock:GI.clock, doc:GI.doc, chat:GI.chat, search:GI.search, box:GI.box, bell:GI.bell, flame:GI.flame};
  const _bandAction = {
    2:  {label:'View →', fn:"REIMB_FILTER='mscapproved';setTimeout(()=>navTo('reimb'),0)"},
    3:  {label:'View →', fn:"REIMB_FILTER='reimbpending';setTimeout(()=>navTo('reimb'),0)"},
    6:  {label:'View →', fn:"REIMB_FILTER='caseopen';setTimeout(()=>navTo('reimb'),0)"},
    7:  {label:'View →', fn:"REIMB_FILTER='checkdiscord';setTimeout(()=>navTo('reimb'),0)"},
    8:  {label:'View →', fn:"navTo('active')"},
  };
  // Open on the work; fold the bands that are only there for completeness.
  const _collapsed = {7:true, 8:true, 9:true, 10:true, 11:true, 12:true};
  const groups = ACTION_BANDS.map(b=>{
    const seen = new Set();
    const items = actions
      .filter(a => actionRank(a.r) === b.k)
      .sort((x,y) => priTie(x.r, y.r) || (x.pri??9)-(y.pri??9) || (x.sortKey??0)-(y.sortKey??0))
      .filter(a => !seen.has(a.r.id) && seen.add(a.r.id));
    return {pri:b.k, label:b.label, sub:b.sub, icon:_GI[b.icon]||GI.warn, color:b.color,
            items, collapsed:!!_collapsed[b.k], maxShow:6, action:_bandAction[b.k]};
  }).filter(g=>g.items.length);

  function renderGroups(expandedSet) {
    return groups.map((g,gi)=>{
      const isExpanded = expandedSet.has(gi);
      const showAll = expandedSet.has(`all-${gi}`);
      const displayItems = g.maxShow && !showAll ? g.items.slice(0, g.maxShow) : g.items;
      const hasMore = g.maxShow && g.items.length > g.maxShow && !showAll;
      const canCollapse = showAll || (g.maxShow && !hasMore && g.items.length > g.maxShow);
      const gcog = cogSum(g.items);

      return `<div style="border-bottom:1px solid var(--border)">
        <div style="padding:7px 14px;background:${isExpanded?`linear-gradient(100deg,${withAlpha(g.color,'14')},var(--bg3) 60%)`:'var(--bg3)'};display:flex;align-items:center;justify-content:space-between;cursor:pointer;transition:background .12s"
          onclick="toggleActionGroup(${gi})" onmouseover="if(!${isExpanded})this.style.background='var(--bg4)'" onmouseout="if(!${isExpanded})this.style.background='var(--bg3)'">
          <div style="display:flex;align-items:center;gap:9px;min-width:0">
            <span style="display:inline-flex;width:19px;height:19px;border-radius:5px;background:${withAlpha(g.color,'1f')};border:1px solid ${withAlpha(g.color,'44')};color:${g.color};align-items:center;justify-content:center;flex-shrink:0">${g.icon}</span>
            <span style="min-width:0"><span style="font-size:12px;font-weight:800;color:${g.color};letter-spacing:.01em;display:block">${g.label}</span>${g.sub?`<span style="font-size:10px;color:var(--text3);font-weight:500;display:block;margin-top:0">${g.sub}</span>`:''}</span>
            <span style="font-size:10px;background:${withAlpha(g.color,'26')};color:${g.color};border-radius:20px;padding:1px 8px;font-weight:800;flex-shrink:0">${g.items.length}</span>
            ${gcog>0?`<span style="font-size:10px;color:var(--text3);font-weight:700;flex-shrink:0">${fmtMoney(gcog)} COG</span>`:''}
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-shrink:0">
            ${g.action?`<button onclick="event.stopPropagation();${g.action.fn}" class="lnkbtn" style="color:${g.color};white-space:nowrap">${g.action.label}</button>`:''}
            <svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px;color:var(--text3);transition:transform .15s;${isExpanded?'transform:rotate(90deg)':''}"><path d="M6 3l5 5-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          </div>
        </div>
        ${isExpanded ? `
          ${displayItems.map(({r,label,meta,urg,extraBtn})=>{
            const risk = claimRiskBadge(r);
            return `<div style="padding:7px 14px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:11px;cursor:pointer;transition:all .12s;border-left:2px solid transparent"
              onmouseover="this.style.background='var(--bg3)';this.style.borderLeftColor='${g.color}'" onmouseout="this.style.background='';this.style.borderLeftColor='transparent'"
              onclick="openDetail('${r.id}')">
              <div style="flex:1;min-width:0">
                <div style="display:flex;align-items:center;gap:7px;margin-bottom:1px;flex-wrap:wrap">
                  <span style="font-size:12.5px;font-weight:700;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:300px">${r.name.length>55?r.name.slice(0,55)+'…':r.name}</span>
                  ${urg?`<span style="flex-shrink:0;font-size:9.5px;font-weight:800;color:${urg.c};background:${withAlpha(urg.c,'1f')};border:1px solid ${withAlpha(urg.c,'55')};border-radius:5px;padding:1px 6px;text-transform:uppercase;letter-spacing:.03em">${urg.t}</span>`:''}
                  ${risk}
                </div>
                <div style="font-size:10.5px;color:var(--text2);line-height:1.35">${label}${cogVal(r)*qtyOf(r)>0?'':` <span style="color:var(--c-amber);font-weight:700">No cost of goods on this record \u2014 add it so we know what is at stake.</span>`}</div>
              </div>
              <div style="display:flex;flex-direction:column;align-items:flex-end;gap:3px;flex-shrink:0">
                ${(()=>{ const v = cogVal(r)*qtyOf(r);
                   if(v>0) return `<span style="font-size:11px;font-weight:800;color:${g.color}" title="${qtyOf(r)>1?`${r.qord} units \u00d7 ${fmtMoney(cogVal(r))}`:'Cost of goods at risk'}">${fmtMoney(v)}${qtyOf(r)>1?` <span style="font-weight:600;color:var(--text3)">\u00d7${r.qord}</span>`:''}</span>`;
                   return `<span style="font-size:10px;font-weight:700;color:var(--c-amber)" title="No cost of goods on this record, so we cannot tell what it is worth">No COG set</span>`;
                 })()}
                ${extraBtn?`<button onclick="event.stopPropagation();${extraBtn.fn}" style="background:none;border:1px solid var(--border2);color:var(--text3);border-radius:6px;padding:3px 9px;font-size:10px;font-weight:600;cursor:pointer;white-space:nowrap" title="Hold this back and bring it round again later">\u23f1 ${extraBtn.label}</button>`:''}
                <button onclick="event.stopPropagation();navToCard('${r.id}')" style="background:var(--bg4);border:1px solid var(--border2);color:var(--text2);border-radius:6px;padding:3px 11px;font-size:10px;font-weight:700;cursor:pointer;transition:all .12s" onmouseover="this.style.borderColor='${g.color}';this.style.color='${g.color}'" onmouseout="this.style.borderColor='var(--border2)';this.style.color='var(--text2)'">View →</button>
              </div>
            </div>`;}).join('')}
          ${hasMore ? `<div style="padding:9px 15px;text-align:center;border-bottom:1px solid var(--border)">
            <button onclick="event.stopPropagation();expandAllGroup(${gi})" style="background:none;border:1px solid var(--border2);color:var(--text2);border-radius:7px;padding:5px 16px;font-size:11px;cursor:pointer;font-weight:700">Show ${g.items.length - g.maxShow} more ▾</button>
          </div>` : ''}
          ${!hasMore && g.maxShow && g.items.length > g.maxShow ? `<div style="padding:7px 15px;text-align:center;border-bottom:1px solid var(--border)">
            <button onclick="event.stopPropagation();collapseGroup(${gi})" class="lnkbtn" style="color:var(--text2)">Show less ▲</button>
          </div>` : ''}
        ` : ''}
      </div>`;
    }).join('');
  }

  let _expandedGroups = new Set(groups.map((_,i)=>i).filter(i=>!groups[i].collapsed));
  document.getElementById('overview-actions').innerHTML = renderGroups(_expandedGroups);

  window.toggleActionGroup = function(gi) {
    if (_expandedGroups.has(gi)) _expandedGroups.delete(gi);
    else _expandedGroups.add(gi);
    document.getElementById('overview-actions').innerHTML = renderGroups(_expandedGroups);
  };
  window.expandAllGroup = function(gi) {
    _expandedGroups.add(`all-${gi}`);
    document.getElementById('overview-actions').innerHTML = renderGroups(_expandedGroups);
  };
  window.collapseGroup = function(gi) {
    _expandedGroups.delete(`all-${gi}`);
    document.getElementById('overview-actions').innerHTML = renderGroups(_expandedGroups);
  };
  // ── RE-UPDATE SCHEDULE ────────────────────────────────────────────────
  // Unified urgency timeline: OVERDUE → DUE TODAY → upcoming days

  const reupAll = DB.filter(r=>r.reupdate&&!HIST_STATUSES.includes(r.status));
  const reOverdue = reupAll.filter(r=>r.reupdate<today).sort((a,b)=>a.reupdate.localeCompare(b.reupdate));
  const reToday   = reupAll.filter(r=>r.reupdate===today);
  const upcoming  = reupAll.filter(r=>r.reupdate>today).sort((a,b)=>a.reupdate.localeCompare(b.reupdate));
  const next7     = upcoming.filter(r=>Math.ceil((new Date(r.reupdate)-new Date())/86400000)<=7);

  const schedEl = document.getElementById('overview-reupdates');
  if (!schedEl) return;

  if (!reOverdue.length && !reToday.length && !upcoming.length) {
    schedEl.innerHTML = `<div style="padding:16px 14px;text-align:center;font-size:11px;color:var(--text3)">All caught up — no re-updates scheduled</div>`;
  } else {
    // Compact summary: 3 stat boxes + next 3 upcoming items only
    // Overdue detail is already in Sarah's action list — no need to repeat here
    let html = `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;border-bottom:1px solid var(--border)">
      <div onclick="REIMB_FILTER='overdue';setTimeout(()=>navTo('reimb'),0)" style="padding:10px 8px;text-align:center;border-right:1px solid var(--border);cursor:pointer;transition:background .12s" onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
        <div style="font-size:9.5px;color:var(--text2);font-weight:700;text-transform:uppercase;letter-spacing:.05em">Overdue</div>
        <div style="font-size:22px;font-weight:800;color:${reOverdue.length?'var(--red)':'var(--text3)'};line-height:1;margin-top:3px">${reOverdue.length}</div>
        ${reOverdue.length?`<div style="font-size:9.5px;color:var(--red);margin-top:2px">View →</div>`:''}
      </div>
      <div style="padding:10px 8px;text-align:center;border-right:1px solid var(--border)">
        <div style="font-size:9.5px;color:var(--text2);font-weight:700;text-transform:uppercase;letter-spacing:.05em">Today</div>
        <div style="font-size:22px;font-weight:800;color:${reToday.length?'var(--amber)':'var(--text3)'};line-height:1;margin-top:3px">${reToday.length}</div>
      </div>
      <div style="padding:10px 8px;text-align:center">
        <div style="font-size:9.5px;color:var(--text2);font-weight:700;text-transform:uppercase;letter-spacing:.05em">Next 7d</div>
        <div style="font-size:22px;font-weight:800;color:${next7.length?'var(--cyan)':'var(--text3)'};line-height:1;margin-top:3px">${next7.length}</div>
      </div>
    </div>`;

    // Next 3 upcoming only — compact rows
    const nextItems = [...reToday, ...upcoming].slice(0, 3);
    if (nextItems.length) {
      html += nextItems.map(r=>{
        const isToday = r.reupdate === today;
        const days = isToday ? 0 : Math.ceil((new Date(r.reupdate)-new Date())/86400000);
        const col = isToday?'var(--amber)':days<=3?'var(--amber)':days<=7?'var(--cyan)':'var(--text3)';
        return `<div onclick="navToCard('${r.id}')" style="padding:7px 12px;cursor:pointer;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--border);transition:background .1s" onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
          <div style="flex:1;min-width:0"><div style="font-size:11px;font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.name.length>32?r.name.slice(0,32)+'…':r.name}</div></div>
          <span style="font-size:9.5px;font-weight:700;color:${col};white-space:nowrap">${isToday?'Today':fmtDate(r.reupdate)}</span>
        </div>`;
      }).join('');
    }

    if (upcoming.length > 3) {
      html += `<div style="padding:7px 12px;text-align:center"><button onclick="REIMB_FILTER='overdue';setTimeout(()=>navTo('reimb'),0)" class="lnkbtn" style="color:var(--text2)">+${upcoming.length-3} more upcoming →</button></div>`;
    }
    schedEl.innerHTML = html;
  }

  // ── APPROACHING DEADLINES ─────────────────────────────────────────────
  const deadlines = DB.filter(r=>{const d=deadline60(r);return d!==null&&d>=0&&d<=14;})
    .sort((a,b)=>deadline60(a)-deadline60(b));
  if (deadlines.length) {
    const critCount = deadlines.filter(r=>deadline60(r)<=7).length;
    const totalAtRisk = deadlines.reduce((s,r)=>s+Number(r.cog||0),0);
    document.getElementById('overview-deadlines').innerHTML = `
      <!-- Mini warning strip -->
      ${critCount > 0 ? `
        <div style="padding:6px 12px;background:var(--red-bg);border-bottom:1px solid var(--red);display:flex;align-items:center;gap:8px">
          <span style="width:6px;height:6px;border-radius:50%;background:var(--red);box-shadow:0 0 6px var(--red);animation:pulse 2s infinite;flex-shrink:0"></span>
          <span style="font-size:10px;color:var(--red);font-weight:700">${critCount} critical · ${fmtMoney(totalAtRisk)} at risk</span>
        </div>` : ''}
      ${deadlines.map(r=>{
        const d=deadline60(r);
        const col = d<=3?'var(--red)':d<=7?'var(--red)':'var(--amber)';
        const colBg = d<=3?'var(--red-bg)':d<=7?'var(--red-bg)':'var(--amber-bg)';
        const urgencyText = d<=1?'TODAY':d<=3?`${d} days`:d<=7?`${d} days`:`${d} days`;
        const urgencyLabel = d<=3?'critical':d<=7?'closing':'soon';
        return `<div onclick="openDetail('${r.id}')" style="padding:9px 12px;border-bottom:1px solid var(--border);cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .12s" onmouseover="this.style.background='var(--bg4)'" onmouseout="this.style.background=''">
          <!-- Countdown badge -->
          <div style="width:36px;height:36px;border-radius:8px;background:${colBg};border:1.5px solid ${col};display:flex;flex-direction:column;align-items:center;justify-content:center;flex-shrink:0;line-height:1">
            <span style="font-size:13px;font-weight:800;color:${col};line-height:1">${d}</span>
            <span style="font-size:9.5px;color:${col};opacity:.8;margin-top:1px;font-weight:600">${d===1?'day':'days'}</span>
          </div>
          <div style="flex:1;min-width:0">
            <div style="font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.name.length>30?r.name.slice(0,30)+'…':r.name}</div>
            <div style="display:flex;gap:6px;margin-top:2px;align-items:center">
              <span style="font-size:9.5px;color:${col};font-weight:700;text-transform:uppercase;letter-spacing:.04em">${urgencyLabel}</span>
              ${r.cog>0?`<span style="font-size:9.5px;color:var(--text2)">·</span><span style="font-size:9.5px;color:var(--amber);font-weight:600">${fmtMoney(r.cog)}</span>`:''}
            </div>
          </div>
          <svg viewBox="0 0 16 16" fill="none" style="width:11px;height:11px;color:var(--text3);flex-shrink:0"><path d="M6 3l5 5-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </div>`;
      }).join('')}`;
  } else {
    document.getElementById('overview-deadlines').innerHTML = `<div style="padding:24px 14px;font-size:11px;color:var(--text3);text-align:center">
      <svg viewBox="0 0 24 24" fill="none" style="width:24px;height:24px;color:var(--green);opacity:.7;margin-bottom:6px"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.5"/><path d="M8 12l3 3 5-6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <div style="font-weight:600;color:var(--green)">No urgent deadlines</div>
      <div style="margin-top:2px">All within safe window</div>
    </div>`;
  }

  // ── PIPELINE FUNNEL ────────────────────────────────────────────────────
  const pipelineStages = [
    {label:'In Transit',      count:inTransit.length,  col:'var(--text3)',  key:'transit'},
    {label:'Arrived',         count:arrived.length,    col:'var(--amber)',  key:'arrived'},
    {label:'Checked In',      count:checkedin.length,  col:'var(--purple)', key:'nocase'},
    {label:'MSC Submitted',   count:DB.filter(r=>r.status==='mscsubmit'||r.status==='mscreview').length, col:'var(--cyan)',   fn:"REIMB_FILTER='mscreview';setTimeout(()=>navTo('reimb'),0)"},
    {label:'MSC Approved',    count:DB.filter(r=>r.status==='mscapproved'||r.status==='mscreduced').length, col:'var(--green)', fn:"REIMB_FILTER='mscapproved';setTimeout(()=>navTo('reimb'),0)"},
    {label:'Case Open',       count:DB.filter(r=>r.status==='caseopen').length, col:'var(--blue)', fn:"REIMB_FILTER='caseopen';setTimeout(()=>navTo('reimb'),0)"},
    {label:'Reimb Pending',   count:DB.filter(r=>r.status==='reimbpending').length, col:'var(--cyan)', fn:"REIMB_FILTER='reimbpending';setTimeout(()=>navTo('reimb'),0)"},
  ];
  const pipelineTotal = pipelineStages.reduce((s,p)=>s+p.count,0);
  const maxStage = Math.max(...pipelineStages.map(s=>s.count), 1);
  const funnelEl = document.getElementById('overview-funnel');
  if (funnelEl) funnelEl.innerHTML = `
    <!-- Total summary at top -->
    <div style="padding:8px 12px;background:var(--bg3);border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between">
      <div>
        <div style="font-size:9.5px;color:var(--text2);font-weight:600;text-transform:uppercase;letter-spacing:.05em">Total in Pipeline</div>
        <div style="font-size:14px;font-weight:800;color:var(--text);line-height:1;margin-top:2px">${pipelineTotal}</div>
      </div>
      <div style="text-align:right">
        <div style="font-size:9.5px;color:var(--text2);font-weight:600;text-transform:uppercase;letter-spacing:.05em">Stages</div>
        <div style="font-size:11px;font-weight:600;color:var(--text2);margin-top:2px">${pipelineStages.filter(s=>s.count>0).length} of ${pipelineStages.length} active</div>
      </div>
    </div>
    ${pipelineStages.map((s,i)=>{
      const pct = (s.count/maxStage)*100;
      const pctTotal = pipelineTotal>0 ? Math.round((s.count/pipelineTotal)*100) : 0;
      const clickFn = s.fn || (s.key?`showTileDrill('${s.key}')`:'');
      const isLast = i === pipelineStages.length - 1;
      return `<div onclick="${clickFn}" style="padding:8px 12px;border-bottom:${isLast?'none':'1px solid var(--border)'};cursor:${clickFn?'pointer':'default'};transition:all .12s;position:relative" onmouseover="this.style.background='var(--bg4)';this.style.paddingLeft='15px'" onmouseout="this.style.background='';this.style.paddingLeft='12px'">
        <!-- Step number + label + count -->
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
          <div style="width:16px;height:16px;border-radius:50%;background:${s.count>0?withAlpha(s.col,'33'):'var(--bg4)'};border:1px solid ${s.count>0?s.col:'var(--border2)'};display:flex;align-items:center;justify-content:center;flex-shrink:0">
            <span style="font-size:9.5px;font-weight:700;color:${s.count>0?s.col:'var(--text3)'};line-height:1">${i+1}</span>
          </div>
          <span style="font-size:11px;color:${s.count>0?'var(--text)':'var(--text3)'};font-weight:${s.count>0?'600':'500'};flex:1">${s.label}</span>
          ${pctTotal>0?`<span style="font-size:9.5px;color:var(--text2);font-weight:600">${pctTotal}%</span>`:''}
          <span style="font-size:13px;font-weight:800;color:${s.count>0?s.col:'var(--text3)'};min-width:18px;text-align:right">${s.count}</span>
        </div>
        <!-- Progress bar -->
        <div style="background:var(--bg5);border-radius:2px;height:3px;overflow:hidden;margin-left:24px">
          <div style="background:${s.count>0?'linear-gradient(90deg,'+s.col+','+withAlpha(s.col,'aa')+')':'var(--border2)'};width:${pct}%;height:100%;border-radius:2px;transition:width .5s"></div>
        </div>
      </div>`;
    }).join('')}`;

  // ── QUICK STATS — segmented, with more useful data ──────────────────────
  const mscDenied  = DB.filter(r=>r.status==='mscdenied').length;
  const writeoff   = DB.filter(r=>r.status==='writeoff').length;
  const reimbursedTotal = reimbursedRecs.length;
  // This week's recoveries
  const weekStart = new Date(); weekStart.setDate(weekStart.getDate() - 7); weekStart.setHours(0,0,0,0);
  const weekRecs = reimbursedRecs.filter(r=>getReimbDate(r)&&new Date(getReimbDate(r))>=weekStart);
  const weekRecov = weekRecs.reduce((s,r)=>s+Number(r.ramt||0),0);
  // Avg days from arrival to reimbursement (only completed)
  const completedWithDates = reimbursedRecs.filter(r=>r.darr&&getReimbDate(r));
  const avgDays = completedWithDates.length>0
    ? Math.round(completedWithDates.reduce((s,r)=>s+(new Date(getReimbDate(r))-new Date(r.darr))/86400000,0)/completedWithDates.length)
    : null;
  // Active COG at risk
  const activeCog = totalActive.reduce((s,r)=>s+Number(r.cog||0),0);

  const qsEl = document.getElementById('overview-quickstats');
  if (qsEl) qsEl.innerHTML = `
    <!-- This week section -->
    <div style="padding:9px 12px;background:var(--bg3);border-bottom:1px solid var(--border)">
      <div style="font-size:9.5px;font-weight:700;color:var(--green);text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px">This Week</div>
      <div style="display:flex;align-items:baseline;justify-content:space-between">
        <div>
          <div style="font-size:16px;font-weight:800;color:var(--green);line-height:1">${fmtMoney(weekRecov)}</div>
          <div style="font-size:9.5px;color:var(--text2);margin-top:2px">${weekRecs.length} reimbursement${weekRecs.length!==1?'s':''}</div>
        </div>
        ${avgDays!==null?`<div style="text-align:right">
          <div style="font-size:13px;font-weight:700;color:var(--text2);line-height:1">~${avgDays}d</div>
          <div style="font-size:9.5px;color:var(--text2);margin-top:2px">avg cycle time</div>
        </div>`:''}
      </div>
    </div>

    <!-- COG at risk -->
    <div onclick="navTo('active')" style="padding:8px 12px;border-bottom:1px solid var(--border);cursor:pointer;display:flex;align-items:center;justify-content:space-between;transition:background .12s" onmouseover="this.style.background='var(--bg4)'" onmouseout="this.style.background=''">
      <div>
        <div style="font-size:11px;color:var(--text2);font-weight:500">COG at Risk</div>
        <div style="font-size:9.5px;color:var(--text2);margin-top:1px">${totalActive.length} active items</div>
      </div>
      <span style="font-size:13px;font-weight:800;color:var(--amber)">${fmtMoney(activeCog)}</span>
    </div>

    <!-- Outcomes section -->
    <div style="padding:8px 12px 4px;font-size:9.5px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;border-bottom:1px solid var(--border);background:var(--bg3)">Outcomes</div>
    ${[
      {label:'Reimbursed',  val:reimbursedTotal, col:'var(--green)',   fn:"navTo('hist')"},
      {label:'MSC Denied',  val:mscDenied,       col:'var(--red)',     fn:"REIMB_FILTER='mscdenied';setTimeout(()=>navTo('reimb'),0)"},
      {label:'Write-offs',  val:writeoff,        col:'var(--text3)',   fn:"navTo('hist')"},
    ].map(q=>`
      <div onclick="${q.fn}" style="padding:6px 12px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;cursor:pointer;transition:background .12s" onmouseover="this.style.background='var(--bg4)'" onmouseout="this.style.background=''">
        <span style="font-size:11px;color:var(--text2)">${q.label}</span>
        <span style="font-size:12px;font-weight:700;color:${q.val>0?q.col:'var(--text3)'}">${q.val}</span>
      </div>`).join('')}
  `;
}
  const today = new Date().toISOString().split('T')[0];
  const nowMs = new Date().setHours(0,0,0,0);

  // Counts
  const inTransit   = DB.filter(r=>r.status==='transit');
  const arrived     = DB.filter(r=>r.status==='arrived');
  const checkedin   = DB.filter(r=>r.status==='checkdiscord');
  const inReimb     = DB.filter(r=>REIMB_STATUSES.includes(r.status));
  const REUPDATE_NOT_NEEDED = ["mscapproved","mscreduced","caseopen","reimbpending","escalated","mdsent"];
  // An MSC update is due when the stored re-update date has passed, OR when the
  // 30-day rule says the wait is over — so a blank/stale reupdate can never hide one.
  const _reuDue = r => {
    if (HIST_STATUSES.includes(r.status) || REUPDATE_NOT_NEEDED.includes(r.status)) return false;
    if (r.reupdate && r.reupdate < today) return true;
    const w = mscWaitState(r);
    return !!(w && w.ready && r.status === 'mscdenied');
  };
  const overdueReu  = DB.filter(_reuDue);
  const needsDoc    = DB.filter(r=>r.status==='mscneedsdoc');
  const approaching = DB.filter(r=>{const d=deadline60(r);return d!==null&&d>=0&&d<=14;});
  const totalActive = DB.filter(r=>!HIST_STATUSES.includes(r.status));
  const noCaseYet   = DB.filter(r=>r.status==='checkdiscord'&&!(r.cases&&r.cases.length));

  // Financials — use dreim||darr||dsub as the reimbursed date (dreim often blank)
  const mtdStart = new Date(); mtdStart.setDate(1); mtdStart.setHours(0,0,0,0);
  const cogAtRisk  = totalActive.reduce((s,r)=>s+Number(r.cog||0),0);
  const recovered  = DB.filter(r=>HIST_STATUSES.includes(r.status)).reduce((s,r)=>s+Number(r.ramt||0),0);
  const getReimbDate = r => r.dreim || r.darr || r.dsub || '';
  const mtdRecs    = DB.filter(r=>HIST_STATUSES.includes(r.status)&&getReimbDate(r)&&new Date(getReimbDate(r))>=mtdStart);
  const mtdRecov   = mtdRecs.reduce((s,r)=>s+Number(r.ramt||0),0);
  const mtdCog     = mtdRecs.reduce((s,r)=>s+Number(r.cog||0),0);
  const pct = cogAtRisk > 0 ? Math.min(100, Math.round((recovered/cogAtRisk)*100)) : 0;

  document.getElementById('overview-financials').innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:20px">
      <div class="fin-tile">
        <div class="fin-label">COG at Risk</div>
        <div class="fin-val" style="color:var(--amber)">${fmtMoney(cogAtRisk)}</div>
        <div class="fin-sub">All open removals</div>
      </div>
      <div class="fin-tile">
        <div class="fin-label">Total Recovered</div>
        <div class="fin-val" style="color:var(--green)">${fmtMoney(recovered)}</div>
        <div class="fin-sub">All time reimbursed</div>
      </div>
      <div class="fin-tile">
        <div class="fin-label">MTD Recovered</div>
        <div class="fin-val" style="color:var(--blue)">${fmtMoney(mtdRecov)}</div>
        <div class="fin-sub">of ${fmtMoney(mtdCog)} COG this month${mtdRecs.length?` (${mtdRecs.length} items)`:''}</div>
      </div>
      <div class="fin-tile">
        <div class="fin-label">Recovery Rate</div>
        <div class="fin-val" style="color:${pct>=80?'var(--green)':pct>=50?'var(--amber)':'var(--red)'}">${pct}%</div>
        <div class="fin-sub" style="margin-top:6px">
          <div style="background:var(--bg5);border-radius:4px;height:6px;overflow:hidden">
            <div style="background:${pct>=80?'var(--green)':pct>=50?'var(--amber)':'var(--red)'};width:${pct}%;height:100%;border-radius:4px;transition:width .4s"></div>
          </div>
        </div>
      </div>
    </div>`;

// TILE DRILL-DOWN --
function showTileDrill(key) {
  const today = new Date().toISOString().split('T')[0];
  let items = [], title = '', subtitle = '';

  // Helper: days since a record's status changed
  const daysSinceStatus = (r) => {
    if (!r.status_changed_at) return null;
    return Math.floor((new Date()-new Date(r.status_changed_at))/86400000);
  };
  // Helper: days overdue based on reupdate field
  const daysOverdue = (r) => {
    if (!r.reupdate) return null;
    const ms = (new Date().setHours(0,0,0,0) - new Date(r.reupdate).setHours(0,0,0,0));
    return Math.ceil(ms/86400000);
  };

  if (key==='checkdiscord') { REIMB_FILTER='checkdiscord'; setTimeout(()=>navTo('reimb'),0); return; }
  if (key==='overdue') {
    items = DB.filter(r=>r.reupdate&&r.reupdate<today&&!HIST_STATUSES.includes(r.status))
      .sort((a,b)=>new Date(a.reupdate)-new Date(b.reupdate));
    title='Overdue Re-updates';
    subtitle='Sorted by most overdue first — submit MSC re-update now';
  }
  else if (key==='checkmsc') {
    // Only items where MSC has been in review/submit for 5+ days (actually ready to check)
    items = DB.filter(r=>(r.status==='mscreview'||r.status==='mscsubmit')&&r.status_changed_at&&daysSinceStatus(r)>=5)
      .sort((a,b)=>(daysSinceStatus(b)||0)-(daysSinceStatus(a)||0));
    title='MSC Results Ready to Check';
    subtitle='In review for 5+ days — check Amazon for outcome';
  }
  else if (key==='checkreimb') {
    // Only items where reimbursement has been pending 5+ days
    items = DB.filter(r=>r.status==='reimbpending'&&r.status_changed_at&&daysSinceStatus(r)>=5)
      .sort((a,b)=>(daysSinceStatus(b)||0)-(daysSinceStatus(a)||0));
    title='Reimbursements to Verify';
    subtitle='Pending 5+ days — check the funds have hit Amazon';
  }
  else if (key==='needsdoc')   { items=DB.filter(r=>r.status==='mscneedsdoc');                                                  title='Needs Document'; subtitle='Upload invoice or supporting doc to unblock the claim'; }
  else if (key==='transit')    { items=DB.filter(r=>r.status==='transit');                                                      title='In Transit';     subtitle='On the way back to BDL'; }
  else if (key==='arrived')    { items=DB.filter(r=>r.status==='arrived');                                                      title='Arrived at BDL'; subtitle='Awaiting check-in'; }
  else if (key==='reimb')      { items=DB.filter(r=>REIMB_STATUSES.includes(r.status));                                             title='Active Cases';   subtitle='Currently in the reimbursement pipeline'; }
  else if (key==='nodiscord' || key==='nocase') { items=DB.filter(r=>r.status==='checkdiscord'&&!(r.cases&&r.cases.length));    title='Needs Discord / Case Check'; subtitle='Checked in but no case opened yet'; }
  else if (key==='deadline')   { items=DB.filter(r=>{const d=deadline60(r);return d!==null&&d>=0&&d<=14;}).sort((a,b)=>deadline60(a)-deadline60(b)); title='Deadlines Within 14 Days'; subtitle='60-day reimbursement window closing soon'; }
  else if (key==='expired')    { items=DB.filter(r=>claimExpired(r));                                                             title='Expired Claims'; subtitle='60-day Amazon window may have passed — escalate immediately'; }
  else if (key==='all')        { items=DB.filter(r=>!HIST_STATUSES.includes(r.status));                                         title='All Active Removals'; subtitle=''; }

  if (!items.length) { showToast(`No items in: ${title}`); return; }

  let existing = document.getElementById('tile-drill-overlay');
  if (existing) existing.remove();

  // Decide which date/age column to show based on key
  const getRightInfo = (r) => {
    if (key==='overdue') {
      const d=daysOverdue(r);
      const risk = claimRiskBadge(r);
      return `<div style="text-align:right"><span style="font-size:11px;font-weight:700;color:${d>=14?'var(--red)':d>=7?'var(--amber)':'var(--text2)'}">${d}d overdue</span>${risk?`<div style="margin-top:3px">${risk}</div>`:''}<div style="font-size:10px;color:var(--text3)">${fmtDate(r.reupdate)}</div></div>`;
    }
    if (key==='checkmsc'||key==='checkreimb') {
      const d=daysSinceStatus(r);
      return `<span style="font-size:11px;font-weight:700;color:var(--amber)">${d}d in status</span><div style="font-size:10px;color:var(--text3)">since ${fmtDate(r.status_changed_at?r.status_changed_at.split('T')[0]:'')}</div>`;
    }
    if (key==='deadline') {
      const d=deadline60(r);
      return `<span style="font-size:14px;font-weight:800;color:${d<=7?'var(--red)':'var(--amber)'}">${d}d left</span><div style="font-size:10px;color:var(--text3)">60d window</div>`;
    }
    return `<span style="font-size:10px;color:var(--text3)">${fmtDate(r.darr||r.dsub||'')}</span>`;
  };

  const overlay = document.createElement('div');
  overlay.id = 'tile-drill-overlay';
  overlay.className = 'overlay';
  overlay.style.zIndex = '3000';
  overlay.innerHTML = `
    <div style="background:var(--bg2);border:1px solid var(--border2);border-radius:12px;max-width:680px;width:92%;max-height:80vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.5)">
      <div style="padding:14px 18px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between">
        <div>
          <div style="font-size:14px;font-weight:700;color:var(--text)">${title} <span style="font-size:11px;font-weight:600;color:var(--text3);margin-left:4px">${items.length}</span></div>
          ${subtitle?`<div style="font-size:11px;color:var(--text3);margin-top:2px">${subtitle}</div>`:''}
        </div>
        <button onclick="document.getElementById('tile-drill-overlay').remove()" style="background:var(--bg4);border:1px solid var(--border2);color:var(--text2);border-radius:6px;padding:4px 10px;font-size:11px;cursor:pointer;font-weight:600">✕ Close</button>
      </div>
      <div style="flex:1;overflow-y:auto">
        ${items.map(r=>`
          <div onclick="document.getElementById('tile-drill-overlay').remove();openDetail('${r.id}')" style="padding:10px 18px;border-bottom:1px solid var(--border);cursor:pointer;display:flex;align-items:center;gap:12px;transition:background .12s" onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
            <div style="flex:1;min-width:0">
              <div style="font-size:12px;font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.name||'(no name)'}</div>
              <div style="font-size:10px;color:var(--text3);margin-top:2px">${r.asin||''} ${r.cog>0?`· COG <span style="color:var(--amber);font-weight:600">${fmtMoney(r.cog)}</span>`:''}</div>
            </div>
            <div style="text-align:right;flex-shrink:0">${getRightInfo(r)}</div>
            <svg viewBox="0 0 16 16" fill="none" style="width:12px;height:12px;color:var(--text3);flex-shrink:0"><path d="M6 3l5 5-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          </div>`).join('')}
      </div>
      <div style="padding:10px 18px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:8px">
        <button onclick="document.getElementById('tile-drill-overlay').remove();${key==='overdue'?"REIMB_FILTER='overdue';setTimeout(()=>navTo('reimb'),0)":key==='checkmsc'?"REIMB_FILTER='mscreview';setTimeout(()=>navTo('reimb'),0)":key==='checkreimb'?"REIMB_FILTER='reimbpending';setTimeout(()=>navTo('reimb'),0)":key==='needsdoc'?"REIMB_FILTER='mscneedsdoc';setTimeout(()=>navTo('reimb'),0)":key==='deadline'?"navTo('active')":key==='transit'||key==='arrived'?"navTo('active')":"navTo('reimb')"}"
          style="background:var(--blue-bg);border:1px solid var(--blue);color:var(--blue);border-radius:6px;padding:6px 14px;font-size:11px;cursor:pointer;font-weight:700">Open full list →</button>
      </div>
    </div>`;
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  document.body.appendChild(overlay);
}


