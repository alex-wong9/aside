// aside — blocked page script

// Extract the original URL — webNavigation redirects use ?u=, DNR redirects use #
const _p = new URLSearchParams(location.search);
const originalUrl = _p.has('u') ? _p.get('u') : location.hash.slice(1);

// Display domain
const domainEl = document.getElementById('blocked-domain');
const reasonEl = document.getElementById('blocked-reason');

if (originalUrl) {
  try {
    const u = new URL(originalUrl);
    const hostname = u.hostname.replace(/^www\./, '');
    domainEl.textContent = hostname;
    document.title = `${hostname} — aside`;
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
