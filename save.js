// aside — save wrapped page as PNG
// html-to-image must be loaded before this script

document.addEventListener('aside:save-image', async (e) => {
  const period = e.detail?.period || 'week';
  const stage  = document.getElementById('wrapped-stage');
  if (!stage || !window.htmlToImage) return;

  const btn = document.getElementById('save-img-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'saving…'; }

  // Wait for confetti to die down before capturing
  await new Promise(r => setTimeout(r, 4800));

  // Hide non-printable elements
  const toHide = [
    document.getElementById('wrapped-actions'),
    document.getElementById('confetti'),
  ].filter(Boolean);
  toHide.forEach(el => { el.style.visibility = 'hidden'; });

  try {
    const dataUrl = await htmlToImage.toPng(stage, { pixelRatio: 2 });
    const today = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.download = `aside-${period}-${today}.png`;
    a.href = dataUrl;
    a.click();
  } catch (err) {
    console.warn('aside: save-as-image failed', err);
  } finally {
    toHide.forEach(el => { el.style.visibility = ''; });
    if (btn) { btn.disabled = false; btn.innerHTML = `
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
        <polyline points="7 10 12 15 17 10"/>
        <line x1="12" y1="15" x2="12" y2="3"/>
      </svg>
      save as image`; }
  }
});
