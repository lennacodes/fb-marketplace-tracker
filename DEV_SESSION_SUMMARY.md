# Dev Session Summary — 2026-02-11

## What We Built

Built the entire MarketplaceWatcher Firefox extension from scratch in a single session. It tracks Facebook Marketplace listings for price changes and sold/removed events, all running locally in the browser.

**Core system:**
- Content script that injects a "Track" button on listing pages, parses listing data from the live DOM, detects SPA navigation, and passively catches price changes while browsing
- Background script handling storage, periodic polling (30min default with randomized intervals), change detection, desktop notifications, and badge counts
- Popup UI (300px wide) with item list, "+ Track" button, "Check now", collapsible settings panel

**Features added after initial build:**
- Popup-based tracking (asks content script for live DOM data, falls back to background HTML fetch)
- Track by pasting a URL in settings
- Export/Import JSON backup
- Max 50 tracked items cap
- Clear All with custom confirm dialog
- Item count display, support link

## Major Architectural Decisions

1. **Content script runs on all facebook.com pages**, not just marketplace URLs. Facebook's SPA uses pushState — if the script only matched marketplace/*, navigating from the homepage would never trigger it.

2. **DOM parsing anchors from the title element**, not the whole page. Facebook renders related listings, seller info, and sidebar items on the same page. Scanning broadly picked up wrong prices and images. The title element is found by skipping h1 elements that say "Marketplace" (the page header), then price/image are found by walking up the DOM tree from there.

3. **Button injection uses retry polling** (500ms intervals, 30 attempts) plus a slow keep-alive (2s). Facebook's SPA frequently rebuilds the DOM during navigation transitions, so a single injection attempt is unreliable.

4. **Manual checks run in parallel, automatic checks are staggered.** "Check now" uses Promise.all for speed (~2-5s for many items). Automatic polling staggers 5s between items to look like natural browsing.

5. **Custom HTML confirm dialog instead of native confirm().** The popup viewport is 300px wide — native browser dialogs get clipped and are unusable at that width.

6. **Meta tags are ignored in the content script.** Facebook's SPA doesn't update og:title, og:image, or product:price meta tags on client-side navigation. They reflect the initial page load only. The background script still uses them as one of several fallback strategies when fetching raw HTML.

## Fragile Areas

- **DOM parsing is inherently fragile.** Facebook can change their markup at any time. The title-finding heuristic (skip "Marketplace" h1, try other h1s, then h2s) and price-finding logic (walk up from title, scan spans for dollar amounts) work today but could break with a redesign. If tracking starts returning "Price unknown" or wrong titles, this is where to look.

- **Background HTML fetch gets limited data.** When the content script isn't available (e.g., user isn't on Facebook), the background script fetches raw HTML. Facebook serves minimal content in initial HTML for logged-out or non-JS requests. The multiple parsing fallbacks (meta tags → JSON-LD → embedded JSON patterns → regex) help, but URL-pasted items may still show "Price unknown" or missing images.

- **SPA navigation detection uses two mechanisms** (MutationObserver + 500ms URL poll). If Facebook changes how they handle routing, either could stop catching navigations. The URL poll is the more reliable fallback.

- **Stale item references during polling.** `pollAllItems` reads all items once, then checks each one sequentially. If the user removes an item mid-poll, the background script still tries to check it and saves it back. Not a crash risk, but could briefly resurrect a deleted item.

## Next Session Focus

1. **Phase 8 testing** — work through the checklist in PROJECT_PLAN.md. Prioritize: fresh install test, export/import round-trip, max items cap, sold/removed detection, notification click behavior.

2. **Real-world soak test** — leave the extension running for a day with 5-10 tracked items. Verify alarms keep firing, no memory leaks, notifications work after hours of idle.

3. **Edge case hardening** — test with logged-out Facebook, network errors, 404 listings. Confirm graceful degradation (no crashes, items marked as failed).
