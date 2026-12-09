// aside — background service worker

const SCHEDULE_ALARM = 'aside-schedule-check';
const TIMER_ALARM    = 'aside-timer';
const TEMP_ALARM     = 'aside-temp-check';

// Rule ID ranges
// 1–499   : site block/redirect rules
// 500–509 : LinkedIn preset rules
// 510–519 : YouTube preset rules
// 1000+   : temporary allow rules

// ── In-memory cache for isBlocked ─────────────────────────────────────────

let _cache = null;
function invalidateCache() { _cache = null; }

async function getCache() {
  if (_cache) return _cache;
  const [sync, local] = await Promise.all([
    chrome.storage.sync.get(['sites', 'globalEnabled', 'schedule']),
    chrome.storage.local.get('temporaryAllows'),
  ]);
  _cache = {
    sites:           sync.sites          || [],
    globalEnabled:   sync.globalEnabled  ?? true,
    schedule:        sync.schedule       || null,
    temporaryAllows: local.temporaryAllows || {},
  };
  return _cache;
}

async function isBlocked(url) {
  let hostname;
  try { hostname = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); }
  catch { return false; }
  if (!hostname) return false;

  const c = await getCache();
  if (!c.globalEnabled || !isWithinSchedule(c.schedule)) return false;

  const now = Date.now();
  for (const [u, exp] of Object.entries(c.temporaryAllows)) {
    if (exp > now) {
      try {
        const h = new URL(u).hostname.toLowerCase().replace(/^www\./, '');
        if (hostname === h || hostname.endsWith('.' + h)) return false;
      } catch {}
    }
  }

  return c.sites.some(s =>
    s.enabled && (hostname === s.domain || hostname.endsWith('.' + s.domain))
  );
}

// ── Streak helper (used for wrapped stats) ─────────────────────────────────

function _computeStreak(history, fromDate) {
  let streak = 0;
  const d = new Date(fromDate + 'T00:00:00');
  while (true) {
    const key = d.toISOString().slice(0, 10);
    const day = history[key];
    const active = day && (
      Object.values(day.attempts || {}).some(n => n > 0) ||
      (day.sessions || []).length > 0
    );
    if (!active) break;
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

// ── Lifecycle ──────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get(['sites', 'globalEnabled', 'schedule', 'presets']);
  if (existing.sites === undefined) {
    await chrome.storage.sync.set({
      sites: [],
      globalEnabled: true,
      schedule: { enabled: false, start: '09:00', end: '17:00' },
      presets: { linkedinFeed: false, youtubeShorts: false }
    });
  }
  await updateRules();
  setupAlarms();
});

chrome.runtime.onStartup.addListener(async () => {
  await updateRules();
  setupAlarms();
  await checkTimerExpiry();
});

// ── Storage changes ────────────────────────────────────────────────────────

chrome.storage.onChanged.addListener((changes, area) => {
  invalidateCache();
  if (area === 'sync') updateRules();
  if (area === 'local' && (changes.temporaryAllows || changes.savedLinks)) updateRules();
});

// ── Message handler ────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'REFRESH_RULES') {
    updateRules().then(() => sendResponse({ ok: true }));
    return true; // keep channel open
  }
});

// ── webNavigation: catch navigations served from SW cache ─────────────────

async function redirectIfBlocked(tabId, url) {
  if (await isBlocked(url)) {
    chrome.tabs.update(tabId, {
      url: chrome.runtime.getURL('blocked.html') + '?u=' + encodeURIComponent(url),
    }).catch(() => {});
  }
}

chrome.webNavigation.onBeforeNavigate.addListener(async (d) => {
  if (d.frameId !== 0) return;
  await redirectIfBlocked(d.tabId, d.url);
});

chrome.webNavigation.onHistoryStateUpdated.addListener(async (d) => {
  if (d.frameId !== 0) return;
  await redirectIfBlocked(d.tabId, d.url);
});

// ── Alarms ────────────────────────────────────────────────────────────────

function setupAlarms() {
  chrome.alarms.get(SCHEDULE_ALARM, a => {
    if (!a) chrome.alarms.create(SCHEDULE_ALARM, { periodInMinutes: 1 });
  });
  chrome.alarms.get(TEMP_ALARM, a => {
    if (!a) chrome.alarms.create(TEMP_ALARM, { periodInMinutes: 1 });
  });
}

chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name === SCHEDULE_ALARM || alarm.name === TEMP_ALARM) {
    await cleanExpiredAllows();
    await updateRules();
    if (alarm.name === SCHEDULE_ALARM) await checkTimerExpiry();
  }
  if (alarm.name === TIMER_ALARM) {
    await handleTimerDone();
  }
});

// ── Temporary allows — cleanup ─────────────────────────────────────────────

async function cleanExpiredAllows() {
  const { temporaryAllows = {} } = await chrome.storage.local.get('temporaryAllows');
  const now = Date.now();
  const cleaned = Object.fromEntries(
    Object.entries(temporaryAllows).filter(([, exp]) => exp > now)
  );
  await chrome.storage.local.set({ temporaryAllows: cleaned });
}

// ── Timer ──────────────────────────────────────────────────────────────────

async function checkTimerExpiry() {
  const { timerEnd } = await chrome.storage.local.get('timerEnd');
  if (timerEnd && Date.now() >= timerEnd) {
    await handleTimerDone();
  }
}

async function handleTimerDone() {
  // Record completed focus session for wrapped stats
  const { timerStartedAt } = await chrome.storage.local.get('timerStartedAt');
  if (timerStartedAt) {
    const minutes  = Math.max(1, Math.round((Date.now() - timerStartedAt) / 60000));
    const today    = new Date().toISOString().slice(0, 10);
    const cutoff   = new Date(Date.now() - 62 * 86400000).toISOString().slice(0, 10);
    const { history = {}, bestStreak = 0 } = await chrome.storage.local.get(['history', 'bestStreak']);
    if (!history[today]) history[today] = { attempts: {}, sessions: [] };
    if (!history[today].sessions) history[today].sessions = [];
    history[today].sessions.push({ start: timerStartedAt, minutes, completed: true });
    for (const k of Object.keys(history)) { if (k < cutoff) delete history[k]; }
    const streak = _computeStreak(history, today);
    await chrome.storage.local.set({
      history,
      bestStreak: Math.max(bestStreak, streak),
    });
  }

  await chrome.storage.local.remove(['timerEnd', 'timerStartedAt']);

  // Count saved links
  const { savedLinks = [] } = await chrome.storage.local.get('savedLinks');
  const linkCount = savedLinks.length;

  // Notify open popup
  chrome.runtime.sendMessage({ type: 'TIMER_DONE', savedLinkCount: linkCount }).catch(() => {});

  // System notification
  chrome.notifications.create('aside-timer', {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: "aside — time's up",
    message: linkCount > 0
      ? `Session complete! You saved ${linkCount} link${linkCount === 1 ? '' : 's'} for later.`
      : 'Your session is complete.',
  });
}

// ── Schedule ───────────────────────────────────────────────────────────────

function isWithinSchedule(schedule) {
  if (!schedule || !schedule.enabled) return true;
  const now = new Date();
  const [sh, sm] = schedule.start.split(':').map(Number);
  const [eh, em] = schedule.end.split(':').map(Number);
  const cur   = now.getHours() * 60 + now.getMinutes();
  const start = sh * 60 + sm;
  const end   = eh * 60 + em;
  return start <= end ? (cur >= start && cur < end) : (cur >= start || cur < end);
}

// ── Blocking rules ─────────────────────────────────────────────────────────

async function updateRules() {
  const [syncData, localData] = await Promise.all([
    chrome.storage.sync.get(['sites', 'globalEnabled', 'schedule', 'presets']),
    chrome.storage.local.get('temporaryAllows'),
  ]);

  const { sites = [], globalEnabled = true, schedule, presets = {} } = syncData;
  const { temporaryAllows = {} } = localData;

  // Remove all existing dynamic rules
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeIds = existing.map(r => r.id);

  const extId = chrome.runtime.id;
  const blockedPageBase = `chrome-extension://${extId}/blocked.html#`;

  const newRules = [];

  // ── Temporary allow rules (priority 10 — override everything) ──────────
  const now = Date.now();
  let tempIdx = 0;
  for (const [url, expiresAt] of Object.entries(temporaryAllows)) {
    if (expiresAt <= now) continue;
    // Escape special regex characters
    const escaped = url.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    newRules.push({
      id: 1000 + tempIdx++,
      priority: 10,
      action: { type: 'allow' },
      condition: { regexFilter: `^${escaped}`, resourceTypes: ['main_frame'] }
    });
  }

  const active = globalEnabled && isWithinSchedule(schedule);

  if (active) {
    // ── Whole-site block rules (priority 3) ────────────────────────────
    const activeSites = sites.filter(s => s.enabled);
    activeSites.forEach((site, idx) => {
      const escaped = site.domain.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
      newRules.push({
        id: idx + 1,
        priority: 3,
        action: {
          type: 'redirect',
          redirect: {
            regexSubstitution: `${blockedPageBase}\\0`
          }
        },
        condition: {
          regexFilter: `^https?://(?:[a-zA-Z0-9-]+\\.)*${escaped}`,
          resourceTypes: ['main_frame']
        }
      });
      // Also block sub_frame requests (can't redirect, so use block)
      newRules.push({
        id: idx + 1 + 250,
        priority: 3,
        action: { type: 'block' },
        condition: {
          urlFilter: `||${site.domain}`,
          resourceTypes: ['sub_frame']
        }
      });
    });

    // ── LinkedIn preset (priority 1 block / priority 2 allow) ──────────
    if (presets.linkedinFeed) {
      // Allow jobs, messaging, profiles, search (priority 2)
      newRules.push({
        id: 500,
        priority: 2,
        action: { type: 'allow' },
        condition: {
          regexFilter: '^https?://(?:www\\.)?linkedin\\.com/(jobs|messaging|in/|search|mynetwork|notifications|learning|premium)',
          resourceTypes: ['main_frame']
        }
      });
      // Block home feed (priority 1)
      newRules.push({
        id: 501,
        priority: 1,
        action: {
          type: 'redirect',
          redirect: { regexSubstitution: `${blockedPageBase}\\0` }
        },
        condition: {
          regexFilter: '^https?://(?:www\\.)?linkedin\\.com(?:/feed.*|/?)$',
          resourceTypes: ['main_frame']
        }
      });
    }

    // ── YouTube Shorts preset (priority 1 block / priority 2 allow) ────
    if (presets.youtubeShorts) {
      // Allow watch, search, playlists (priority 2)
      newRules.push({
        id: 510,
        priority: 2,
        action: { type: 'allow' },
        condition: {
          regexFilter: '^https?://(?:www\\.)?youtube\\.com/(watch|results|playlist|channel|@|c/|user/|feed/subscriptions)',
          resourceTypes: ['main_frame']
        }
      });
      // Block /shorts (priority 1)
      newRules.push({
        id: 511,
        priority: 1,
        action: {
          type: 'redirect',
          redirect: { regexSubstitution: `${blockedPageBase}\\0` }
        },
        condition: {
          regexFilter: '^https?://(?:www\\.)?youtube\\.com/shorts',
          resourceTypes: ['main_frame']
        }
      });
    }
  }

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: removeIds,
    addRules: newRules,
  });

  // Remove any duplicate session rules
  const sessionRules = await chrome.declarativeNetRequest.getSessionRules();
  if (sessionRules.length > 0) {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: sessionRules.map(r => r.id),
    });
  }

  // Clear SWs for enabled sites so they can't bypass blocking via SW cache
  if (active && chrome.browsingData?.removeServiceWorkers) {
    for (const site of sites.filter(s => s.enabled)) {
      chrome.browsingData.removeServiceWorkers({
        origins: [`https://${site.domain}`, `https://www.${site.domain}`],
      }).catch(() => {});
    }
  }

  // Sweep tabs: redirect any currently-open tabs that are now blocked
  invalidateCache();
  chrome.tabs.query({}).then(tabs => {
    for (const tab of tabs) {
      if (tab.url && !tab.url.startsWith('chrome')) redirectIfBlocked(tab.id, tab.url);
    }
  }).catch(() => {});
}
