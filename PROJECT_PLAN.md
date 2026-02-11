# MarketplaceWatcher — Project Plan

## Overview

A Firefox extension that lets users track Facebook Marketplace listings and get notified when prices change or items are removed/sold. Everything runs locally in the browser — no external servers, no data collection, no cost.

---

## Current Status (as of 2026-02-11)

### Completed
- [x] Phase 1: Scaffolding (manifest, icons, file structure)
- [x] Phase 2: Content script — track button, DOM parsing, SPA navigation
- [x] Phase 3: Storage layer (CRUD, settings)
- [x] Phase 4: Background polling & change detection
- [x] Phase 5: Popup UI (item list, settings panel, track by URL)
- [x] Phase 6: Notifications & badge
- [x] Phase 7: Passive detection on browse pages
- [x] Feature: Popup-based tracking (+ Track button asks content script to parse live DOM, falls back to background HTML fetch)
- [x] Feature: Track by URL paste in settings
- [x] Feature: Export/Import JSON backup
- [x] Feature: Max items cap (50)
- [x] Feature: Clear All button with custom confirm dialog
- [x] Feature: Item count display (e.g. "7 / 50 items tracked")
- [x] Feature: Support Me link (Buy Me a Coffee)

### Remaining / To Test
- [ ] Phase 8: Full testing & edge cases (see Testing section below)
- [ ] Test with freshly-installed extension (no leftover state)
- [ ] Test export → clear all → import round-trip
- [ ] Test max items cap (try tracking item #51)
- [ ] Test Clear All custom confirm dialog (Cancel does nothing, Remove clears)
- [ ] Test passive detection actually catches price changes while browsing
- [ ] Test notification click opens the correct listing
- [ ] Verify badge clears properly when popup is opened
- [ ] Test with listings that are sold/removed/pending
- [ ] Test interval warning appears below 15 minutes
- [ ] Long-running stability: does the alarm keep firing after hours/days?

### Known Bugs Fixed During Development
- Track button hidden behind Facebook's "Send seller a message" box → moved to bottom: 200px
- Track button persisted when navigating away from listing → proper cleanup on URL change
- Track button loaded late/inconsistently → retry-based injection (500ms polling, 30 attempts) + slow keep-alive (2s)
- Title showed "Marketplace" instead of listing name → findTitleElement() skips the page-level h1
- Price/image wrong (picked up sidebar items) → DOM parsing anchored from title element, walks up tree
- Meta tags stale in Facebook SPA → dropped meta tag reliance in content script
- SPA navigation from homepage not detected → content script matches all facebook.com/* pages
- Check Now took 35+ seconds for 7 items → parallel fetching for manual checks
- Check Now button stuck on "Checking..." → fire-and-forget with periodic UI refresh polling
- Popup + Track button missing price/image → asks content script for live DOM parsing, falls back to background fetch
- Native confirm() dialog cut off by popup width → custom HTML/CSS confirm dialog

---

## Core Design Decisions

- **Manual tracking**: User clicks a "Track" button injected on listing pages, or uses the popup's + Track / URL paste
- **Local-only storage**: All data stays in `browser.storage.local` — nothing leaves the browser
- **30-minute default polling**: Randomized interval (±3 min) with staggered requests to blend in as normal browsing
- **Passive detection**: Content script silently detects price changes on tracked items while the user is already browsing Facebook Marketplace — zero extra requests
- **Compact popup UI**: 300px wide, header with [+ Track] [Check now] [Settings gear], collapsible settings panel
- **Max 50 tracked items**: Prevents storage bloat and excessive polling
- **Parallel manual checks, staggered auto checks**: Manual "Check now" uses Promise.all for speed; automatic polling staggers 5s between items

---

## Architecture

### 1. Content Script (`content.js`)
- Runs on all `facebook.com/*` pages (needed for SPA navigation from homepage)
- Injects a "Track this item" button on individual listing pages (fixed position, bottom-right)
- DOM parsing strategy:
  - `findTitleElement()`: Scans h1/h2 elements, skips the page-level "Marketplace" h1
  - `parsePrice()`: Walks up from title element to find price in nearby spans (avoids sidebar)
  - `parseImage()`: Finds largest fbcdn image in listing container
  - `parseStatus()`: Checks page text for sold/removed/pending keywords
- Button injection: retry-based (500ms polling, 30 attempts) + slow keep-alive (2s interval)
- SPA navigation detection: MutationObserver + URL polling (500ms interval)
- Passive detection: On non-listing Marketplace pages, scans for tracked item links and checks prices
- Responds to `PARSE_LISTING` messages from popup for live DOM parsing

### 2. Background Script (`background.js`)
- Storage CRUD for items and settings
- Periodic polling using `browser.alarms` (~30 min default, randomized ±3 min)
- Staggered requests (5s between items) for automatic polling
- Parallel requests for manual "Check now"
- HTML parsing fallbacks for background fetch: meta tags → JSON-LD → embedded JSON patterns → fbcdn URL scanning
- Change detection: price changes, sold/removed status
- Desktop notifications via `browser.notifications`
- Badge count for unread changes
- Message handlers: TRACK_ITEM, TRACK_URL, GET_ITEM, GET_ALL_ITEMS, REMOVE_ITEM, CHECK_NOW, CLEAR_UNREAD, CLEAR_ALL_ITEMS, GET_SETTINGS, SAVE_SETTINGS, PASSIVE_UPDATE, EXPORT_DATA, IMPORT_DATA, GET_ITEM_COUNT
- Constants: MAX_TRACKED_ITEMS=50, MAX_PRICE_HISTORY=50, STAGGER_DELAY_MS=5000

### 3. Popup UI (`popup/`)
- **Header**: [+ Track] [Check now] [Settings gear] — sticky, blue background
- **Status bar**: Feedback messages (success/error/info) below header
- **Settings panel** (collapsible):
  - Track by URL input + Track button
  - Check interval (5–1440 minutes) with low-interval warning
  - Export JSON / Import JSON / Clear All buttons
  - Item count (e.g. "7 / 50 items tracked")
  - Support Me link
- **Items list**: Cards with thumbnail (44x44), title (clickable → opens listing), price, price change badge, time ago, remove button
- **Custom confirm dialog**: Overlay with Cancel/Remove buttons (replaces native confirm())
- **Sorting**: Unread changes first, then by addedAt descending
- **Visual states**: Unread (yellow bg), sold/removed (dimmed, strikethrough title)
- Width: 300px, max-height: 520px, compact typography

### 4. Storage Schema (`browser.storage.local`)
```
{
  "items": {
    "<listing_id>": {
      "url": "https://facebook.com/marketplace/item/...",
      "title": "Item name",
      "image": "thumbnail_url",
      "priceHistory": [
        { "price": 50, "timestamp": 1700000000 }
      ],
      "currentPrice": 50,
      "status": "active" | "sold" | "removed",
      "addedAt": 1700000000,
      "lastChecked": 1700000000,
      "hasUnreadChange": false
    }
  },
  "settings": {
    "checkIntervalMinutes": 30
  }
}
```

### 5. Notifications
- `browser.notifications` API for desktop notifications:
  - Price drop: "Item X dropped from $50 to $40"
  - Price increase: "Item X increased from $40 to $50"
  - Listing removed/sold: "Item X is no longer available"
- Badge count on extension icon showing number of items with unread changes
- Clicking a notification opens the listing in a new tab

---

## File Structure

```
MarketplaceWatcher/
  manifest.json          # Extension manifest (Manifest V2 for Firefox)
  background.js          # Alarms, polling, change detection, notifications
  content.js             # Track button injection, DOM reading, passive detection
  popup/
    popup.html           # Popup layout
    popup.css            # Popup styles
    popup.js             # Popup logic (display items, settings, refresh)
  icons/
    icon-48.png
    icon-96.png
  AI_CONTEXT.md
  PROJECT_PLAN.md
```

---

## Verification & Testing (Phase 8)

### Functional Tests
- Load extension in Firefox via `about:debugging` → "Load Temporary Add-on"
- Navigate to a Facebook Marketplace listing → verify "Track" button appears
- Click in-page "Track" → open popup → verify item appears with correct title, price, image
- Use popup "+ Track" button on a listing tab → verify item tracked with full data
- Paste a listing URL in settings → Track → verify item tracked (may have limited data from HTML fetch)
- Click "Check now" → verify all items refresh within a few seconds (parallel)
- Wait for automatic polling cycle → verify lastChecked updates (staggered)
- Verify price change detection: if a price changes, notification fires, badge increments, popup shows change badge
- Remove an item via X button → verify it's gone
- Clear All → confirm dialog → Remove → all items gone, empty state shown
- Clear All → Cancel → nothing happens
- Export JSON → verify file downloads with correct data
- Import JSON → verify items appear, duplicates skipped, count shown
- Set interval below 15 min → verify warning message appears
- Track 50 items → try tracking #51 → verify "Tracking limit reached" error
- Test with sold/removed listing → verify status updates, notification fires
- Navigate from facebook.com homepage to marketplace → verify track button appears
- Open popup → verify badge clears

### Edge Cases
- User not logged into Facebook → polling should fail gracefully (no crash)
- Network error during check → item.lastChecked still updates, logged to console
- Listing page structure changed by Facebook → parsing returns null, item skipped
- Extension reinstalled with no data → empty state, no errors
- Very long item titles → truncated with ellipsis in popup
- Free items ($0) → displayed correctly
- Items with no price found → "Price unknown" displayed
