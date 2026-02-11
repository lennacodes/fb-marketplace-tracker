# AI_CONTEXT.md

## Project Goal
Monitor Facebook Marketplace listings and notify user when:
- Price changes (up or down)
- Listing is sold or removed

## Current State
All core features implemented and working. In Phase 8 (testing & edge cases).

## Constraints
- Firefox extension (Manifest V2)
- Minimal, compact UI (300px popup width)
- Local storage only (`browser.storage.local`) — no external servers
- Max 50 tracked items, max 50 price history entries per item
- No data collection, no cost to user

## Tech Stack
- JavaScript (extension logic — content script, background script, popup)
- HTML/CSS (popup UI)
- Browser APIs: storage, alarms, notifications, tabs, runtime messaging

## Key Architecture Notes
- Content script runs on ALL `facebook.com/*` pages (not just marketplace/*) to handle SPA navigation
- DOM parsing anchors from the listing title element (skips page-level "Marketplace" h1) to avoid reading sidebar/related item data
- Button injection uses retry polling (500ms, 30 attempts) + keep-alive because Facebook's SPA rebuilds DOM frequently
- SPA navigation detected via MutationObserver + URL polling interval (500ms)
- Manual "Check now" fetches all items in parallel; automatic polling staggers 5s between items
- Popup's "+ Track" button asks the content script for live DOM parsing first, falls back to background HTML fetch
- Background HTML parsing has multiple fallback strategies (meta tags → JSON-LD → embedded JSON → regex patterns)
- Custom HTML confirm dialog instead of native confirm() (popup viewport clips native dialogs)

## File Map
- `manifest.json` — extension manifest, permissions, content/background script declarations
- `background.js` — storage CRUD, polling, change detection, notifications, badge, all message handlers
- `content.js` — track button injection, DOM parsing, passive detection, SPA nav handling
- `popup/popup.html` — popup layout (header, settings panel, item list, confirm dialog)
- `popup/popup.css` — all popup styles (300px width, compact layout)
- `popup/popup.js` — popup logic (rendering, tracking, settings, export/import, clear all)
- `icons/icon-48.png`, `icons/icon-96.png` — extension icons

## AI Rules / Style
- Only modify code explicitly asked about
- Explain all changes
- Keep structure simple
- Incremental updates only
