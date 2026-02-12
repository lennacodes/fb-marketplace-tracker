// FB Marketplace Tracker — Content Script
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

  // --- DOM Helpers ---
  //
  // findTitleElement() is used by the button keep-alive to detect when
  // a listing panel has closed (title disappears = listing no longer visible).
  // The page-level h1 says "Marketplace"; the listing title is a second h1/h2.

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
    const url = window.location.href;
    const listingId = getListingIdFromUrl(url);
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

    btn.disabled = true;
    btn.textContent = "Saving...";

    const result = await browser.runtime.sendMessage({
      type: "TRACK_URL",
      url,
    });

    btn.disabled = false;
    if (result && result.success) {
      updateButtonState(btn, true);
      showToast("Item tracked! You'll be notified of changes.", "success");
    } else if (result && result.error === "max_items") {
      btn.textContent = "Track this item";
      showToast("Tracking limit reached (50 items). Remove some items first.", "error");
    } else {
      btn.textContent = "Track this item";
      showToast("Failed to save. Please try again.", "error");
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

  function showToast(message, type = "info") {
    const existing = document.getElementById("mw-toast");
    if (existing) existing.remove();

    const bg = type === "success" ? "#16a34a" : type === "error" ? "#dc2626" : "#333";
    const toast = document.createElement("div");
    toast.id = "mw-toast";
    toast.textContent = message;
    toast.style.cssText = `
      position: fixed;
      bottom: 260px;
      right: 20px;
      z-index: 10001;
      padding: 12px 20px;
      background: ${bg};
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

  // --- Message Listener (for keyboard shortcut toasts) ---

  browser.runtime.onMessage.addListener((message) => {
    if (message.type === "SHOW_TOAST") {
      showToast(message.message, message.toastType || "info");
      const btn = document.getElementById(TRACK_BUTTON_ID);
      if (btn && message.message.includes("Item tracked")) {
        updateButtonState(btn, true);
      }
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
      // Also remove if listing content is gone (panel closed but URL hasn't updated)
      if (document.getElementById(TRACK_BUTTON_ID) && !findTitleElement()) {
        removeTrackButton();
        currentListingId = null;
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

  // Safety net: remove stale track button if we're not on a listing page.
  // Catches edge cases where Facebook's SPA navigation doesn't trigger
  // our URL change detection fast enough.
  setInterval(() => {
    if (!isListingPage() && document.getElementById(TRACK_BUTTON_ID)) {
      cancelPendingInjection();
      removeTrackButton();
      currentListingId = null;
    }
  }, 1000);

  // Initial run
  onUrlChange();
})();
