// aside — blocked page script

function faviconUrl(pageUrl, size = 32) {
  const u = new URL(chrome.runtime.getURL('/_favicon/'));
  u.searchParams.set('pageUrl', pageUrl);
  u.searchParams.set('size', String(size));
  return u.toString();
}

// Extract the original URL — webNavigation redirects use ?u=, DNR redirects use #
const _p = new URLSearchParams(location.search);
const originalUrl = _p.has('u') ? _p.get('u') : location.hash.slice(1);

// Track block attempt for wrapped stats
if (originalUrl) {
  try {
    const _domain = new URL(originalUrl).hostname.replace(/^www\./, '');
    const _today  = new Date().toISOString().slice(0, 10);
    const _cutoff = new Date(Date.now() - 62 * 86400000).toISOString().slice(0, 10);
    chrome.storage.local.get('history').then(({ history = {} }) => {
      if (!history[_today]) history[_today] = { attempts: {}, sessions: [] };
      if (!history[_today].attempts) history[_today].attempts = {};
      history[_today].attempts[_domain] = (history[_today].attempts[_domain] || 0) + 1;
      for (const k of Object.keys(history)) { if (k < _cutoff) delete history[k]; }
      chrome.storage.local.set({ history });
    });
  } catch {}
}

// Display domain
const domainEl = document.getElementById('blocked-domain');
const reasonEl = document.getElementById('blocked-reason');

if (originalUrl) {
  try {
    const u = new URL(originalUrl);
    const hostname = u.hostname.replace(/^www\./, '');
    domainEl.textContent = hostname;
    document.title = `${hostname} — aside`;

    // Attempt-note favicon chip
    const favChip = document.getElementById('attempt-fav');
    const favImg  = document.getElementById('blocked-favicon');
    const favFb   = document.getElementById('blocked-favicon-fallback');
    if (favChip && favImg) {
      favImg.src = faviconUrl(originalUrl, 64);
      favChip.style.display = '';
      favImg.onerror = function() {
        this.style.display = 'none';
        favFb.textContent = hostname.slice(0, 2).toUpperCase();
        favFb.style.display = '';
      };
    }
  } catch {
    domainEl.textContent = originalUrl.slice(0, 60);
  }
  reasonEl.textContent = 'is on your block list';
} else {
  domainEl.textContent = 'This site';
  reasonEl.textContent = 'is on your block list';
}

// ── Save for later ──────────────────────────────────────────

document.getElementById('save-btn').addEventListener('click', async () => {
  if (!originalUrl) return;

  const { savedLinks = [] } = await chrome.storage.local.get('savedLinks');

  // Don't duplicate
  if (!savedLinks.some(l => l.url === originalUrl)) {
    savedLinks.push({ url: originalUrl, savedAt: Date.now() });
    await chrome.storage.local.set({ savedLinks });
  }

  showFeedback('🔖 Saved for later!');
});

// ── Allow for 5 minutes ─────────────────────────────────────

document.getElementById('allow-btn').addEventListener('click', async () => {
  if (!originalUrl) return;

  const expiresAt = Date.now() + 5 * 60 * 1000;

  const { temporaryAllows = {} } = await chrome.storage.local.get('temporaryAllows');
  temporaryAllows[originalUrl] = expiresAt;
  await chrome.storage.local.set({ temporaryAllows });

  // Tell background to refresh rules
  chrome.runtime.sendMessage({ type: 'REFRESH_RULES' });

  showFeedback('⏱ Allowed for 5 minutes — opening…');

  // Navigate to the original URL after a short pause
  setTimeout(() => { location.href = originalUrl; }, 800);
});

// ── Feedback helper ─────────────────────────────────────────

function showFeedback(msg) {
  const el = document.getElementById('feedback');
  el.textContent = msg;
  setTimeout(() => { el.textContent = ''; }, 3000);
}
