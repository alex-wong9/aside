// aside dev/seed.js — demo data seeder
// Self-disables in production (Web Store) builds; safe to ship in bundle.

(function () {
  // Production guard — do nothing if installed from the Web Store
  if ('update_url' in chrome.runtime.getManifest()) return;

  // ── Helpers ──────────────────────────────────────────────────────────────

  const ymd = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // ── seedDemoHistory ───────────────────────────────────────────────────────

  async function seedDemoHistory(from, to) {
    if (from === undefined) from = '2026-11-01';
    if (to   === undefined) to   = ymd(new Date());
    // each day's plan adds up to 240 min (4h); cycles through these
    const PLANS = [[90, 60, 45, 45], [60, 60, 45, 25, 25, 25], [120, 45, 25, 25, 25], [45, 45, 45, 45, 60], [90, 90, 60]];
    const SITES = { 'instagram.com': [3, 7], 'youtube.com': [2, 5], 'linkedin.com': [1, 3], 'reddit.com': [1, 4], 'pinterest.com': [0, 2] };
    const rnd = (i, s) => { const x = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453; return x - Math.floor(x); }; // repeatable
    const history = {};
    const day = new Date(from + 'T00:00:00'), end = new Date(to + 'T00:00:00');
    for (let i = 0; day <= end; i++, day.setDate(day.getDate() + 1)) {
      let t = new Date(day); t.setHours(9, 0, 0, 0);
      const sessions = PLANS[i % PLANS.length].map((m, j) => {
        const s = { start: t.getTime(), minutes: m, completed: true };
        t = new Date(t.getTime() + (m + 15 + Math.round(rnd(i, j) * 30)) * 60000);   // session + break
        return s;
      });
      const attempts = {};
      Object.entries(SITES).forEach(([d, [lo, hi]], k) => {
        const n = lo + Math.floor(rnd(i, k + 10) * (hi - lo + 1));
        if (n) attempts[d] = n;
      });
      history[ymd(day)] = { attempts, sessions };
    }
    await chrome.storage.local.set({ history, bestStreak: 0 });
    return Object.keys(history).length;
  }

  // ── clearDemoHistory ──────────────────────────────────────────────────────

  async function clearDemoHistory() {
    await chrome.storage.local.remove(['history', 'bestStreak']);
  }

  // Expose for console use
  window.seedDemoHistory = seedDemoHistory;
  window.clearDemoHistory = clearDemoHistory;

  // ── Auto-run based on ?seed= param ─────────────────────────────────────────

  (async function () {
    const param = new URLSearchParams(location.search).get('seed');
    if (!param) return;

    if (param === '1') {
      // Back up real history before overwriting
      const { history } = await chrome.storage.local.get('history');
      if (history && Object.keys(history).length > 0) {
        await chrome.storage.local.set({ historyBackup: history });
      }
      const days = await seedDemoHistory();
      console.log('aside dev: seeded ' + days + ' days of demo history');
      location.replace(chrome.runtime.getURL('wrapped.html') + '?period=week');

    } else if (param === 'clear') {
      const { historyBackup } = await chrome.storage.local.get('historyBackup');
      if (historyBackup) {
        await chrome.storage.local.set({ history: historyBackup });
        await chrome.storage.local.remove('historyBackup');
        console.log('aside dev: restored history backup');
      } else {
        await clearDemoHistory();
        console.log('aside dev: cleared demo history');
      }
      location.replace(chrome.runtime.getURL('wrapped.html') + '?period=week');
    }
  }());

}());
