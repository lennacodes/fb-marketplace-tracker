# FB Marketplace Tracker Manual Testing Checklist

Use this checklist before every release. The extension interacts with Facebook's live DOM, which can change without notice, so manual testing is critical.

## Setup

### Firefox
1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on**
3. Select `manifest.json` from the project root

### Chrome
1. Open `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select the `chrome/` folder

---

## Tracking Items

### Floating Button (Content Script)
- [ ] Navigate to a Marketplace listing — "Track this item" button appears
- [ ] Click button — item is saved, button changes to "Tracking"
- [ ] Click "Tracking" button — item is untracked, button reverts
- [ ] Navigate away from listing — button disappears
- [ ] Navigate to a different listing — button updates for the new listing
- [ ] Button persists through Facebook SPA navigation (no page reload)

### Popup — Track Button
- [ ] Click "Track" while on a Marketplace listing — item is added
- [ ] Click "Track" while NOT on a listing — error message shown
- [ ] Tracking an already-tracked item — "already tracked" message shown

### Popup — Track by URL
- [ ] Open settings, paste a valid Marketplace URL — item is tracked
- [ ] Paste an invalid URL — "Invalid Marketplace URL" error shown
- [ ] Paste URL of already-tracked item — "already tracked" message

### Keyboard Shortcut
- [ ] Press **Alt+T** on a Marketplace listing — toast confirms tracking
- [ ] Press **Alt+T** on a non-listing page — toast shows error
- [ ] Press **Alt+T** for already-tracked item — toast says already tracked

### Tracking Limit
- [ ] Track 50 items — "limit reached" message when trying to add more
- [ ] Remove an item, then track again — works normally

---

## Price Checking

### Automatic Polling
- [ ] Set check interval to 5 minutes, wait — items are checked automatically
- [ ] Verify "Checked X ago" timestamp updates in popup after a poll

### Manual Check
- [ ] Click "Check now" in popup — button shows "Checking..."
- [ ] Items update with fresh timestamps after check completes
- [ ] Button re-enables after all items are checked

### Price Changes
- [ ] If a tracked item's price changes — price change badge shows (arrow + amount)
- [ ] Price drop — green down arrow shown
- [ ] Price increase — red up arrow shown
- [ ] Unread indicator (dot/highlight) appears on items with changes
- [ ] Opening popup clears unread indicators

### Passive Detection
- [ ] Browse Marketplace (not on a specific listing) — if a tracked item appears in results and its price differs, the extension detects the change

---

## Notifications

- [ ] Enable notifications in settings
- [ ] Price change triggers a desktop notification with item name and prices
- [ ] Sold/removed item triggers a notification
- [ ] Clicking a notification opens the listing in a new tab
- [ ] Disable notifications — no notifications sent

---

## Item Status

- [ ] Active item shows current price
- [ ] Sold item shows "Sold" badge
- [ ] Removed/unavailable item shows "Removed" badge
- [ ] Items with unread changes sort to the top of the list

---

## Settings

- [ ] **Check interval** — change value, "Saved" confirmation appears
- [ ] Values below 5 are clamped to 5
- [ ] Values below 15 show a warning ("frequent checks may look like bot activity")
- [ ] **Notifications toggle** — persists across popup open/close

---

## Export / Import

- [ ] **Export** — downloads a JSON file with all tracked items and settings
- [ ] **Import** — opens import tab, select a previously exported JSON file
- [ ] Imported items appear in popup (duplicates are skipped)
- [ ] Import with invalid JSON — shows error message

---

## Clear All

- [ ] Click "Clear All" — confirmation dialog appears
- [ ] Cancel — nothing happens
- [ ] Confirm — all items removed, empty state shown

---

## Badge

- [ ] Items with unread changes — badge shows unread count on extension icon
- [ ] Open popup (clears unread) — badge disappears
- [ ] No unread items — no badge shown

---

## Persistence

All data should survive browser restart:
- [ ] Tracked items
- [ ] Price history
- [ ] Settings (interval, notifications toggle)
- [ ] Unread change state

---

## Edge Cases

- [ ] Very long item titles — truncated in popup, not overflowing
- [ ] Item with no price — shows "Price unknown"
- [ ] Item image fails to load — placeholder/fallback shown
- [ ] Facebook not logged in — fetch may fail, no crash
- [ ] Browser was closed for hours — overdue items are checked on startup

---

## Cross-Browser

- [ ] All features work in **Firefox** (Manifest V2, `browser.*` APIs)
- [ ] All features work in **Chrome** (Manifest V3, `chrome.*` APIs, service worker)
- [ ] Popup renders correctly in both browsers
- [ ] Notifications work in both browsers
