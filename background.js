// MarketplaceWatcher — Background Script
// Handles: storage, polling, change detection, notifications, badge, messaging

(function () {
  "use strict";

  const ALARM_NAME = "mw-poll";
  const DEFAULT_INTERVAL = 30; // minutes
  const MAX_PRICE_HISTORY = 50;
  const MAX_TRACKED_ITEMS = 50;
  const STAGGER_DELAY_MS = 5000; // 5s between item checks

  // ========== Storage Layer ==========

  async function getItems() {
    const data = await browser.storage.local.get("items");
    return data.items || {};
  }

  async function getItem(listingId) {
    const items = await getItems();
    return items[listingId] || null;
  }

  async function saveItem(listingId, itemData) {
    const items = await getItems();
    items[listingId] = itemData;
    await browser.storage.local.set({ items });
  }

  async function removeItem(listingId) {
    const items = await getItems();
    delete items[listingId];
    await browser.storage.local.set({ items });
  }

  async function getSettings() {
    const data = await browser.storage.local.get("settings");
    return data.settings || { checkIntervalMinutes: DEFAULT_INTERVAL };
  }

  async function saveSettings(settings) {
    await browser.storage.local.set({ settings });
  }

  // ========== Badge ==========

  async function updateBadge() {
    const items = await getItems();
    let unreadCount = 0;
    for (const id of Object.keys(items)) {
      if (items[id].hasUnreadChange) unreadCount++;
    }
    if (unreadCount > 0) {
      browser.browserAction.setBadgeText({ text: String(unreadCount) });
      browser.browserAction.setBadgeBackgroundColor({ color: "#e53935" });
    } else {
      browser.browserAction.setBadgeText({ text: "" });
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
      await browser.storage.local.set({ items });
      await updateBadge();
    }
  }

  // ========== Notifications ==========

  function notifyPriceChange(item, oldPrice, newPrice) {
    const direction = newPrice < oldPrice ? "dropped" : "increased";
    const title =
      newPrice < oldPrice ? "Price Drop!" : "Price Increase";
    browser.notifications.create(`mw-price-${item.listingId}-${Date.now()}`, {
      type: "basic",
      title,
      message: `${item.title} ${direction} from $${oldPrice} to $${newPrice}`,
      iconUrl: "icons/icon-96.png",
    });
  }

  function notifyRemoved(item) {
    browser.notifications.create(`mw-removed-${item.listingId}-${Date.now()}`, {
      type: "basic",
      title: "Listing Unavailable",
      message: `${item.title} is no longer available`,
      iconUrl: "icons/icon-96.png",
    });
  }

  // ========== Polling & Change Detection ==========

  function randomizeInterval(baseMinutes) {
    // ±3 minutes randomization
    const offset = (Math.random() * 6 - 3);
    return Math.max(1, baseMinutes + offset);
  }

  async function setupAlarm() {
    const settings = await getSettings();
    const interval = randomizeInterval(settings.checkIntervalMinutes);
    browser.alarms.create(ALARM_NAME, { delayInMinutes: interval });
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

  function parseListingHtml(html, url) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    const text = doc.body ? doc.body.textContent : "";

    // Check for unavailable/sold
    const lowerText = text.toLowerCase();
    if (
      lowerText.includes("this listing is no longer available") ||
      lowerText.includes("no longer available") ||
      lowerText.includes("this item has sold")
    ) {
      return { status: "removed", currentPrice: null };
    }
    if (lowerText.includes("pending") || lowerText.includes("sold")) {
      if (lowerText.includes("marked as sold") || lowerText.includes("item sold")) {
        return { status: "sold", currentPrice: null };
      }
    }

    // --- Parse price ---
    let currentPrice = null;

    // 1. Meta tag
    const metaPrice = doc.querySelector('meta[property="product:price:amount"]');
    if (metaPrice && metaPrice.content) {
      currentPrice = parseFloat(metaPrice.content);
    }

    // 2. JSON-LD structured data
    if (currentPrice === null) {
      const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
      for (const script of scripts) {
        try {
          const data = JSON.parse(script.textContent);
          const offer = data.offers || data;
          if (offer.price !== undefined) {
            currentPrice = parseFloat(offer.price);
            break;
          }
        } catch (e) { /* ignore */ }
      }
    }

    // 3. Embedded JSON in script tags — Facebook stores listing data as JSON
    //    in inline scripts with patterns like "amount":"170","currency":"USD"
    if (currentPrice === null) {
      const priceJsonMatch = html.match(/"amount"\s*:\s*"(\d+(?:\.\d+)?)"\s*,\s*"currency"/);
      if (priceJsonMatch) {
        currentPrice = parseFloat(priceJsonMatch[1]);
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

    // 1. og:title meta tag
    const metaTitle = doc.querySelector('meta[property="og:title"]');
    if (metaTitle && metaTitle.content) {
      title = metaTitle.content.replace(/\s*\|.*$/, "").trim();
    }

    // 2. Fallback: title tag or h1
    if (!title) {
      const titleTag = doc.querySelector("title");
      if (titleTag) {
        title = titleTag.textContent.replace(/\s*[-|].*$/, "").trim();
      }
    }
    if (!title) {
      const h1 = doc.querySelector("h1");
      if (h1) title = h1.textContent.trim();
    }

    // --- Parse image ---
    let image = null;

    // 1. og:image meta tag
    const metaImage = doc.querySelector('meta[property="og:image"]');
    if (metaImage && metaImage.content) {
      image = metaImage.content;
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
      let changed = false;

      // Status change: active → sold/removed
      if (
        item.status === "active" &&
        (fetched.status === "sold" || fetched.status === "removed")
      ) {
        item.status = fetched.status;
        item.hasUnreadChange = true;
        item.lastChecked = now;
        changed = true;
        notifyRemoved({ ...item, listingId });
      }
      // Price change
      else if (
        fetched.currentPrice !== null &&
        item.currentPrice !== null &&
        fetched.currentPrice !== item.currentPrice
      ) {
        const oldPrice = item.currentPrice;
        item.priceHistory.push({ price: fetched.currentPrice, timestamp: now });
        // Cap history length
        if (item.priceHistory.length > MAX_PRICE_HISTORY) {
          item.priceHistory = item.priceHistory.slice(-MAX_PRICE_HISTORY);
        }
        item.currentPrice = fetched.currentPrice;
        item.hasUnreadChange = true;
        item.lastChecked = now;
        changed = true;
        notifyPriceChange({ ...item, listingId }, oldPrice, fetched.currentPrice);
      }
      // No change — just update lastChecked
      else {
        item.lastChecked = now;
        changed = true;
      }

      // Update title/image if we got better data
      if (fetched.title && fetched.title !== item.title) {
        item.title = fetched.title;
      }
      if (fetched.image && fetched.image !== item.image) {
        item.image = fetched.image;
      }

      if (changed) {
        await saveItem(listingId, item);
      }
    } catch (err) {
      console.warn(`[MarketplaceWatcher] Failed to check item ${listingId}:`, err.message);
      // Update lastChecked even on failure so we know we tried
      item.lastChecked = Math.floor(Date.now() / 1000);
      await saveItem(listingId, item);
    }
  }

  async function pollAllItems(manual = false) {
    const items = await getItems();
    const activeIds = Object.keys(items).filter(
      (id) => items[id].status === "active"
    );

    if (activeIds.length === 0) {
      await setupAlarm();
      return;
    }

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
    await setupAlarm();
  }

  // ========== Message Handling ==========

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const handler = messageHandlers[message.type];
    if (handler) {
      // Return a promise for async handlers
      return handler(message, sender);
    }
    return Promise.resolve({ error: "Unknown message type" });
  });

  const messageHandlers = {
    async TRACK_ITEM(message) {
      const { data } = message;
      const items = await getItems();
      if (Object.keys(items).length >= MAX_TRACKED_ITEMS && !items[data.listingId]) {
        return { success: false, error: "max_items" };
      }
      const now = Math.floor(Date.now() / 1000);
      const item = {
        url: data.url,
        title: data.title,
        image: data.image || "",
        priceHistory: [{ price: data.currentPrice, timestamp: now }],
        currentPrice: data.currentPrice,
        status: data.status || "active",
        addedAt: now,
        lastChecked: now,
        hasUnreadChange: false,
      };
      await saveItem(data.listingId, item);
      return { success: true };
    },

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
      await browser.storage.local.set({ items: {} });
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
      await browser.alarms.clear(ALARM_NAME);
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
      notifyPriceChange(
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

      await browser.storage.local.set({ items: existing });
      return { success: true, imported, skipped };
    },

    async GET_ITEM_COUNT() {
      const items = await getItems();
      return { count: Object.keys(items).length, max: MAX_TRACKED_ITEMS };
    },
  };

  // ========== Alarm Listener ==========

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) {
      pollAllItems();
    }
  });

  // ========== Notification Click ==========

  browser.notifications.onClicked.addListener((notificationId) => {
    // Extract listing ID from notification ID if possible
    const match = notificationId.match(/mw-(?:price|removed)-(\d+)/);
    if (match) {
      const listingId = match[1];
      browser.tabs.create({
        url: `https://www.facebook.com/marketplace/item/${listingId}/`,
      });
    }
  });

  // ========== Init ==========

  async function init() {
    await updateBadge();
    // Clear any existing alarm and set a new one
    await browser.alarms.clear(ALARM_NAME);
    await setupAlarm();
  }

  init();
})();
