// THEME --
function toggleTheme() {
  const isLight = document.body.classList.toggle('light-mode');
  localStorage.setItem('bdl-theme', isLight ? 'light' : 'dark');
  updateThemeToggle(isLight);
}
function updateThemeToggle(isLight) {
  const icon = document.getElementById('theme-icon');
  const label = document.getElementById('theme-label');
  if (!icon) return;
  if (isLight) {
    icon.textContent = '☀️';
    if (label) label.textContent = 'Light mode';
  } else {
    icon.textContent = '🌙';
    if (label) label.textContent = 'Dark mode';
  }
}
// Apply saved theme immediately
(function() {
  const saved = localStorage.getItem('bdl-theme');
  if (saved === 'light') {
    document.body.classList.add('light-mode');
    // update toggle after DOM ready
    document.addEventListener('DOMContentLoaded', () => updateThemeToggle(true));
  }
})();
function toggleSidebar() {
  const sb = document.getElementById('sidebar');
  const collapsed = sb.classList.toggle('collapsed');
  const btn = sb.querySelector('.sidebar-toggle');
  btn.textContent = collapsed ? '›' : '‹';
  localStorage.setItem('sb-collapsed', collapsed ? '1' : '0');
}

// ── PERSISTENT TOPBAR CLOCK (UK time) ────────────────────────────────
// Updates every 15 seconds, runs across all pages
// The window never scrolls here: .shell is height:100vh/overflow:hidden and
// .main is overflow:hidden, so <div class="content"> is the only scroller and
// window.scrollTo(0,0) does nothing at all.
function scrollPageTop() {
  const c = document.querySelector('.content');
  if (c) c.scrollTo({top:0, behavior:'smooth'});
  const t = document.querySelector('#page-active .tbl-scroll');
  if (t) t.scrollTo({top:0, behavior:'smooth'});
}

function tickTopbarClock() {
  const tEl = document.getElementById('tb-clock-time');
  const dEl = document.getElementById('tb-clock-day');
  const dtEl = document.getElementById('tb-clock-date');
  if (!tEl || !dEl || !dtEl) return;
  const n = new Date();
  tEl.textContent = n.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/London',hour12:false});
  dEl.textContent = n.toLocaleDateString('en-GB',{weekday:'short',timeZone:'Europe/London'});
  dtEl.textContent = n.toLocaleDateString('en-GB',{day:'2-digit',month:'2-digit',timeZone:'Europe/London'});
}
tickTopbarClock();
document.addEventListener('DOMContentLoaded', tickTopbarClock);
if (window._topbarClockInterval) clearInterval(window._topbarClockInterval);
window._topbarClockInterval = setInterval(tickTopbarClock, 15000);

