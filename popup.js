// aside — popup script

// ═══ Helpers ══════════════════════════════════════════════════════════════

function extractDomain(raw) {
  let url = raw.trim();
  if (!url) return null;
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  try {
    return new URL(url).hostname.replace(/^www\./, '') || null;
  } catch {
    return url.replace(/^https?:\/\//i, '').replace(/^www\./, '').split(/[/?#]/)[0] || null;
  }
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function escHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function faviconUrl(pageUrl, size = 32) {
  const u = new URL(chrome.runtime.getURL('/_favicon/'));
  u.searchParams.set('pageUrl', pageUrl);
  u.searchParams.set('size', String(size));
  return u.toString();
}

// Return the URL of an open tab whose hostname matches domain (exact first, then subdomain).
// Skips chrome:// and chrome-extension:// tabs.
function findTabUrlSync(tabs, domain) {
  const clean = t => {
    if (!t.url || t.url.startsWith('chrome')) return null;
    try { return new URL(t.url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
  };
  const exact = tabs.find(t => clean(t) === domain);
  if (exact) return exact.url;
  // subdomain match: domain=google.com matches docs.google.com
  const sub = tabs.find(t => { const h = clean(t); return h && h.endsWith('.' + domain); });
  return sub?.url || null;
}

// Resolve the best page URL to use for Chrome's favicon cache.
// Priority: (1) open tab for domain, (2) full URL the user typed/pasted, (3) bare https://domain.
async function resolvePageUrl(raw, domain) {
  const tabs = await chrome.tabs.query({}).catch(() => []);
  const tabUrl = findTabUrlSync(tabs, domain);
  if (tabUrl) return tabUrl;
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try { return new URL(trimmed).href; } catch {}
  }
  return 'https://' + domain;
}

// Back-fill pageUrl for cards saved before this feature.
// Runs once on popup open; re-renders if anything changes.
async function enrichFaviconUrls() {
  const needsUpdate = state.sites.filter(s => !s.pageUrl);
  if (needsUpdate.length === 0) return;
  const tabs = await chrome.tabs.query({}).catch(() => []);
  for (const site of needsUpdate) {
    site.pageUrl = findTabUrlSync(tabs, site.domain) || 'https://' + site.domain;
  }
  await chrome.storage.sync.set({ sites: state.sites });
  render();
}

// ── Site icon badge: 2-letter abbreviation (used as fav fallback) ─
const SITE_ABBR = {
  'linkedin.com': 'in', 'instagram.com': 'ig', 'youtube.com': 'yt',
  'reddit.com': 'r/', 'facebook.com': 'fb', 'twitter.com': 'x',
  'x.com': 'x', 'tiktok.com': 'tk', 'netflix.com': 'nf',
  'twitch.tv': 'tv', 'pinterest.com': 'pt', 'snapchat.com': 'sc',
};

function siteAbbr(domain) {
  if (SITE_ABBR[domain]) return SITE_ABBR[domain];
  const parts = domain.replace(/\.(com|org|net|io|co|app|gov|edu)$/, '').split('.');
  const word = parts[parts.length - 1];
  return word.slice(0, 2).toUpperCase();
}

const CARD_COLORS = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5'];
function cardColor(idx) { return CARD_COLORS[idx % CARD_COLORS.length]; }

// ═══ Theme ════════════════════════════════════════════════════════════════

function isDark() {
  return document.documentElement.classList.contains('dark');
}

function applyTheme() {
  const dark = isDark();
  const btn  = document.getElementById('theme-btn');
  btn.textContent = dark ? '☀︎' : '☾';
  btn.title       = dark ? 'Switch to light mode' : 'Switch to dark mode';
}

// ═══ State ════════════════════════════════════════════════════════════════

let state = {
  sites: [],
  globalEnabled: true,
  schedule: { enabled: false, start: '09:00', end: '17:00' },
  presets: { linkedinFeed: false, youtubeShorts: false }
};

async function loadState() {
  const d = await chrome.storage.sync.get(['sites', 'globalEnabled', 'schedule', 'presets']);
  if (d.sites         !== undefined) state.sites         = d.sites;
  if (d.globalEnabled !== undefined) state.globalEnabled = d.globalEnabled;
  if (d.schedule      !== undefined) state.schedule      = { ...state.schedule, ...d.schedule };
  if (d.presets       !== undefined) state.presets       = { ...state.presets, ...d.presets };
}

function saveState() {
  return chrome.storage.sync.set(state).then(() => {
    chrome.runtime.sendMessage({ type: 'REFRESH_RULES' }).catch(() => {});
  });
}

// ═══ Render ═══════════════════════════════════════════════════════════════

function render() {
  const listEl = document.getElementById('site-list');
  if (state.sites.length === 0) {
    listEl.innerHTML = `<div class="empty-state">No sites blocked yet.<br>Add a URL above to get started.</div>`;
  } else {
    listEl.innerHTML = state.sites.map((s, idx) => `
      <div class="site-card ${cardColor(idx)} ${s.enabled ? 'on' : 'off'}" data-id="${s.id}">
        <div class="site-card-top">
          <span class="fav">
            <img src="${faviconUrl(s.pageUrl || 'https://' + s.domain, 32)}" alt="" width="18" height="18">
            <span class="fav-initial" style="display:none">${escHtml(siteAbbr(s.domain))}</span>
          </span>
          <span class="site-domain-name">${escHtml(s.domain)}</span>
        </div>
        <div class="site-card-bottom">
          <span class="site-status">${s.enabled ? 'blocked' : 'paused'}</span>
          <label class="toggle" title="Toggle ${escHtml(s.domain)}">
            <input type="checkbox" class="site-toggle" data-id="${s.id}" ${s.enabled ? 'checked' : ''} />
            <span class="slider"></span>
          </label>
        </div>
        <button class="remove-btn" data-id="${s.id}" aria-label="Remove ${escHtml(s.domain)}">remove</button>
      </div>`).join('');

    listEl.querySelectorAll('.site-toggle').forEach(el =>
      el.addEventListener('change', e => {
        const site = state.sites.find(s => s.id === e.target.dataset.id);
        if (site) { site.enabled = e.target.checked; saveState(); render(); }
      })
    );

    listEl.querySelectorAll('.remove-btn').forEach(el =>
      el.addEventListener('click', e => {
        const id = e.currentTarget.dataset.id;
        state.sites = state.sites.filter(s => s.id !== id);
        saveState(); render();
      })
    );

    listEl.querySelectorAll('.fav img').forEach(img =>
      img.addEventListener('error', function() {
        this.style.display = 'none';
        if (this.nextElementSibling) this.nextElementSibling.style.display = '';
      })
    );
  }

  document.getElementById('schedule-toggle').checked = state.schedule.enabled;
  document.getElementById('schedule-times').classList.toggle('open', state.schedule.enabled);
  document.getElementById('schedule-start').value = state.schedule.start;
  document.getElementById('schedule-end').value   = state.schedule.end;
}

// ═══ Add site ═════════════════════════════════════════════════════════════

async function addSite(raw) {
  const domain = extractDomain(raw);
  if (!domain) return;

  if (state.sites.some(s => s.domain === domain)) {
    const inp = document.getElementById('url-input');
    inp.value = 'Already in list';
    inp.style.color = 'var(--red)';
    setTimeout(() => { inp.value = ''; inp.style.color = ''; }, 1300);
    return;
  }

  // Capture page URL before the blocking redirect fires for any open tab
  const pageUrl = await resolvePageUrl(raw, domain);
  state.sites.push({ id: uid(), domain, enabled: true, pageUrl });
  saveState(); render();
  document.getElementById('url-input').value = '';
}

// ═══ Wrapped ticket ═══════════════════════════════════════════════════════

function _lastWeekMondayStr(now) {
  const d = new Date(now); d.setHours(0,0,0,0);
  const dow = d.getDay();
  d.setDate(d.getDate() - (dow === 0 ? 6 : dow - 1) - 7);
  return d.toISOString().slice(0,10);
}
function _lastMonthKey(now) {
  return new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0,7);
}

async function checkWrapped() {
  const now = new Date();
  const { wrappedViewed = {} } = await chrome.storage.local.get('wrappedViewed');

  const weekKey  = _lastWeekMondayStr(now);
  const monthKey = _lastMonthKey(now);
  const dow = now.getDay(); // 0=Sun

  let period = null;
  // Month always available (last calendar month has ended); week only from Monday
  if (wrappedViewed.month !== monthKey) {
    period = 'month';
  } else if (dow >= 1 && wrappedViewed.week !== weekKey) {
    period = 'week';
  }
  if (!period) return;

  const label = period === 'week' ? 'your week is dug up!' : 'your month is dug up!';
  const ticket = document.createElement('div');
  ticket.className = 'wrapped-ticket';
  ticket.innerHTML = `<span class="wt-label">${label}</span><span class="wt-link">see your wrapped →</span>`;
  ticket.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL(`wrapped.html?period=${period}`) });
  });
  const listEl = document.getElementById('site-list');
  listEl.parentNode.insertBefore(ticket, listEl);
}

// ═══ Tab switching ════════════════════════════════════════════════════════

function switchTab(tab) {
  document.querySelectorAll('.tab').forEach(t =>
    t.classList.toggle('active', t.dataset.tab === tab)
  );
  document.querySelectorAll('.panel').forEach(p =>
    p.classList.toggle('hidden', p.id !== `panel-${tab}`)
  );
}

// ═══ Chime ════════════════════════════════════════════════════════════════

function playChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [
      { freq: 440.0, t: 0.00, dur: 2.2 },
      { freq: 554.4, t: 0.18, dur: 2.2 },
      { freq: 659.3, t: 0.36, dur: 2.5 },
      { freq: 880.0, t: 0.60, dur: 3.0 },
    ].forEach(({ freq, t, dur }) => {
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();
      const when = ctx.currentTime + t;
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, when);
      gain.gain.linearRampToValueAtTime(0.16, when + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(when);
      osc.stop(when + dur + 0.05);
    });
  } catch (e) {
    console.warn('aside: could not play chime', e);
  }
}

// ═══ Timer ════════════════════════════════════════════════════════════════

let timerMins = 25;
let timerLeft = 25 * 60;   // seconds remaining
let timerInterval = null;

// ── Render clock digits ───────────────────────────────────────
function renderClock(secs) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  const hasHundreds = m >= 100;

  const hEl = document.getElementById('d-min-hundreds');
  if (hEl) {
    hEl.style.display = hasHundreds ? '' : 'none';
    hEl.textContent = hasHundreds ? mm[0] : '0';
  }

  document.getElementById('d-min-tens').textContent = hasHundreds ? mm[1] : mm[0];
  document.getElementById('d-min-ones').textContent = hasHundreds ? mm[2] : mm[1];
  document.getElementById('d-sec-tens').textContent = ss[0];
  document.getElementById('d-sec-ones').textContent = ss[1];

  // Apply sm class to all digits when hundreds scrap visible
  ['d-min-hundreds', 'd-min-tens', 'd-min-ones', 'd-sec-tens', 'd-sec-ones'].forEach(id => {
    document.getElementById(id)?.classList.toggle('sm', hasHundreds);
  });
}

// ── Render stamp text and button label ───────────────────────
function renderTimerUI(running, left, mins) {
  const stamp = document.getElementById('timer-stamp');
  const btn   = document.getElementById('timer-btn');
  if (!stamp || !btn) return;

  const full = mins * 60;

  // Stamp
  if (left === 0 && !running) {
    stamp.textContent = 'DONE · CHIME';
  } else if (running) {
    stamp.textContent = 'FOCUSING';
  } else if (left > 0 && left < full) {
    stamp.textContent = 'PAUSED';
  } else {
    stamp.textContent = 'READY';
  }

  // Button label
  if (running) {
    btn.textContent = 'Pause';
  } else if (left > 0 && left < full) {
    btn.textContent = 'Keep going';
  } else {
    btn.textContent = 'Start session';
  }
}

// ── Record a focus session (partial or complete) ──────────────
async function recordSession(completed) {
  const { timerStartedAt } = await chrome.storage.local.get('timerStartedAt');
  if (!timerStartedAt) return;
  const minutes = Math.max(1, Math.round((Date.now() - timerStartedAt) / 60000));
  const today   = new Date().toISOString().slice(0, 10);
  const cutoff  = new Date(Date.now() - 62 * 86400000).toISOString().slice(0, 10);
  const { history = {} } = await chrome.storage.local.get('history');
  if (!history[today]) history[today] = { attempts: {}, sessions: [] };
  if (!history[today].sessions) history[today].sessions = [];
  history[today].sessions.push({ start: timerStartedAt, minutes, completed });
  for (const k of Object.keys(history)) { if (k < cutoff) delete history[k]; }
  await chrome.storage.local.set({ history });
  await chrome.storage.local.remove('timerStartedAt');
}

// ── Start countdown interval ──────────────────────────────────
async function startTimerCountdown() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(async () => {
    const { timerEnd } = await chrome.storage.local.get('timerEnd');
    if (!timerEnd) { clearInterval(timerInterval); timerInterval = null; return; }
    const remaining = Math.max(0, Math.round((timerEnd - Date.now()) / 1000));
    timerLeft = remaining;
    renderClock(remaining);
    renderTimerUI(true, remaining, timerMins);
    if (remaining <= 0) {
      clearInterval(timerInterval); timerInterval = null;
      timerLeft = 0;
      playChime();
      chrome.storage.local.remove(['timerEnd', 'timerPausedLeft']);
      renderTimerUI(false, 0, timerMins);
      await showSavedLinksAfterTimer();
    }
  }, 500);
}

// ── Reset timer to full duration ──────────────────────────────
function resetTimerUI() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  timerLeft = timerMins * 60;
  renderClock(timerLeft);
  renderTimerUI(false, timerLeft, timerMins);
}

// ── Show saved links after timer ends ────────────────────────
async function showSavedLinksAfterTimer() {
  const { savedLinks = [] } = await chrome.storage.local.get('savedLinks');
  const panel   = document.getElementById('saved-links-panel');
  const heading = document.getElementById('saved-links-heading');
  const list    = document.getElementById('saved-links-list');

  if (savedLinks.length === 0) return;

  panel.classList.remove('hidden');
  heading.textContent = `${savedLinks.length} saved link${savedLinks.length === 1 ? '' : 's'} from this session`;

  list.innerHTML = savedLinks.map((link, idx) => {
    let display = link.url;
    try { display = new URL(link.url).hostname + new URL(link.url).pathname; } catch {}
    return `<div class="saved-link-row">
      <span class="saved-link-url" title="${escHtml(link.url)}">${escHtml(display)}</span>
      <button class="saved-link-open" data-url="${escHtml(link.url)}" data-idx="${idx}">Open</button>
      <button class="saved-link-remove" data-idx="${idx}" aria-label="Remove">×</button>
    </div>`;
  }).join('');

  list.querySelectorAll('.saved-link-open').forEach(btn => {
    btn.addEventListener('click', e => {
      chrome.tabs.create({ url: e.currentTarget.dataset.url });
    });
  });

  list.querySelectorAll('.saved-link-remove').forEach(btn => {
    btn.addEventListener('click', async e => {
      const idx = Number(e.currentTarget.dataset.idx);
      const { savedLinks: current = [] } = await chrome.storage.local.get('savedLinks');
      current.splice(idx, 1);
      if (current.length === 0) {
        await chrome.storage.local.remove('savedLinks');
        panel.classList.add('hidden');
      } else {
        await chrome.storage.local.set({ savedLinks: current });
        await showSavedLinksAfterTimer();
      }
    });
  });
}

// ═══ Boot ═════════════════════════════════════════════════════════════════

document.addEventListener('DOMContentLoaded', async () => {
  await loadState();
  render();
  enrichFaviconUrls(); // back-fill pageUrl for pre-existing cards; re-renders when done
  checkWrapped();
  applyTheme();

  // ── Theme toggle ──────────────────────────────────────────
  document.getElementById('theme-btn').addEventListener('click', () => {
    document.documentElement.classList.toggle('dark');
    localStorage.setItem('asideTheme', isDark() ? 'dark' : 'light');
    applyTheme();
  });

  // ── Add site ─────────────────────────────────────────────
  document.getElementById('add-btn').addEventListener('click', () => {
    addSite(document.getElementById('url-input').value);
  });
  document.getElementById('url-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') addSite(e.target.value);
  });

  // ── Clipboard ────────────────────────────────────────────
  document.getElementById('clipboard-btn').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text?.trim()) { addSite(text.trim()); return; }
    } catch {}
    const btn = document.getElementById('clipboard-btn');
    const orig = btn.textContent;
    btn.textContent = 'clipboard unavailable';
    btn.style.color = 'var(--red)';
    setTimeout(() => { btn.textContent = orig; btn.style.color = ''; }, 1800);
  });

  // ── Schedule ──────────────────────────────────────────────
  document.getElementById('schedule-toggle').addEventListener('change', e => {
    state.schedule.enabled = e.target.checked; saveState(); render();
  });
  document.getElementById('schedule-start').addEventListener('change', e => {
    state.schedule.start = e.target.value; saveState();
  });
  document.getElementById('schedule-end').addEventListener('change', e => {
    state.schedule.end = e.target.value; saveState();
  });

  // ── Tabs ──────────────────────────────────────────────────
  document.querySelectorAll('.tab').forEach(tab =>
    tab.addEventListener('click', () => switchTab(tab.dataset.tab))
  );

  // ── About — GitHub link (target="_blank" handles new tab) ────
  // No JS override needed; anchor has href + target="_blank" rel="noopener"

  // ── About — see your wrapped ──────────────────────────────
  document.getElementById('about-wrapped-btn').addEventListener('click', async () => {
    // Determine which period to show (month first if available)
    const now = new Date();
    const { wrappedViewed = {} } = await chrome.storage.local.get('wrappedViewed');
    const monthKey = _lastMonthKey(now);
    const weekKey  = _lastWeekMondayStr(now);
    const dow = now.getDay();
    let period = 'week';
    if (wrappedViewed.month !== monthKey) period = 'month';
    else if (dow >= 1 && wrappedViewed.week !== weekKey) period = 'week';
    chrome.tabs.create({ url: chrome.runtime.getURL(`wrapped.html?period=${period}`) });
  });

  // ── Timer presets (6 tickets) ─────────────────────────────
  document.querySelectorAll('.pre').forEach(btn =>
    btn.addEventListener('click', async () => {
      const mins = parseInt(btn.dataset.min);
      if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
      await chrome.storage.local.remove(['timerEnd', 'timerPausedLeft']);
      await chrome.alarms.clear('aside-timer');

      timerMins = mins;
      timerLeft = mins * 60;

      document.querySelectorAll('.pre').forEach(b => {
        b.classList.remove('sel');
        b.removeAttribute('aria-pressed');
      });
      btn.classList.add('sel');
      btn.setAttribute('aria-pressed', 'true');

      document.getElementById('timer-slider').value = mins;
      document.getElementById('slider-val').textContent = `${mins} min`;

      renderClock(timerLeft);
      renderTimerUI(false, timerLeft, timerMins);
      document.getElementById('saved-links-panel').classList.add('hidden');
    })
  );

  // ── Custom slider ─────────────────────────────────────────
  document.getElementById('timer-slider').addEventListener('input', async e => {
    const mins = parseInt(e.target.value);
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    await chrome.storage.local.remove(['timerEnd', 'timerPausedLeft']);
    await chrome.alarms.clear('aside-timer');

    timerMins = mins;
    timerLeft = mins * 60;
    document.getElementById('slider-val').textContent = `${mins} min`;

    document.querySelectorAll('.pre').forEach(b => {
      const matches = parseInt(b.dataset.min) === mins;
      b.classList.toggle('sel', matches);
      if (matches) b.setAttribute('aria-pressed', 'true');
      else b.removeAttribute('aria-pressed');
    });

    renderClock(timerLeft);
    renderTimerUI(false, timerLeft, timerMins);
  });

  // ── Timer main button (Start / Pause / Keep going) ────────
  document.getElementById('timer-btn').addEventListener('click', async () => {
    const { timerEnd } = await chrome.storage.local.get('timerEnd');

    if (timerEnd) {
      // Running → pause (record partial session)
      clearInterval(timerInterval); timerInterval = null;
      const remaining = Math.max(0, Math.round((timerEnd - Date.now()) / 1000));
      timerLeft = remaining;
      await recordSession(false);
      await chrome.storage.local.remove(['timerEnd']);
      await chrome.alarms.clear('aside-timer');
      await chrome.storage.local.set({ timerPausedLeft: remaining });
      renderClock(remaining);
      renderTimerUI(false, remaining, timerMins);
    } else {
      // Start or resume
      document.getElementById('saved-links-panel').classList.add('hidden');
      if (timerLeft <= 0) timerLeft = timerMins * 60;
      const endTime = Date.now() + timerLeft * 1000;
      // Store start time for session tracking; only set on fresh start (not resume after pause)
      const { timerStartedAt: existing } = await chrome.storage.local.get('timerStartedAt');
      if (!existing) {
        await chrome.storage.local.set({ timerEnd: endTime, timerStartedAt: Date.now() });
      } else {
        await chrome.storage.local.set({ timerEnd: endTime });
      }
      await chrome.storage.local.remove(['timerPausedLeft']);
      chrome.alarms.create('aside-timer', { when: endTime });
      renderTimerUI(true, timerLeft, timerMins);
      await startTimerCountdown();
    }
  });

  // ── Timer reset ───────────────────────────────────────────
  document.getElementById('timer-reset-btn').addEventListener('click', async () => {
    clearInterval(timerInterval); timerInterval = null;
    // Record partial session if timer was running
    const { timerEnd: te } = await chrome.storage.local.get('timerEnd');
    if (te && te > Date.now()) await recordSession(false);
    await chrome.storage.local.remove(['timerEnd', 'timerPausedLeft', 'timerStartedAt']);
    await chrome.alarms.clear('aside-timer');
    resetTimerUI();
    document.getElementById('saved-links-panel').classList.add('hidden');
  });

  // ── Restore timer state on popup open ────────────────────
  const { timerEnd, timerPausedLeft } = await chrome.storage.local.get(['timerEnd', 'timerPausedLeft']);
  if (timerEnd && timerEnd > Date.now()) {
    // Timer running in background — resume
    timerLeft = Math.max(0, Math.round((timerEnd - Date.now()) / 1000));
    renderClock(timerLeft);
    renderTimerUI(true, timerLeft, timerMins);
    await startTimerCountdown();
  } else if (timerPausedLeft) {
    // Timer was paused
    timerLeft = timerPausedLeft;
    renderClock(timerLeft);
    renderTimerUI(false, timerLeft, timerMins);
  } else if (timerEnd) {
    // Timer finished while popup was closed
    timerLeft = 0;
    playChime();
    chrome.storage.local.remove(['timerEnd', 'timerPausedLeft']);
    renderTimerUI(false, 0, timerMins);
    await showSavedLinksAfterTimer();
  } else {
    // Fresh / idle
    renderClock(timerLeft);
    renderTimerUI(false, timerLeft, timerMins);
  }

  // ── Show saved links if already exist ────────────────────
  const { savedLinks = [] } = await chrome.storage.local.get('savedLinks');
  if (savedLinks.length > 0 && !timerEnd) {
    await showSavedLinksAfterTimer();
  }

  // ── Background TIMER_DONE message ─────────────────────────
  chrome.runtime.onMessage.addListener(async msg => {
    if (msg.type === 'TIMER_DONE') {
      clearInterval(timerInterval); timerInterval = null;
      timerLeft = 0;
      playChime();
      renderTimerUI(false, 0, timerMins);
      await showSavedLinksAfterTimer();
    }
  });
});
