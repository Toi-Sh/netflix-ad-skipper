# netflix-ad-skipper

Chrome extension that uses a **Mute, Hide, and Fast-Forward** strategy to bypass ads on streaming platforms (Netflix and Disney+ style SPAs). It does not block network requests, so playback and telemetry remain intact.

Built with [Plasmo](https://docs.plasmo.com/), TypeScript, and React.

## Features

- **Duration heuristic**: Treats videos with duration &lt; 90s as ads and fast-forwards (16x), mutes, and hides them.
- **DOM fallback**: Optional remote config of CSS selectors for ad containers; when found, same bypass is applied.
- **UI marker fallback**: Detects Netflix/Disney+ ad labels and overlays when duration-based detection is not enough.
- **Remote config**: Fetches selectors from `https://chilltown.co/ad-selectors.json` (cache in `chrome.storage.local`, refresh every 12 hours).
- **Popup**: Toggle extension on/off and see last config update time.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Run in dev or build:
   ```bash
   npm run dev    # build to build/chrome-mv3-dev
   npm run build  # production build
   ```
3. Load in Chrome: open `chrome://extensions`, enable **Developer mode**, **Load unpacked**, and select the `build/chrome-mv3-dev` (or `build/chrome-mv3-prod`) folder.

## Remote config (optional)

Host `ad-selectors.json` at `https://chilltown.co/ad-selectors.json` (e.g. via GitHub Pages). Use `ad-selectors.example.json` as a template:

```json
{
  "adContainers": [".obfuscated-class-1", "[data-uia='ad-badge']"],
  "skipButtons": [".skip-ad-btn"]
}
```

If the fetch fails, the extension keeps using the last cached config.

## Permissions

- **scripting**, **storage**, **alarms**: config fetch, cache, and content script.
- **Hosts**: `*://*.netflix.com/*`, `*://*.disneyplus.com/*`, `https://chilltown.co/*`.

## Instructions reference

Implementation follows `instrcutions.md` in this repo (configuration, background worker, content script detection layers, bypass/recovery, error handling, and popup UI).
