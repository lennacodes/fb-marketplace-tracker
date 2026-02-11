// MarketplaceWatcher — Popup Script

(function () {
  "use strict";

  const itemsList = document.getElementById("items-list");
  const emptyState = document.getElementById("empty-state");
  const headerStatus = document.getElementById("header-status");

  // Header buttons
  const trackTabBtn = document.getElementById("track-tab");
  const checkNowBtn = document.getElementById("check-now");
  const toggleSettingsBtn = document.getElementById("toggle-settings");

  // Settings
  const settingsPanel = document.getElementById("settings-panel");
  const urlInput = document.getElementById("url-input");
  const trackUrlBtn = document.getElementById("track-url-btn");
  const intervalInput = document.getElementById("interval-input");
  const intervalWarning = document.getElementById("interval-warning");
  const saveSettingsBtn = document.getElementById("save-settings");
  const exportBtn = document.getElementById("export-btn");
  const importBtn = document.getElementById("import-btn");
  const importFile = document.getElementById("import-file");
  const clearAllBtn = document.getElementById("clear-all-btn");
  const itemCountEl = document.getElementById("item-count");
  const supportLink = document.getElementById("support-link");

  // --- Status Messages ---

  function showStatus(message, type, duration) {
    headerStatus.textContent = message;
    headerStatus.className = "header-status " + type;
    if (duration) {
      setTimeout(() => {
        headerStatus.className = "header-status hidden";
      }, duration);
    }
  }

  function hideStatus() {
    headerStatus.className = "header-status hidden";
  }

  // --- Render ---

  async function loadAndRender() {
    const [itemsResult, settingsResult, countResult] = await Promise.all([
      browser.runtime.sendMessage({ type: "GET_ALL_ITEMS" }),
      browser.runtime.sendMessage({ type: "GET_SETTINGS" }),
      browser.runtime.sendMessage({ type: "GET_ITEM_COUNT" }),
    ]);

    const items = itemsResult.items || {};
    const settings = settingsResult.settings || { checkIntervalMinutes: 30 };

    renderItems(items);
    intervalInput.value = settings.checkIntervalMinutes;
    updateWarning(settings.checkIntervalMinutes);
    itemCountEl.textContent = `${countResult.count} / ${countResult.max} items tracked`;

    browser.runtime.sendMessage({ type: "CLEAR_UNREAD" });
  }

  function renderItems(items) {
    const cards = itemsList.querySelectorAll(".item-card");
    cards.forEach((c) => c.remove());

    const ids = Object.keys(items);
    if (ids.length === 0) {
      emptyState.style.display = "block";
      return;
    }
    emptyState.style.display = "none";

    ids.sort((a, b) => {
      const ia = items[a];
      const ib = items[b];
      if (ia.hasUnreadChange && !ib.hasUnreadChange) return -1;
      if (!ia.hasUnreadChange && ib.hasUnreadChange) return 1;
      return (ib.addedAt || 0) - (ia.addedAt || 0);
    });

    for (const id of ids) {
      itemsList.appendChild(createItemCard(id, items[id]));
    }
  }

  function createItemCard(listingId, item) {
    const card = document.createElement("div");
    card.className = "item-card";
    if (item.hasUnreadChange) card.classList.add("unread");
    if (item.status === "sold") card.classList.add("status-sold");
    if (item.status === "removed") card.classList.add("status-removed");

    const img = document.createElement("img");
    img.className = "item-image";
    img.src = item.image || "";
    img.alt = item.title || "Item";
    img.onerror = function () {
      this.style.background = "#ddd";
      this.src = "";
    };
    card.appendChild(img);

    const info = document.createElement("div");
    info.className = "item-info";

    const title = document.createElement("div");
    title.className = "item-title";
    title.textContent = item.title || "Unknown item";
    title.title = item.title || "";
    title.addEventListener("click", () => {
      browser.tabs.create({ url: item.url });
      window.close();
    });
    info.appendChild(title);

    const priceRow = document.createElement("div");
    priceRow.className = "item-price-row";

    if (item.status === "sold" || item.status === "removed") {
      const badge = document.createElement("span");
      badge.className = "item-status-badge";
      badge.textContent = item.status === "sold" ? "Sold" : "Removed";
      priceRow.appendChild(badge);
    } else {
      const price = document.createElement("span");
      price.className = "item-price";
      price.textContent =
        item.currentPrice !== null && item.currentPrice !== undefined
          ? `$${item.currentPrice.toLocaleString()}`
          : "Price unknown";
      priceRow.appendChild(price);

      const change = getPriceChange(item);
      if (change) {
        const changeBadge = document.createElement("span");
        changeBadge.className = `price-change ${change.direction}`;
        changeBadge.textContent = change.text;
        priceRow.appendChild(changeBadge);
      }
    }

    info.appendChild(priceRow);

    const meta = document.createElement("div");
    meta.className = "item-meta";
    if (item.lastChecked) {
      meta.textContent = `Checked ${timeAgo(item.lastChecked)}`;
    }
    info.appendChild(meta);

    card.appendChild(info);

    const actions = document.createElement("div");
    actions.className = "item-actions";

    const removeBtn = document.createElement("button");
    removeBtn.className = "remove-btn";
    removeBtn.textContent = "\u00d7";
    removeBtn.title = "Stop tracking";
    removeBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await browser.runtime.sendMessage({ type: "REMOVE_ITEM", listingId });
      card.remove();
      if (itemsList.querySelectorAll(".item-card").length === 0) {
        emptyState.style.display = "block";
      }
      // Update count
      const countResult = await browser.runtime.sendMessage({ type: "GET_ITEM_COUNT" });
      itemCountEl.textContent = `${countResult.count} / ${countResult.max} items tracked`;
    });
    actions.appendChild(removeBtn);
    card.appendChild(actions);

    return card;
  }

  function getPriceChange(item) {
    if (!item.priceHistory || item.priceHistory.length < 2) return null;
    const history = item.priceHistory;
    const previous = history[history.length - 2].price;
    const current = history[history.length - 1].price;
    if (previous === null || current === null || previous === current) return null;
    const diff = current - previous;
    const direction = diff < 0 ? "drop" : "increase";
    const arrow = diff < 0 ? "\u2193" : "\u2191";
    return { direction, text: `${arrow} $${Math.abs(diff).toLocaleString()}` };
  }

  function timeAgo(timestamp) {
    const seconds = Math.floor(Date.now() / 1000) - timestamp;
    if (seconds < 60) return "just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    return `${Math.floor(seconds / 86400)}d ago`;
  }

  // --- Track Current Tab ---

  trackTabBtn.addEventListener("click", async () => {
    trackTabBtn.disabled = true;
    trackTabBtn.textContent = "...";

    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      if (!tab || !tab.url) {
        showStatus("Could not read current tab.", "error", 3000);
        trackTabBtn.disabled = false;
        trackTabBtn.textContent = "+ Track";
        return;
      }

      const match = tab.url.match(/\/marketplace\/item\/(\d+)/);
      if (!match) {
        showStatus("Navigate to a Marketplace listing first.", "error", 3000);
        trackTabBtn.disabled = false;
        trackTabBtn.textContent = "+ Track";
        return;
      }

      // Ask the content script to parse the live DOM (more reliable than fetching HTML)
      showStatus("Reading listing...", "info");
      let parseResult;
      try {
        parseResult = await browser.tabs.sendMessage(tab.id, { type: "PARSE_LISTING" });
      } catch (e) {
        // Content script not loaded — fall back to background fetch
        showStatus("Fetching listing data...", "info");
        const result = await browser.runtime.sendMessage({ type: "TRACK_URL", url: tab.url });
        if (result.success) {
          showStatus("Item tracked!", "success", 3000);
          await loadAndRender();
        } else if (result.error === "already_tracked") {
          showStatus("This item is already tracked.", "info", 3000);
        } else if (result.error === "max_items") {
          showStatus("Tracking limit reached (50 items).", "error", 3000);
        } else {
          showStatus("Failed to fetch listing data.", "error", 3000);
        }
        trackTabBtn.disabled = false;
        trackTabBtn.textContent = "+ Track";
        return;
      }

      if (!parseResult || !parseResult.data) {
        showStatus("Could not read listing data.", "error", 3000);
        trackTabBtn.disabled = false;
        trackTabBtn.textContent = "+ Track";
        return;
      }

      const result = await browser.runtime.sendMessage({
        type: "TRACK_ITEM",
        data: parseResult.data,
      });

      if (result.success) {
        showStatus("Item tracked!", "success", 3000);
        await loadAndRender();
      } else if (result.error === "already_tracked") {
        showStatus("This item is already tracked.", "info", 3000);
      } else if (result.error === "max_items") {
        showStatus("Tracking limit reached (50 items).", "error", 3000);
      } else {
        showStatus("Failed to save.", "error", 3000);
      }
    } catch (e) {
      showStatus("Something went wrong.", "error", 3000);
    }

    trackTabBtn.disabled = false;
    trackTabBtn.textContent = "+ Track";
  });

  // --- Check Now ---

  let checkPollTimer = null;

  checkNowBtn.addEventListener("click", async () => {
    checkNowBtn.disabled = true;
    checkNowBtn.textContent = "Checking...";

    try {
      await browser.runtime.sendMessage({ type: "CHECK_NOW" });
    } catch (e) { /* ignore */ }

    let elapsed = 0;
    checkPollTimer = setInterval(async () => {
      elapsed += 2000;
      await loadAndRender();

      const result = await browser.runtime.sendMessage({ type: "GET_ALL_ITEMS" });
      const items = result.items || {};
      const now = Math.floor(Date.now() / 1000);
      const allChecked = Object.values(items).every(
        (item) => item.status !== "active" || (now - item.lastChecked) < 30
      );

      if (allChecked || elapsed >= 60000) {
        clearInterval(checkPollTimer);
        checkPollTimer = null;
        checkNowBtn.disabled = false;
        checkNowBtn.textContent = "\u27F3 Check now";
        await loadAndRender();
      }
    }, 2000);
  });

  // --- Settings Toggle ---

  toggleSettingsBtn.addEventListener("click", () => {
    settingsPanel.classList.toggle("hidden");
  });

  // --- Track by URL ---

  trackUrlBtn.addEventListener("click", async () => {
    const url = urlInput.value.trim();
    if (!url) return;

    const match = url.match(/\/marketplace\/item\/(\d+)/);
    if (!match) {
      showStatus("Invalid Marketplace URL.", "error", 3000);
      return;
    }

    trackUrlBtn.disabled = true;
    trackUrlBtn.textContent = "...";
    showStatus("Fetching listing data...", "info");

    try {
      const result = await browser.runtime.sendMessage({ type: "TRACK_URL", url });

      if (result.success) {
        showStatus("Item tracked!", "success", 3000);
        urlInput.value = "";
        await loadAndRender();
      } else if (result.error === "already_tracked") {
        showStatus("This item is already tracked.", "info", 3000);
      } else if (result.error === "max_items") {
        showStatus("Tracking limit reached (50 items).", "error", 3000);
      } else {
        showStatus("Failed to fetch listing data.", "error", 3000);
      }
    } catch (e) {
      showStatus("Something went wrong.", "error", 3000);
    }

    trackUrlBtn.disabled = false;
    trackUrlBtn.textContent = "Track";
  });

  // --- Interval Settings ---

  intervalInput.addEventListener("input", () => {
    updateWarning(parseInt(intervalInput.value, 10));
  });

  function updateWarning(minutes) {
    if (minutes < 15) {
      intervalWarning.classList.remove("hidden");
    } else {
      intervalWarning.classList.add("hidden");
    }
  }

  saveSettingsBtn.addEventListener("click", async () => {
    let value = parseInt(intervalInput.value, 10);
    if (isNaN(value) || value < 5) value = 5;
    if (value > 1440) value = 1440;
    intervalInput.value = value;

    await browser.runtime.sendMessage({
      type: "SAVE_SETTINGS",
      settings: { checkIntervalMinutes: value },
    });

    saveSettingsBtn.textContent = "Saved!";
    setTimeout(() => { saveSettingsBtn.textContent = "Save"; }, 1500);
  });

  // --- Export ---

  exportBtn.addEventListener("click", async () => {
    const data = await browser.runtime.sendMessage({ type: "EXPORT_DATA" });
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `marketplace-watcher-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showStatus("Data exported!", "success", 2000);
  });

  // --- Import ---

  importBtn.addEventListener("click", () => {
    importFile.click();
  });

  importFile.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!data.items || typeof data.items !== "object") {
        showStatus("Invalid backup file.", "error", 3000);
        return;
      }

      const result = await browser.runtime.sendMessage({
        type: "IMPORT_DATA",
        items: data.items,
      });

      showStatus(
        `Imported ${result.imported} items, skipped ${result.skipped}.`,
        "success",
        4000
      );
      await loadAndRender();
    } catch (err) {
      showStatus("Could not read file.", "error", 3000);
    }

    // Reset file input so the same file can be imported again
    importFile.value = "";
  });

  // --- Clear All (custom confirm dialog) ---

  const confirmOverlay = document.getElementById("confirm-overlay");
  const confirmMessage = document.getElementById("confirm-message");
  const confirmCancel = document.getElementById("confirm-cancel");
  const confirmOk = document.getElementById("confirm-ok");

  clearAllBtn.addEventListener("click", () => {
    confirmMessage.textContent = "Remove all tracked items?";
    confirmOverlay.classList.remove("hidden");
  });

  confirmCancel.addEventListener("click", () => {
    confirmOverlay.classList.add("hidden");
  });

  confirmOk.addEventListener("click", async () => {
    confirmOverlay.classList.add("hidden");
    await browser.runtime.sendMessage({ type: "CLEAR_ALL_ITEMS" });
    showStatus("All items removed.", "success", 3000);
    await loadAndRender();
  });

  // --- Support Link ---

  supportLink.addEventListener("click", (e) => {
    e.preventDefault();
    browser.tabs.create({ url: supportLink.href });
  });

  // --- Init ---
  loadAndRender();
})();
