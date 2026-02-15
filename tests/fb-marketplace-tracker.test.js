const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  getListingIdFromUrl,
  getPriceChange,
  timeAgo,
  PRICE_PATTERNS,
} = require("./helpers");

// ── getListingIdFromUrl ────────────────────────────────────────────────

describe("getListingIdFromUrl", () => {
  it("extracts listing ID from a standard URL", () => {
    assert.equal(
      getListingIdFromUrl("https://www.facebook.com/marketplace/item/1234567890/"),
      "1234567890"
    );
  });

  it("extracts listing ID without trailing slash", () => {
    assert.equal(
      getListingIdFromUrl("https://www.facebook.com/marketplace/item/1234567890"),
      "1234567890"
    );
  });

  it("extracts listing ID with query parameters", () => {
    assert.equal(
      getListingIdFromUrl("https://www.facebook.com/marketplace/item/1234567890/?ref=browse"),
      "1234567890"
    );
  });

  it("returns null for Marketplace browse page", () => {
    assert.equal(
      getListingIdFromUrl("https://www.facebook.com/marketplace/"),
      null
    );
  });

  it("returns null for non-Marketplace Facebook page", () => {
    assert.equal(
      getListingIdFromUrl("https://www.facebook.com/profile"),
      null
    );
  });

  it("returns null for completely unrelated URL", () => {
    assert.equal(
      getListingIdFromUrl("https://www.google.com"),
      null
    );
  });

  it("returns null for empty string", () => {
    assert.equal(getListingIdFromUrl(""), null);
  });
});

// ── getPriceChange ─────────────────────────────────────────────────────

describe("getPriceChange", () => {
  it("returns null when no price history", () => {
    assert.equal(getPriceChange({ priceHistory: [] }), null);
    assert.equal(getPriceChange({}), null);
  });

  it("returns null with only one price entry", () => {
    const item = { priceHistory: [{ price: 100, timestamp: 1000 }] };
    assert.equal(getPriceChange(item), null);
  });

  it("returns null when price is unchanged", () => {
    const item = {
      priceHistory: [
        { price: 100, timestamp: 1000 },
        { price: 100, timestamp: 2000 },
      ],
    };
    assert.equal(getPriceChange(item), null);
  });

  it("detects a price drop", () => {
    const item = {
      priceHistory: [
        { price: 200, timestamp: 1000 },
        { price: 150, timestamp: 2000 },
      ],
    };
    const change = getPriceChange(item);
    assert.equal(change.direction, "drop");
    assert.ok(change.text.includes("50"));
    assert.ok(change.text.includes("\u2193")); // down arrow
  });

  it("detects a price increase", () => {
    const item = {
      priceHistory: [
        { price: 100, timestamp: 1000 },
        { price: 175, timestamp: 2000 },
      ],
    };
    const change = getPriceChange(item);
    assert.equal(change.direction, "increase");
    assert.ok(change.text.includes("75"));
    assert.ok(change.text.includes("\u2191")); // up arrow
  });

  it("only compares the last two entries", () => {
    const item = {
      priceHistory: [
        { price: 300, timestamp: 1000 },
        { price: 200, timestamp: 2000 },
        { price: 250, timestamp: 3000 },
      ],
    };
    const change = getPriceChange(item);
    assert.equal(change.direction, "increase");
    assert.ok(change.text.includes("50"));
  });

  it("returns null when previous price is null", () => {
    const item = {
      priceHistory: [
        { price: null, timestamp: 1000 },
        { price: 100, timestamp: 2000 },
      ],
    };
    assert.equal(getPriceChange(item), null);
  });
});

// ── timeAgo ────────────────────────────────────────────────────────────

describe("timeAgo", () => {
  it("returns 'just now' for timestamps within the last 60 seconds", () => {
    const now = Math.floor(Date.now() / 1000);
    assert.equal(timeAgo(now), "just now");
    assert.equal(timeAgo(now - 30), "just now");
    assert.equal(timeAgo(now - 59), "just now");
  });

  it("returns minutes for timestamps 1-59 minutes ago", () => {
    const now = Math.floor(Date.now() / 1000);
    assert.equal(timeAgo(now - 60), "1m ago");
    assert.equal(timeAgo(now - 300), "5m ago");
    assert.equal(timeAgo(now - 3599), "59m ago");
  });

  it("returns hours for timestamps 1-23 hours ago", () => {
    const now = Math.floor(Date.now() / 1000);
    assert.equal(timeAgo(now - 3600), "1h ago");
    assert.equal(timeAgo(now - 7200), "2h ago");
    assert.equal(timeAgo(now - 86399), "23h ago");
  });

  it("returns days for timestamps 24+ hours ago", () => {
    const now = Math.floor(Date.now() / 1000);
    assert.equal(timeAgo(now - 86400), "1d ago");
    assert.equal(timeAgo(now - 259200), "3d ago");
  });
});

// ── PRICE_PATTERNS ─────────────────────────────────────────────────────

describe("PRICE_PATTERNS", () => {
  describe("contextAware", () => {
    it("matches listing_price pattern", () => {
      const html = 'listing_price":{  "amount":"170.00"}';
      const match = html.match(PRICE_PATTERNS.contextAware);
      assert.ok(match);
      assert.equal(match[1], "170.00");
    });

    it("matches current_price pattern", () => {
      const html = 'current_price": {"amount":"99.50"}';
      const match = html.match(PRICE_PATTERNS.contextAware);
      assert.ok(match);
      assert.equal(match[1], "99.50");
    });

    it("matches sale_price pattern", () => {
      const html = 'sale_price":{"amount":"45.00"}';
      const match = html.match(PRICE_PATTERNS.contextAware);
      assert.ok(match);
      assert.equal(match[1], "45.00");
    });

    it("does not match unrelated amount fields", () => {
      const html = 'shipping_cost":{"amount":"5.99"}';
      const match = html.match(PRICE_PATTERNS.contextAware);
      assert.equal(match, null);
    });
  });

  describe("genericAmount", () => {
    it("finds all amount patterns in HTML", () => {
      const html = '"amount":"100.00" something "amount":"75.00"';
      const matches = [...html.matchAll(PRICE_PATTERNS.genericAmount)];
      assert.equal(matches.length, 2);
      assert.equal(matches[0][1], "100.00");
      assert.equal(matches[1][1], "75.00");
    });

    it("requires exactly two decimal places", () => {
      const html = '"amount":"100"';
      const matches = [...html.matchAll(PRICE_PATTERNS.genericAmount)];
      assert.equal(matches.length, 0);
    });
  });

  describe("rawPrice", () => {
    it("matches price amount in quotes", () => {
      const html = 'price:"170.00"';
      const match = html.match(PRICE_PATTERNS.rawPrice);
      assert.ok(match);
      assert.equal(match[1], "170.00");
    });

    it("matches price with integer value", () => {
      const html = "price: '200'";
      const match = html.match(PRICE_PATTERNS.rawPrice);
      assert.ok(match);
      assert.equal(match[1], "200");
    });
  });
});
