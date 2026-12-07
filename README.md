# aside

A Chrome extension for blocking distracting sites and setting a focus timer.

## Features

- **Block sites** — add a domain or paste any link; aside strips it to the bare domain and blocks all traffic to it.
- **Pause a site** — toggle the switch on any site card to unblock it temporarily without removing it from your list.
- **Schedule** — set start and end times so blocking only runs during your chosen hours.
- **Focus timer** — pick a preset (5 – 120 min) or use the slider, start a session, and get a system notification when time is up.
- **Save for later** — when a blocked page loads, hit *Save for later* to bookmark it; saved links appear in the popup after the timer ends.
- **Allow for 5 min** — snooze a single blocked page for five minutes without touching your block list.

## Loading the extension in Chrome

1. Clone or download this repo.
2. Open Chrome and go to `chrome://extensions`.
3. Enable **Developer mode** (toggle, top-right).
4. Click **Load unpacked** and select the **`aside`** folder (the one that contains `manifest.json`).
5. The aside icon appears in your toolbar — click it to open the popup.

After making local code changes, go back to `chrome://extensions` and click **Reload** (↺) under the aside card to pick up the changes.

## Project structure

```
manifest.json      — extension manifest (MV3)
background.js      — service worker: blocking rules, alarms, temp-allow logic
popup.html / .js / .css  — main popup UI (Block, Timer, About tabs)
blocked.html / .js / .css — full-page blocked screen
icons/             — extension icons (16, 48, 128 px)
```

## License

MIT © [Alexandra Wong](https://github.com/alex-wong9)
