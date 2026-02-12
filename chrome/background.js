// FB Marketplace Tracker — Background Script (Chrome MV3)
// Handles: storage, polling, change detection, notifications, badge, messaging
// Note: Runs as a service worker — no DOM/DOMParser access.

(function () {
  "use strict";

  const ALARM_NAME = "mw-poll";
  const DEFAULT_INTERVAL = 30; // minutes
  const MAX_PRICE_HISTORY = 50;
  const MAX_TRACKED_ITEMS = 50;
  const STAGGER_DELAY_MS = 5000; // 5s between item checks

  // ========== Storage Layer ==========

  async function getItems() {
    const data = await chrome.storage.local.get("items");
    return data.items || {};
  }

  async function getItem(listingId) {
    const items = await getItems();
    return items[listingId] || null;
  }

  async function saveItem(listingId, itemData) {
    const items = await getItems();
    items[listingId] = itemData;
    await chrome.storage.local.set({ items });
  }

  async function removeItem(listingId) {
    const items = await getItems();
    delete items[listingId];
    await chrome.storage.local.set({ items });
  }

  async function getSettings() {
    const data = await chrome.storage.local.get("settings");
    const defaults = { checkIntervalMinutes: DEFAULT_INTERVAL, notificationsEnabled: true };
    return Object.assign(defaults, data.settings);
  }

  async function saveSettings(settings) {
    await chrome.storage.local.set({ settings });
  }

  // ========== Badge ==========

  async function updateBadge() {
    const items = await getItems();
    let unreadCount = 0;
    for (const id of Object.keys(items)) {
      if (items[id].hasUnreadChange) unreadCount++;
    }
    if (unreadCount > 0) {
      chrome.action.setBadgeText({ text: String(unreadCount) });
      chrome.action.setBadgeBackgroundColor({ color: "#e53935" });
    } else {
      chrome.action.setBadgeText({ text: "" });
    }
  }

  async function clearUnreadChanges() {
    const items = await getItems();
    let changed = false;
    for (const id of Object.keys(items)) {
      if (items[id].hasUnreadChange) {
        items[id].hasUnreadChange = false;
        changed = true;
      }
    }
    if (changed) {
      await chrome.storage.local.set({ items });
      await updateBadge();
    }
  }

  // ========== Notifications ==========

  async function notifyPriceChange(item, oldPrice, newPrice) {
    const settings = await getSettings();
    if (!settings.notificationsEnabled) return;
    const direction = newPrice < oldPrice ? "dropped" : "increased";
    const title =
      newPrice < oldPrice ? "Price Drop!" : "Price Increase";
    chrome.notifications.create(`mw-price-${item.listingId}-${Date.now()}`, {
      type: "basic",
      title,
      message: `${item.title} ${direction} from $${oldPrice} to $${newPrice}`,
      iconUrl: "icons/icon-96.png",
    });
  }

  async function notifyRemoved(item) {
    const settings = await getSettings();
    if (!settings.notificationsEnabled) return;
    chrome.notifications.create(`mw-removed-${item.listingId}-${Date.now()}`, {
      type: "basic",
      title: "Listing Unavailable",
      message: `${item.title} is no longer available`,
      iconUrl: "icons/icon-96.png",
    });
  }

  // ========== Polling & Change Detection ==========

  async function setupAlarm() {
    const settings = await getSettings();
    await chrome.alarms.clear(ALARM_NAME);
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: settings.checkIntervalMinutes });
  }

  async function fetchListingData(url) {
    // Fetch the listing page using the user's existing Facebook session
    const response = await fetch(url, {
      credentials: "include",
      headers: {
        Accept: "text/html",
      },
    });

    if (!response.ok) {
      if (response.status === 404) {
        return { status: "removed", currentPrice: null };
      }
      throw new Error(`HTTP ${response.status}`);
    }

    const html = await response.text();
    return parseListingHtml(html, url);
  }

  // --- HTML entity decoder for regex-extracted meta tag content ---
  function decodeHtmlEntities(str) {
    return str
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(num));
  }

  // --- Pure regex HTML parser (no DOMParser — service worker compatible) ---
  function parseListingHtml(html, url) {
    // Check for unavailable/sold — search raw HTML for keywords
    const lowerHtml = html.toLowerCase();
    if (
      lowerHtml.includes("this listing is no longer available") ||
      lowerHtml.includes("no longer available") ||
      lowerHtml.includes("this item has sold")
    ) {
      return { status: "removed", currentPrice: null };
    }
    if (lowerHtml.includes("pending") || lowerHtml.includes("sold")) {
      if (lowerHtml.includes("marked as sold") || lowerHtml.includes("item sold")) {
        return { status: "sold", currentPrice: null };
      }
    }

    // --- Parse price ---
    let currentPrice = null;

    // 1. Meta tag: <meta property="product:price:amount" content="170.00">
    //    Attributes can appear in either order.
    const metaPriceMatch =
      html.match(/<meta[^>]+property=["']product:price:amount["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']product:price:amount["']/i);
    if (metaPriceMatch) {
      currentPrice = parseFloat(metaPriceMatch[1]);
    }

    // 2. JSON-LD structured data
    if (currentPrice === null) {
      const jsonLdRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
      let jsonMatch;
      while ((jsonMatch = jsonLdRegex.exec(html)) !== null) {
        try {
          const data = JSON.parse(jsonMatch[1]);
          const offer = data.offers || data;
          if (offer.price !== undefined) {
            currentPrice = parseFloat(offer.price);
            break;
          }
        } catch (e) { /* ignore */ }
      }
    }

    // 3. Embedded JSON in script tags — Facebook stores listing data as JSON
    //    in inline scripts. Discounted items have multiple "amount" values
    //    (sale price + original price), so we use context-aware matching first.
    if (currentPrice === null) {
      const contextMatch = html.match(/(?:listing_price|current_price|sale_price)"\s*:\s*\{\s*"amount"\s*:\s*"(\d+\.\d{2})"/);
      if (contextMatch) {
        currentPrice = parseFloat(contextMatch[1]);
      } else {
        const allMatches = [...html.matchAll(/"amount"\s*:\s*"(\d+\.\d{2})"/g)];
        if (allMatches.length > 0) {
          const prices = allMatches.map(m => parseFloat(m[1])).filter(p => p > 0);
          if (prices.length > 0) {
            currentPrice = Math.min(...prices);
          }
        }
      }
    }

    // 4. Raw HTML price pattern (e.g. content="170.00" or "$170")
    if (currentPrice === null) {
      const rawPriceMatch = html.match(/price["\s:]*(?:amount["\s:]*)?["'](\d+(?:\.\d+)?)['"]/i);
      if (rawPriceMatch) {
        currentPrice = parseFloat(rawPriceMatch[1]);
      }
    }

    // --- Parse title ---
    let title = null;

    // 1. og:title meta tag (handle both attribute orderings)
    const ogTitleMatch =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
    if (ogTitleMatch) {
      title = decodeHtmlEntities(ogTitleMatch[1]).replace(/\s*\|.*$/, "").trim();
    }

    // 2. Fallback: <title> tag
    if (!title) {
      const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      if (titleTagMatch) {
        title = decodeHtmlEntities(titleTagMatch[1]).replace(/\s*[-|].*$/, "").trim();
      }
    }

    // --- Parse image ---
    let image = null;

    // 1. og:image meta tag (handle both attribute orderings)
    const ogImageMatch =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    if (ogImageMatch) {
      image = decodeHtmlEntities(ogImageMatch[1]);
    }

    // 2. Embedded image URL in raw HTML — Facebook CDN image patterns
    if (!image) {
      const imgMatch = html.match(/"image"\s*:\s*\{[^}]*"uri"\s*:\s*"(https:[^"]+fbcdn[^"]+)"/);
      if (imgMatch) {
        image = imgMatch[1].replace(/\\\//g, "/");
      }
    }

    // 3. Any large fbcdn image URL in the HTML
    if (!image) {
      const fbcdnMatch = html.match(/(https:\/\/[^"'\s]+?fbcdn[^"'\s]+?(?:\.jpg|\.png|\.webp)[^"'\s]*)/i);
      if (fbcdnMatch) {
        image = fbcdnMatch[1].replace(/\\\//g, "/").replace(/&amp;/g, "&");
      }
    }

    return {
      status: "active",
      currentPrice,
      title,
      image,
    };
  }

  async function checkItem(listingId, item) {
    try {
      const fetched = await fetchListingData(item.url);
      const now = Math.floor(Date.now() / 1000);

      // Status change: active → sold/removed
      if (
        item.status === "active" &&
        (fetched.status === "sold" || fetched.status === "removed")
      ) {
        item.status = fetched.status;
        item.hasUnreadChange = true;
        await notifyRemoved({ ...item, listingId });
      }
      // Price change
      else if (
        fetched.currentPrice !== null &&
        item.currentPrice !== null &&
        fetched.currentPrice !== item.currentPrice
      ) {
        const oldPrice = item.currentPrice;
        item.priceHistory.push({ price: fetched.currentPrice, timestamp: now });
        if (item.priceHistory.length > MAX_PRICE_HISTORY) {
          item.priceHistory = item.priceHistory.slice(-MAX_PRICE_HISTORY);
        }
        item.currentPrice = fetched.currentPrice;
        item.hasUnreadChange = true;
        await notifyPriceChange({ ...item, listingId }, oldPrice, fetched.currentPrice);
      }

      // Update title/image if we got better data
      if (fetched.title && fetched.title !== item.title) {
        item.title = fetched.title;
      }
      if (fetched.image && fetched.image !== item.image) {
        item.image = fetched.image;
      }

      item.lastChecked = now;
      await saveItem(listingId, item);
    } catch (err) {
      console.warn(`[FB Marketplace Tracker] Failed to check item ${listingId}:`, err.message);
      // Update lastChecked even on failure so we know we tried
      item.lastChecked = Math.floor(Date.now() / 1000);
      await saveItem(listingId, item);
    }
  }

  async function pollAllItems(manual = false) {
    try {
      const items = await getItems();
      const activeIds = Object.keys(items).filter(
        (id) => items[id].status === "active"
      );

      if (activeIds.length === 0) return;

      if (manual) {
        // Manual "Check now" — fetch all in parallel for speed
        await Promise.all(activeIds.map((id) => checkItem(id, items[id])));
      } else {
        // Automatic polling — stagger requests to look like natural browsing
        for (let i = 0; i < activeIds.length; i++) {
          const id = activeIds[i];
          await checkItem(id, items[id]);
          if (i < activeIds.length - 1) {
            await new Promise((r) => setTimeout(r, STAGGER_DELAY_MS));
          }
        }
      }

      await updateBadge();
    } catch (err) {
      console.warn("[FB Marketplace Tracker] Poll failed:", err.message);
    }
  }

  // ========== Message Handling ==========

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const handler = messageHandlers[message.type];
    if (handler) {
      // Return a promise for async handlers
      handler(message, sender).then(sendResponse);
      return true; // Keep message channel open for async response
    }
    sendResponse({ error: "Unknown message type" });
  });

  const messageHandlers = {
    async GET_ITEM(message) {
      const item = await getItem(message.listingId);
      return { item };
    },

    async GET_ALL_ITEMS() {
      const items = await getItems();
      return { items };
    },

    async REMOVE_ITEM(message) {
      await removeItem(message.listingId);
      await updateBadge();
      return { success: true };
    },

    async CHECK_NOW() {
      // Fire off polling in parallel mode without waiting — respond immediately
      pollAllItems(true);
      return { success: true };
    },

    async CLEAR_UNREAD() {
      await clearUnreadChanges();
      return { success: true };
    },

    async CLEAR_ALL_ITEMS() {
      await chrome.storage.local.set({ items: {} });
      await updateBadge();
      return { success: true };
    },

    async GET_SETTINGS() {
      const settings = await getSettings();
      return { settings };
    },

    async SAVE_SETTINGS(message) {
      const settings = message.settings;
      await saveSettings(settings);
      // Re-setup alarm with new interval
      await setupAlarm();
      return { success: true };
    },

    async PASSIVE_UPDATE(message) {
      const { listingId, newPrice } = message;
      const item = await getItem(listingId);
      if (!item || item.status !== "active") return { success: false };
      if (item.currentPrice === newPrice) return { success: false };

      const oldPrice = item.currentPrice;
      const now = Math.floor(Date.now() / 1000);
      item.priceHistory.push({ price: newPrice, timestamp: now });
      if (item.priceHistory.length > MAX_PRICE_HISTORY) {
        item.priceHistory = item.priceHistory.slice(-MAX_PRICE_HISTORY);
      }
      item.currentPrice = newPrice;
      item.hasUnreadChange = true;
      item.lastChecked = now;
      await saveItem(listingId, item);
      await updateBadge();
      await notifyPriceChange(
        { ...item, listingId },
        oldPrice,
        newPrice
      );
      return { success: true };
    },

    async TRACK_URL(message) {
      const { url } = message;
      const match = url.match(/\/marketplace\/item\/(\d+)/);
      if (!match) return { success: false, error: "invalid_url" };
      const listingId = match[1];

      const items = await getItems();
      if (items[listingId]) return { success: false, error: "already_tracked" };
      if (Object.keys(items).length >= MAX_TRACKED_ITEMS) {
        return { success: false, error: "max_items" };
      }

      try {
        const cleanUrl = `https://www.facebook.com/marketplace/item/${listingId}/`;
        const fetched = await fetchListingData(cleanUrl);
        const now = Math.floor(Date.now() / 1000);
        const item = {
          url: cleanUrl,
          title: fetched.title || "Unknown item",
          image: fetched.image || "",
          priceHistory: [{ price: fetched.currentPrice, timestamp: now }],
          currentPrice: fetched.currentPrice,
          status: fetched.status || "active",
          addedAt: now,
          lastChecked: now,
          hasUnreadChange: false,
        };
        await saveItem(listingId, item);
        return { success: true };
      } catch (e) {
        return { success: false, error: "fetch_failed" };
      }
    },

    async EXPORT_DATA() {
      const items = await getItems();
      const settings = await getSettings();
      return { items, settings };
    },

    async IMPORT_DATA(message) {
      const importItems = message.items || {};
      const existing = await getItems();
      let imported = 0;
      let skipped = 0;

      for (const [id, item] of Object.entries(importItems)) {
        if (existing[id]) {
          skipped++;
          continue;
        }
        if (Object.keys(existing).length + imported >= MAX_TRACKED_ITEMS) {
          skipped++;
          continue;
        }
        existing[id] = item;
        imported++;
      }

      await chrome.storage.local.set({ items: existing });
      return { success: true, imported, skipped };
    },

    async GET_ITEM_COUNT() {
      const items = await getItems();
      return { count: Object.keys(items).length, max: MAX_TRACKED_ITEMS };
    },
  };

  // ========== Alarm Listener ==========

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) {
      pollAllItems();
    }
  });

  // ========== Notification Click ==========

  chrome.notifications.onClicked.addListener((notificationId) => {
    // Extract listing ID from notification ID if possible
    const match = notificationId.match(/mw-(?:price|removed)-(\d+)/);
    if (match) {
      const listingId = match[1];
      chrome.tabs.create({
        url: `https://www.facebook.com/marketplace/item/${listingId}/`,
      });
    }
  });

  // ========== Keyboard Shortcut ==========

  function sendToast(tabId, message, toastType = "info") {
    chrome.tabs.sendMessage(tabId, { type: "SHOW_TOAST", message, toastType }).catch(() => {});
  }

  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== "track-current-listing") return;

    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      if (!tab || !tab.url) return;

      const urlMatch = tab.url.match(/\/marketplace\/item\/(\d+)/);
      if (!urlMatch) {
        sendToast(tab.id, "Navigate to a Marketplace listing first.", "error");
        return;
      }

      const result = await messageHandlers.TRACK_URL({ url: tab.url });
      if (result && result.success) {
        sendToast(tab.id, "Item tracked! You'll be notified of changes.", "success");
      } else if (result && result.error === "already_tracked") {
        sendToast(tab.id, "This item is already being tracked.");
      } else if (result && result.error === "max_items") {
        sendToast(tab.id, "Tracking limit reached (50 items). Remove some first.", "error");
      } else {
        sendToast(tab.id, "Failed to track. Please try again.", "error");
      }
    } catch (e) {
      console.warn("[FB Marketplace Tracker] Keyboard shortcut error:", e.message);
    }
  });

  // ========== Init ==========

  async function init() {
    await updateBadge();
    await setupAlarm();

    // Check if items are overdue from browser being closed
    const settings = await getSettings();
    const items = await getItems();
    const now = Math.floor(Date.now() / 1000);
    const intervalSec = settings.checkIntervalMinutes * 60;
    const overdue = Object.values(items).some(
      (item) => item.status === "active" && (now - (item.lastChecked || 0)) >= intervalSec
    );
    if (overdue) {
      pollAllItems();
    }
  }

  init();
})();
