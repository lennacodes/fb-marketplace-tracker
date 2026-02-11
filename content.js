// MarketplaceWatcher — Content Script
// Runs on facebook.com/marketplace/* pages
// Injects "Track" button on listing pages + passive detection on browse pages

(function () {
  "use strict";

  const TRACK_BUTTON_ID = "mw-track-button";
  let currentListingId = null;

  // --- Utility ---

  function getListingIdFromUrl(url) {
    const match = url.match(/\/marketplace\/item\/(\d+)/);
    return match ? match[1] : null;
  }

  function isListingPage() {
    return !!getListingIdFromUrl(window.location.href);
  }

  // --- DOM Parsing ---
  //
  // Key insight: Facebook's page-level h1 says "Marketplace" (the section
  // header). The actual listing title is inside a SECOND heading element,
  // typically rendered as a span within a heading or a prominent text node
  // in the listing detail panel. We find the title element first and use
  // it as an anchor to locate the price nearby.

  function findTitleElement() {
    // Strategy 1: Look for all h1 elements — skip the "Marketplace" header
    const h1s = document.querySelectorAll("h1");
    for (const h1 of h1s) {
      const text = h1.textContent.trim();
      if (text && text.length > 1 && text.length < 200 && text.toLowerCase() !== "marketplace") {
        return h1;
      }
    }

    // Strategy 2: h1 span — the listing title is often a span inside an h1
    const h1Span = document.querySelector("h1 span");
    if (h1Span) {
      const text = h1Span.textContent.trim();
      if (text && text.length > 1 && text.length < 200 && text.toLowerCase() !== "marketplace") {
        return h1Span;
      }
    }

    // Strategy 3: Try h2 elements
    const h2s = document.querySelectorAll("h2");
    for (const h2 of h2s) {
      const text = h2.textContent.trim();
      if (text && text.length > 2 && text.length < 200) {
        return h2;
      }
    }

    return null;
  }

  function parseListingData() {
    const url = window.location.href;
    const listingId = getListingIdFromUrl(url);
    if (!listingId) return null;

    const titleEl = findTitleElement();
    const title = titleEl ? titleEl.textContent.trim() : null;
    const price = parsePrice(titleEl);
    const image = parseImage(titleEl);
    const status = parseStatus();

    if (!title && price === null) return null;

    return {
      listingId,
      url: url.split("?")[0],
      title: title || "Unknown item",
      currentPrice: price,
      image: image || "",
      status,
    };
  }

  function parsePrice(titleEl) {
    const priceRegex = /(?:US\s*)?\$\s?([\d,]+(?:\.\d{2})?)/;

    if (titleEl) {
      // Walk up from the title element to find price nearby.
      // The price is typically a sibling or close ancestor's child.
      let scope = titleEl.parentElement;
      for (let depth = 0; depth < 6; depth++) {
        if (!scope) break;

        const spans = scope.querySelectorAll("span");
        for (const span of spans) {
          const text = span.textContent.trim();
          if (text.length < 2 || text.length > 20) continue;

          const match = text.match(priceRegex);
          if (match) return parseFloat(match[1].replace(/,/g, ""));

          if (/^free$/i.test(text)) return 0;
        }

        scope = scope.parentElement;
      }
    }

    // Fallback: JSON-LD structured data
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        const offer = data.offers || data;
        if (offer.price !== undefined) {
          const val = parseFloat(offer.price);
          if (!isNaN(val)) return val;
        }
      } catch (e) { /* ignore */ }
    }

    return null;
  }

  function parseImage(titleEl) {
    // Find the listing container by walking up from the title element,
    // then pick the largest image — the listing photo is always bigger
    // than profile pics, icons, etc.
    let container = titleEl;
    if (container) {
      for (let i = 0; i < 10; i++) {
        if (container.parentElement) container = container.parentElement;
      }
    } else {
      container = document.body;
    }

    const imgs = container.querySelectorAll('img[src*="fbcdn"]');
    let bestImg = null;
    let bestSize = 0;

    for (const img of imgs) {
      const w = img.naturalWidth || img.width || parseInt(img.getAttribute("width")) || 0;
      const h = img.naturalHeight || img.height || parseInt(img.getAttribute("height")) || 0;
      const size = w * h;

      if (w < 100 && h < 100) continue;
      if (size > bestSize) {
        bestSize = size;
        bestImg = img.src;
      }
    }

    return bestImg;
  }

  function parseStatus() {
    const pageText = document.body.innerText.toLowerCase();
    if (pageText.includes("this item has sold") || pageText.includes("marked as sold")) return "sold";
    if (pageText.includes("no longer available") || pageText.includes("this listing is no longer available")) return "removed";
    if (pageText.includes("sale pending") || pageText.includes("is pending")) return "sold";
    return "active";
  }

  // --- Track Button ---

  function createTrackButton(isTracked) {
    const btn = document.createElement("button");
    btn.id = TRACK_BUTTON_ID;
    btn.style.cssText = `
      position: fixed;
      bottom: 200px;
      right: 20px;
      z-index: 10000;
      padding: 12px 24px;
      border: none;
      border-radius: 8px;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 2px 12px rgba(0,0,0,0.3);
      transition: all 0.2s ease;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    `;

    if (isTracked) {
      btn.textContent = "\u2713 Tracking";
      btn.style.background = "#e8f5e9";
      btn.style.color = "#2e7d32";
      btn.title = "This item is being tracked. Click to untrack.";
    } else {
      btn.textContent = "Track this item";
      btn.style.background = "#4267B2";
      btn.style.color = "#fff";
      btn.title = "Start tracking price changes for this item";
    }

    btn.addEventListener("mouseenter", () => {
      btn.style.transform = "scale(1.05)";
    });
    btn.addEventListener("mouseleave", () => {
      btn.style.transform = "scale(1)";
    });

    btn.addEventListener("click", () => handleTrackClick(btn));
    return btn;
  }

  async function handleTrackClick(btn) {
    const listingId = getListingIdFromUrl(window.location.href);
    if (!listingId) return;

    const response = await browser.runtime.sendMessage({
      type: "GET_ITEM",
      listingId,
    });

    if (response && response.item) {
      await browser.runtime.sendMessage({
        type: "REMOVE_ITEM",
        listingId,
      });
      updateButtonState(btn, false);
      return;
    }

    const data = parseListingData();
    if (!data) {
      showToast("Could not read listing data. Try refreshing the page.");
      return;
    }

    btn.disabled = true;
    btn.textContent = "Saving...";

    const result = await browser.runtime.sendMessage({
      type: "TRACK_ITEM",
      data,
    });

    btn.disabled = false;
    if (result && result.success) {
      updateButtonState(btn, true);
      showToast("Item tracked! You'll be notified of changes.");
    } else if (result && result.error === "max_items") {
      btn.textContent = "Track this item";
      showToast("Tracking limit reached (50 items). Remove some items first.");
    } else {
      btn.textContent = "Track this item";
      showToast("Failed to save. Please try again.");
    }
  }

  function updateButtonState(btn, isTracked) {
    if (isTracked) {
      btn.textContent = "\u2713 Tracking";
      btn.style.background = "#e8f5e9";
      btn.style.color = "#2e7d32";
      btn.title = "This item is being tracked. Click to untrack.";
    } else {
      btn.textContent = "Track this item";
      btn.style.background = "#4267B2";
      btn.style.color = "#fff";
      btn.title = "Start tracking price changes for this item";
    }
  }

  function showToast(message) {
    const existing = document.getElementById("mw-toast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.id = "mw-toast";
    toast.textContent = message;
    toast.style.cssText = `
      position: fixed;
      bottom: 260px;
      right: 20px;
      z-index: 10001;
      padding: 12px 20px;
      background: #333;
      color: #fff;
      border-radius: 8px;
      font-size: 14px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      box-shadow: 0 2px 12px rgba(0,0,0,0.3);
      opacity: 0;
      transition: opacity 0.3s ease;
    `;
    document.body.appendChild(toast);
    requestAnimationFrame(() => { toast.style.opacity = "1"; });
    setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

  // --- Message Listener (for popup "Track" button) ---

  browser.runtime.onMessage.addListener((message) => {
    if (message.type === "PARSE_LISTING") {
      const data = parseListingData();
      return Promise.resolve({ data });
    }
  });

  // --- Passive Detection ---

  async function runPassiveDetection() {
    if (isListingPage()) return;

    let result;
    try {
      result = await browser.runtime.sendMessage({ type: "GET_ALL_ITEMS" });
    } catch (e) { return; }
    if (!result || !result.items) return;

    const trackedItems = result.items;
    const trackedIds = Object.keys(trackedItems);
    if (trackedIds.length === 0) return;

    const links = document.querySelectorAll('a[href*="/marketplace/item/"]');
    for (const link of links) {
      const id = getListingIdFromUrl(link.href);
      if (!id || !trackedItems[id]) continue;

      const tracked = trackedItems[id];
      if (tracked.status !== "active") continue;

      const card = link.closest("div");
      if (!card) continue;

      const priceRegex = /\$\s?([\d,]+(?:\.\d{2})?)/;
      const spans = card.querySelectorAll("span");
      for (const span of spans) {
        const match = span.textContent.match(priceRegex);
        if (match) {
          const newPrice = parseFloat(match[1].replace(/,/g, ""));
          if (newPrice !== tracked.currentPrice && tracked.currentPrice !== null) {
            browser.runtime.sendMessage({
              type: "PASSIVE_UPDATE",
              listingId: id,
              newPrice,
            });
          }
          break;
        }
      }
    }
  }

  // --- Initialization ---

  let injectionTimer = null;
  let keepAliveTimer = null;
  let urlPollTimer = null;

  function removeTrackButton() {
    const existing = document.getElementById(TRACK_BUTTON_ID);
    if (existing) existing.remove();
    const toast = document.getElementById("mw-toast");
    if (toast) toast.remove();
  }

  function cancelPendingInjection() {
    if (injectionTimer) {
      clearInterval(injectionTimer);
      injectionTimer = null;
    }
    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
  }

  async function injectTrackButton() {
    const listingId = getListingIdFromUrl(window.location.href);
    if (!listingId) return;

    // Don't re-inject if button already exists for this listing
    const existing = document.getElementById(TRACK_BUTTON_ID);
    if (existing && currentListingId === listingId) return;
    if (existing) existing.remove();

    let isTracked = false;
    try {
      const response = await browser.runtime.sendMessage({
        type: "GET_ITEM",
        listingId,
      });
      isTracked = !!(response && response.item);
    } catch (e) {
      return;
    }

    // Verify we're still on the same listing before appending
    if (getListingIdFromUrl(window.location.href) !== listingId) return;

    const btn = createTrackButton(isTracked);
    document.body.appendChild(btn);
    currentListingId = listingId;
  }

  function startButtonKeepAlive() {
    cancelPendingInjection();

    // Inject immediately on first call
    injectTrackButton();

    let attempts = 0;
    const maxAttempts = 30; // Try for ~15 seconds

    injectionTimer = setInterval(() => {
      attempts++;

      if (!isListingPage()) {
        cancelPendingInjection();
        removeTrackButton();
        return;
      }

      if (!document.getElementById(TRACK_BUTTON_ID)) {
        injectTrackButton();
      }

      if (attempts >= maxAttempts && document.getElementById(TRACK_BUTTON_ID)) {
        clearInterval(injectionTimer);
        injectionTimer = null;
        startSlowKeepAlive();
      }
    }, 500);
  }

  function startSlowKeepAlive() {
    keepAliveTimer = setInterval(() => {
      if (!isListingPage()) {
        cancelPendingInjection();
        removeTrackButton();
        return;
      }
      if (!document.getElementById(TRACK_BUTTON_ID)) {
        injectTrackButton();
      }
    }, 2000);
  }

  function onUrlChange() {
    cancelPendingInjection();

    if (isListingPage()) {
      startButtonKeepAlive();
    } else {
      removeTrackButton();
      currentListingId = null;
      setTimeout(runPassiveDetection, 3000);
    }
  }

  // --- SPA Navigation Detection ---
  // Use BOTH a MutationObserver AND a URL poll timer.
  // Facebook's SPA uses history.pushState which doesn't always trigger
  // DOM mutations immediately, so the poll catches what the observer misses.

  let lastUrl = window.location.href;

  function checkUrlChanged() {
    const currentUrl = window.location.href;
    if (currentUrl !== lastUrl) {
      lastUrl = currentUrl;
      onUrlChange();
    }
  }

  // MutationObserver for DOM-triggered navigations
  const observer = new MutationObserver(checkUrlChanged);
  observer.observe(document.body, { childList: true, subtree: true });

  // Polling fallback — catches pushState navigations the observer may miss
  urlPollTimer = setInterval(checkUrlChanged, 500);

  // Initial run
  onUrlChange();
})();
