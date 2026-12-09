/* aside — wrapped (celebration) tab
 * Opens as wrapped.html?period=week (default) or ?period=month.
 * Replace getStats() with real numbers from storage; everything else is presentation. */
(() => {
  'use strict';

  // ---------- data ----------
  async function getStats(period) {
    const { history = {}, bestStreak = 0 } =
      await chrome.storage.local.get(['history', 'bestStreak']);

    // ISO week number: finds Thursday of the week, counts from Jan 4
    function isoWeekNum(mon) {
      const d = new Date(mon.getTime());
      d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7); // → Thursday
      const w1 = new Date(d.getFullYear(), 0, 4);
      return 1 + Math.round(((d - w1) / 86400000 - 3 + (w1.getDay() + 6) % 7) / 7);
    }

    const today = new Date(); today.setHours(0, 0, 0, 0);
    const M3 = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
    let startDate, endDate, label;

    if (period === 'week') {
      // Last completed ISO week (Mon–Sun)
      const dow = today.getDay();
      const daysFromMon = dow === 0 ? 6 : dow - 1;
      const thisMon = new Date(today); thisMon.setDate(today.getDate() - daysFromMon);
      startDate = new Date(thisMon); startDate.setDate(thisMon.getDate() - 7);
      endDate   = new Date(startDate); endDate.setDate(startDate.getDate() + 6);
      const wn = isoWeekNum(startDate);
      const sm = M3[startDate.getMonth()], sd = startDate.getDate();
      const em = M3[endDate.getMonth()],   ed = endDate.getDate();
      label = `WEEK ${wn} · ${sm === em ? `${sm} ${sd}–${ed}` : `${sm} ${sd}–${em} ${ed}`}`;

    } else {
      // Last completed calendar month
      const y = today.getMonth() === 0 ? today.getFullYear() - 1 : today.getFullYear();
      const m = today.getMonth() === 0 ? 11 : today.getMonth() - 1;
      startDate = new Date(y, m, 1);
      endDate   = new Date(y, m + 1, 0);
      const MF = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY',
                  'AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
      label = `${MF[m]} ${y}`;
    }

    // Build date-key list for the period
    const keys = [], cur = new Date(startDate);
    while (cur <= endDate) {
      keys.push(`${cur.getFullYear()}-${String(cur.getMonth()+1).padStart(2,'0')}-${String(cur.getDate()).padStart(2,'0')}`);
      cur.setDate(cur.getDate() + 1);
    }

    // Aggregate
    let count = 0, focusMinutes = 0, sessionCount = 0;
    const domainTries = {}, sessionLengths = [];
    let longestMins = 0, longestWhen = '';

    for (const key of keys) {
      const day = history[key]; if (!day) continue;
      if (day.attempts)
        for (const [dom, n] of Object.entries(day.attempts)) {
          count += n; domainTries[dom] = (domainTries[dom] || 0) + n;
        }
      if (day.sessions)
        for (const sess of day.sessions) {
          if (!sess.completed) continue;
          focusMinutes += sess.minutes; sessionCount++; sessionLengths.push(sess.minutes);
          if (sess.minutes > longestMins) {
            longestMins = sess.minutes;
            const WDAYS = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
            const sd2 = new Date(sess.start), h = sd2.getHours();
            longestWhen = `${WDAYS[sd2.getDay()]}, ${h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h-12}pm`}`;
          }
        }
    }

    // Most tempting domain
    let topDomain = '', topTries = 0;
    for (const [dom, n] of Object.entries(domainTries))
      if (n > topTries) { topDomain = dom; topTries = n; }

    // Typical session length = mode (most common)
    let typicalMinutes = 25;
    if (sessionLengths.length) {
      const freq = {}; let best = 0;
      for (const m of sessionLengths) freq[m] = (freq[m] || 0) + 1;
      for (const [m, f] of Object.entries(freq)) if (f > best) { best = f; typicalMinutes = +m; }
    }

    // Streak = longest consecutive run of days with ≥1 completed session in period
    let streak = 0, run = 0;
    for (const key of keys) {
      if (history[key]?.sessions?.some(s => s.completed)) { run++; streak = Math.max(streak, run); }
      else run = 0;
    }

    return {
      label, count, focusMinutes,
      mostTempting: { domain: topDomain || 'none', tries: topTries },
      longest: { minutes: longestMins, when: longestWhen || 'none yet' },
      streak: { days: streak, isBest: streak > 0 && streak >= bestStreak },
      sessions: { count: sessionCount, typicalMinutes }
    };
  }

  // ---------- helpers ----------
  const stage = document.getElementById('stage');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rnd = (i, s) => { const x = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453; return x - Math.floor(x); }; // stable pseudo-random
  const COLS = ['#CFE0B4', '#F2C9C0', '#F6E7B0', '#1E4D2B', '#B4472F', '#EE8C1F', '#FFFFFF', '#D9C4A3'];
  const FLAG_COLS = ['#F2C9C0', '#CFE0B4', '#F6E7B0', '#EE8C1F', '#FFFFFF', '#D9C4A3'];
  const state = { period: 'week' };

  // Digit scraps cycle through these looks; "h" and "m" get the small handwritten scraps.
  const NUM_STYLES = [
    { bg: '#CFE0B4', font: "'DM Serif Display', serif", weight: 400, italic: false, size: 84, rot: -5, y: 0 },
    { bg: '#FFFFFF', font: "'DM Sans', sans-serif", weight: 800, italic: false, size: 76, rot: 3, y: 4 },
    { bg: '#F2C9C0', font: "'DM Serif Display', serif", weight: 400, italic: true, size: 84, rot: -3, y: 0 },
    { bg: '#F6E7B0', font: "'DM Sans', sans-serif", weight: 800, italic: false, size: 76, rot: 4, y: -2 }
  ];
  const UNIT_STYLES = { h: { bg: '#D9C4A3', rot: 6 }, m: { bg: '#F6E7B0', rot: -7 } };

  const timeLine = (min) =>
    min >= 2400 ? "that's a whole work week!" :
    min >= 1800 ? 'almost a full work week!' :
    min >= 480 ? 'more than a whole workday!' :
    min >= 120 ? 'every minute counts!' : 'a solid start!';

  const siteName = (d) => { const p = d.replace(/^www\./, '').split('.'); return p.length === 2 ? p[0] : p.join('.'); };

  // ---------- pieces ----------
  const GOPHER = `
<svg class="gopher" viewBox="0 -12 40 58" style="animation-delay:{UP}s,{HOP}s" aria-hidden="true">
  <path d="M8 30Q1 22 3 13M32 30Q39 22 37 13" stroke="#7A2E0E" stroke-width="5.4" fill="none" stroke-linecap="round"/>
  <path d="M8 30Q1 22 3 13M32 30Q39 22 37 13" stroke="#EE8C1F" stroke-width="3" fill="none" stroke-linecap="round"/>
  <circle cx="3" cy="12" r="2.4" fill="#FFB84D" stroke="#7A2E0E" stroke-width="1.1"/><circle cx="37" cy="12" r="2.4" fill="#FFB84D" stroke="#7A2E0E" stroke-width="1.1"/>
  <g stroke="#7A2E0E" stroke-width="1.3" stroke-linejoin="round"><circle cx="9.5" cy="9.5" r="4" fill="#EE8C1F"/><circle cx="30.5" cy="9.5" r="4" fill="#EE8C1F"/><path d="M20 4C30 4 35 11 35 20V48H5V20C5 11 10 4 20 4Z" fill="#EE8C1F"/></g>
  <circle cx="9.5" cy="9.5" r="1.8" fill="#F2A9A0"/><circle cx="30.5" cy="9.5" r="1.8" fill="#F2A9A0"/>
  <path d="M11 48V33C11 28 15 25 20 25S29 28 29 33V48Z" fill="#FFB84D"/>
  <ellipse cx="10.5" cy="19.5" rx="2.2" ry="1.3" fill="#F7A27A"/><ellipse cx="29.5" cy="19.5" rx="2.2" ry="1.3" fill="#F7A27A"/>
  <path d="M11.8 15.6q2.2-2.8 4.4 0M23.8 15.6q2.2-2.8 4.4 0" stroke="#7A2E0E" stroke-width="1.3" fill="none" stroke-linecap="round"/>
  <ellipse cx="20" cy="18" rx="1.9" ry="1.3" fill="#7A2E0E"/>
  <path d="M15.8 19.8Q20 26 24.2 19.8Z" fill="#7A2E0E"/><rect x="18.3" y="19.9" width="3.4" height="2.6" fill="#fff"/><path d="M20 19.9v2.6" stroke="#7A2E0E" stroke-width=".5"/>
  <g transform="rotate(-14 20 5)"><path d="M14.5 6L20 -8L25.5 6Z" fill="#F2C9C0" stroke="#7A2E0E" stroke-width="1.1" stroke-linejoin="round"/><path d="M16.6 .6H23.4M15.6 3.4H24.4" stroke="#B4472F" stroke-width="1.1"/><circle cx="20" cy="-8.5" r="2.2" fill="#F6E7B0" stroke="#7A2E0E" stroke-width="1"/></g>
</svg>`;

  const LEAF = '<svg width="26" height="22" viewBox="0 0 30 26" aria-hidden="true"><path d="M3 24 C2 12 8 4 20 2 C21 14 15 22 3 24Z" fill="#2F7A3E"/><path d="M8 23 C12 14 19 9 28 8 C26 18 18 24 8 23Z" fill="#9CC46B"/></svg>';
  const ICON_SAVE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>';
  const ICON_REPLAY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>';

  function flagsHTML() {
    let h = '';
    for (let i = 0; i < 21; i++) {
      const t = i / 20;
      h += `<span class="flag" style="left:calc(${(t * 100).toFixed(2)}% - 17px);top:${Math.round(4 + 72 * t * (1 - t))}px;background:${FLAG_COLS[i % 6]};transform:rotate(${((t - 0.5) * -24).toFixed(1)}deg)"></span>`;
    }
    return h;
  }

  function scrapsHTML(minutes, T) {
    const hrs = Math.floor(minutes / 60), mins = minutes % 60;
    const chars = [...String(hrs), 'h', ...String(mins).padStart(2, '0'), 'm'];
    let n = 0;
    return chars.map((ch, i) => {
      const d = (2.6 + i * 0.1 + T).toFixed(2);
      if (ch === 'h' || ch === 'm') {
        const u = UNIT_STYLES[ch];
        return `<span class="sc unit pop" style="animation-delay:${d}s;background:${u.bg};transform:rotate(${u.rot}deg)">${ch}</span>`;
      }
      const s = NUM_STYLES[n++ % NUM_STYLES.length];
      return `<span class="sc num pop" style="animation-delay:${d}s;background:${s.bg};font-family:${s.font};font-weight:${s.weight};font-style:${s.italic ? 'italic' : 'normal'};font-size:${s.size}px;transform:rotate(${s.rot}deg) translateY(${s.y}px)">${ch}</span>`;
    }).join('');
  }

  function cardsHTML(s, T) {
    const d = (x) => (x + T).toFixed(2);
    const sessWord = s.sessions.typicalMinutes <= 25 ? 'sprints' : 'deep dives';
    return `
<div class="drop" style="animation-delay:${d(3.3)}s"><div class="card" style="background:#F2C9C0;transform:rotate(-2deg)">
  <span class="pin"></span>
  <p class="lbl">most tempting</p><p class="val">${esc(siteName(s.mostTempting.domain))}</p>
  <p class="hand">${s.mostTempting.tries} tries. you said no every time</p></div></div>
<div class="drop" style="animation-delay:${d(3.45)}s"><div class="card" style="background:#CFE0B4;transform:rotate(1.6deg) translateY(8px)">
  <span class="tape" style="top:-10px;right:-12px;transform:rotate(26deg)"></span>
  <p class="lbl">longest session</p><p class="val">${s.longest.minutes} min</p>
  <p class="hand">${esc(s.longest.when)}. locked in</p></div></div>
<div class="drop" style="animation-delay:${d(3.6)}s"><div class="card" style="background:#F6E7B0;transform:rotate(-1deg)">
  <span class="tape" style="top:-10px;left:14px;transform:rotate(-10deg);background:rgba(242,201,192,.9)"></span>
  ${s.streak.isBest ? '<span class="badge">NEW<br>BEST</span>' : ''}
  <p class="lbl">focus streak</p><p class="val">${s.streak.days} day${s.streak.days === 1 ? '' : 's'}</p>
  <p class="hand">${s.streak.isBest ? 'your longest yet' : 'keep it going'}</p></div></div>
<div class="drop" style="animation-delay:${d(3.75)}s"><div class="card" style="background:#FFFFFF;transform:rotate(2deg) translateY(6px)">
  <span class="tape" style="top:-10px;left:50%;margin-left:-32px;transform:rotate(3deg);background:rgba(207,224,180,.9)"></span>
  <p class="lbl">sessions</p><p class="val">${s.sessions.count}</p>
  <p class="hand">mostly ${s.sessions.typicalMinutes} min ${sessWord}</p></div></div>`;
  }

  function raysHTML(T) {
    let h = '';
    for (let i = 0; i < 16; i++) {
      h += `<span class="ray${i % 2 ? ' far' : ''}" style="transform:rotate(${-75 + i * 10}deg)"><i style="background:${COLS[(i + 2) % 8]};animation-delay:${(2.35 + T).toFixed(2)}s"></i></span>`;
    }
    return h;
  }

  function confettiHTML(T) {
    let h = '';
    for (let i = 0; i < 44; i++) {
      h += `<span class="cf${rnd(i, 7) > 0.5 ? '' : ' b'}" style="left:${(rnd(i, 1) * 100).toFixed(1)}%;width:${8 + Math.round(rnd(i, 2) * 7)}px;height:${10 + Math.round(rnd(i, 3) * 9)}px;background:${COLS[i % 8]};animation-delay:${(2.3 + rnd(i, 4) * 3 + T).toFixed(2)}s;animation-duration:${(4 + rnd(i, 5) * 3).toFixed(2)}s"></span>`;
    }
    return h;
  }

  function underHTML(period) {
    return `
<div class="under" aria-hidden="true">
  <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M22 2C30 20 8 30 24 46S70 58 52 76S40 92 60 100" stroke="#3E2A17" stroke-width="5" fill="none" vector-effect="non-scaling-stroke" stroke-dasharray="2 14" stroke-linecap="round"/></svg>
  <span class="pebble" style="left:12%;top:30%;width:26px;height:16px;background:#9A7550"></span>
  <span class="pebble" style="left:68%;top:22%;width:18px;height:12px;background:#A88563"></span>
  <span class="pebble" style="left:82%;top:58%;width:30px;height:18px;background:#8C6A48"></span>
  <span class="pebble" style="left:36%;top:66%;width:14px;height:10px;background:#A88563"></span>
  <span class="pebble" style="left:58%;top:84%;width:22px;height:14px;background:#9A7550"></span>
  <p class="dig-text">digging up your ${period}…</p>
</div>`;
  }

  // ---------- scene ----------
  // intro = true plays the full dig-up; false (period switch) starts at the surface, 2.2s later in the timeline.
  function sceneHTML(s, period, intro) {
    const T = intro ? 0 : -2.2;
    const d = (x) => (x + T).toFixed(2);
    const hrs = Math.floor(s.focusMinutes / 60), mins = s.focusMinutes % 60;
    document.title = `aside · your ${period}, dug up`;
    return `
<div class="flags drop" style="animation-delay:${d(2.1)}s" aria-hidden="true">
  <svg viewBox="0 0 100 50" preserveAspectRatio="none"><path d="M0 8Q50 44 100 8" stroke="#7A5232" stroke-width="1.5" fill="none" vector-effect="non-scaling-stroke"/></svg>
  ${flagsHTML()}
</div>

<div class="content">
  <div class="head drop" style="animation-delay:${d(2.2)}s">
    <div class="logo"><span class="tape"></span>${LEAF}<span class="word">aside</span></div>
    <span class="stamp">${esc(s.label)}</span>
    <div class="toggle" role="group" aria-label="Show my">
      <button type="button" data-period="week" aria-pressed="${period === 'week'}">week</button>
      <button type="button" data-period="month" aria-pressed="${period === 'month'}">month</button>
    </div>
  </div>
  <h1 class="pop" style="animation-delay:${d(2.45)}s">you set the internet <em>aside</em> ${s.count} times!</h1>
  <div class="scraps" role="img" aria-label="${hrs} hours ${mins} minutes">${scrapsHTML(s.focusMinutes, T)}</div>
  <p class="caption pop" style="animation-delay:${d(3.1)}s">of real, focused time. ${timeLine(s.focusMinutes)}</p>
  <div class="cards">${cardsHTML(s, T)}</div>
</div>

<div class="actions drop" style="animation-delay:${d(4)}s">
  <p>share your ${period}</p>
  <button type="button" class="btn primary" data-action="save">${ICON_SAVE}Save as image</button>
  <button type="button" class="btn secondary" data-action="replay">${ICON_REPLAY}Replay</button>
</div>

<div class="soil${intro ? '' : ' settled'}">
  <span class="grass-bumps" aria-hidden="true"></span><span class="grass" aria-hidden="true"></span>
  ${underHTML(period)}
  <span class="hole" aria-hidden="true"></span>
  <div class="burrow" aria-hidden="true">
    ${raysHTML(T)}
    <div class="window">${GOPHER.replace('{UP}', d(2.3)).replace('{HOP}', d(3.1))}</div>
    <div class="bubble pop" style="animation-delay:${d(2.9)}s"><span class="tape"></span><b>you did it!!</b></div>
  </div>
</div>

<div class="confetti" aria-hidden="true">${confettiHTML(T)}</div>`;
  }

  async function render(period, intro) {
    state.period = period;
    const s = await getStats(period);
    stage.innerHTML = sceneHTML(s, period, intro); // replacing the DOM restarts every animation
  }

  stage.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.period && b.dataset.period !== state.period) render(b.dataset.period, false);
    else if (b.dataset.action === 'replay') render(state.period, true);
    else if (b.dataset.action === 'save') window.dispatchEvent(new CustomEvent('aside:save-image', { detail: { period: state.period } }));
  });

  const start = new URLSearchParams(location.search).get('period') === 'month' ? 'month' : 'week';
  render(start, true);
})();
