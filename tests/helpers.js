// Pure functions extracted from content.js, popup/popup.js, and background.js
// for testing. These are exact copies of the source logic so we can test them
// outside the browser (the originals are wrapped in IIFEs).
//
// If you change these functions in the source files, update the copies here too.

// From content.js — extracts a listing ID from a Facebook Marketplace URL.
// Returns the numeric ID string, or null if the URL isn't a listing page.
function getListingIdFromUrl(url) {
  const match = url.match(/\/marketplace\/item\/(\d+)/);
  return match ? match[1] : null;
}

// From popup/popup.js — computes the price change between the last two entries
// in an item's price history. Returns an object with direction and display text,
// or null if there's no change to show.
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

// From popup/popup.js — converts a Unix timestamp to a human-readable
// "time ago" string (e.g. "just now", "5m ago", "2h ago", "3d ago").
function timeAgo(timestamp) {
  const seconds = Math.floor(Date.now() / 1000) - timestamp;
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

// From background.js — the regex patterns used to extract prices from
// Facebook's HTML. Exported here so we can test them against sample HTML.
const PRICE_PATTERNS = {
  // Context-aware: matches listing_price, current_price, or sale_price keys
  contextAware: /(?:listing_price|current_price|sale_price)"\s*:\s*\{\s*"amount"\s*:\s*"(\d+\.\d{2})"/,
  // Generic: matches any "amount":"XX.XX" pattern
  genericAmount: /"amount"\s*:\s*"(\d+\.\d{2})"/g,
  // Raw HTML price fallback
  rawPrice: /price["\s:]*(?:amount["\s:]*)?["'](\d+(?:\.\d+)?)['"]/i,
};

module.exports = {
  getListingIdFromUrl,
  getPriceChange,
  timeAgo,
  PRICE_PATTERNS,
};
