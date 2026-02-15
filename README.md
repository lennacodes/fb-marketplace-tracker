# FB Marketplace Tracker

A browser extension that tracks Facebook Marketplace listings for price changes, sold items, and removed listings. Available for Firefox and Chrome. Everything runs locally in your browser — no servers, no accounts, no data collection.

## Features

- **Price tracking** — Get notified when a listing's price drops or increases
- **Sold/removed detection** — Know when items are no longer available
- **Multiple ways to track** — Floating button on Facebook, popup button, keyboard shortcut (Alt+T), or paste a URL
- **Price history** — See past price changes for each item
- **Export/import** — Back up and restore your tracked items as JSON
- **Passive detection** — Spots price changes on tracked items as you browse Marketplace
- **Desktop notifications** — Optional alerts for price changes and sold items

## Install

### Firefox
1. Download or clone this repository
2. Open Firefox and go to `about:debugging#/runtime/this-firefox`
3. Click **Load Temporary Add-on**
4. Select the `manifest.json` file from the project root

### Chrome
1. Download or clone this repository
2. Open Chrome and go to `chrome://extensions`
3. Enable **Developer mode** (top-right toggle)
4. Click **Load unpacked**
5. Select the `chrome/` folder

## Usage

1. Visit a Facebook Marketplace listing
2. Click the **Track this item** button that appears on the page, or click **Track** in the extension popup
3. The extension checks your tracked items periodically (default: every 30 minutes)
4. Open the extension popup to see all tracked items, prices, and changes

### Keyboard shortcut

Press **Alt+T** on any Marketplace listing to track it instantly. You can customize this shortcut in Firefox's add-on settings.

### Settings

Click the gear icon in the popup to access:
- **Track by URL** — Paste any Marketplace listing URL to track it
- **Check interval** — How often to check for changes (5–1440 minutes)
- **Notifications** — Toggle desktop notifications on/off
- **Export/Import** — Back up or restore your data
- **Clear All** — Remove all tracked items

## Privacy

This extension runs entirely in your browser. No data is sent to any server. See [PRIVACY_POLICY.md](PRIVACY_POLICY.md) for details.

## Bugs & Feedback

Found a bug or have a suggestion? [Open an issue](https://github.com/lennacodes/fb-marketplace-tracker/issues).

## License

[MIT](LICENSE) — lennacodes
