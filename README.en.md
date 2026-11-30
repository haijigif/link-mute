[日本語](README.md) | [English](README.en.md)

# LinkMute `v1.5.1`

**LinkMute** (formerly *Link Blocker*) is a Manifest V3 Google Chrome extension that mutes/blocks links to specified domains or URLs both in Google Search results and on any general webpage, displaying clear **`🚫 Link Blocked`** indicators.

## 📥 Download Latest Release

**[▶ Download Latest ZIP from GitHub Releases](https://github.com/haijigif/link-mute/releases/latest)**

1. Download **`link-mute-vX.Y.Z.zip`** from the link above and extract it.
2. Open `chrome://extensions` in Google Chrome and enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select the extracted folder.

## 🖼️ Screenshots

### Search Result Hiding & In-Page Link Blocking
![Search Result Hiding & In-Page Link Blocking](docs/images/search-and-page-block.png)

### Management Popup UI
![LinkMute Management Popup UI](docs/images/popup-ui.png)

## Key Features

1. **Block Links Across Any Webpage with Clear Indicators**
   - Prevents navigation (left-click, middle-click, and `Enter` key) for links matching your blocklist.
   - Applies strikethrough and dimmed styling to blocked links and inserts a **`🚫 Link Blocked`** badge with a one-click **Unblock** button.
   - Unwraps Google `/url?q=...` redirect links to evaluate the actual destination URL.
   - Automatically tracks dynamically added links (SPAs, infinite scroll) via `MutationObserver`.
2. **Hide Blocked Sites in Google Search + Header Toggle**
   - Displays a one-click **`🚫 Block`** button next to each search result.
   - Automatically hides search results matching your blocklist (configurable in settings) and shows a **`🚫 Hiding N blocked`** toggle button in the search header.
   - Clicking the header button toggles visibility between hidden and shown (with a **`🚫 Link Blocked`** banner, temporary **Show**/**Collapse**, and **Unblock** controls).
3. **Multiple One-Click Registration Methods**
   - **Search result button**: Click **`🚫 Block`** beside any Google Search result.
   - **Right-click context menu & Popup**: Register a link or current site's domain/URL from the context menu or extension popup.
   - **Hover pill (non-intrusive by default)**: Defaults to `OFF`. Switch instantaneously from the top of the popup between **`OFF (Hidden)`**, **`Alt Key Only`**, and **`Always ON`** (also supports `× OFF` on the pill and `Alt + B` shortcut).
4. **Flexible Matching Rules**
   - **Domain (`domain`)**: e.g., `example.com` (also blocks subdomains such as `sub.example.com`).
   - **URL prefix (`url`)**: e.g., `https://example.com/spam/page` (matches a specific page or path prefix).
5. **Multilingual Support (Japanese / English)**
   - Automatically follows your browser's UI language (`auto`), and can also be switched manually between **日本語** and **English** at any time in the popup settings.
6. **GitHub Releases Update Notifications**
   - Checks GitHub Releases (`haijigif/link-mute`) once a day and on browser startup, showing a desktop notification and a top banner in the popup when a new version is published (also includes a manual **Check Now** button; stays quietly idle while the repository is private).

## Installation in Chrome

1. Download and extract the ZIP archive from [Releases](https://github.com/haijigif/link-mute/releases) (or clone this repository).
2. Open `chrome://extensions` in Google Chrome.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the extracted folder (containing `manifest.json`).

> **Tip:** To test locally using the included [test-page.html](test-page.html) via `file://`, open **Details** for LinkMute in `chrome://extensions` and enable **Allow access to file URLs**.

## Development

This project was **built with generative AI (AI assistant)** through iterative design, implementation, and verification.

## File Structure

- `manifest.json` — Manifest V3 configuration (`_locales` i18n enabled)
- `_locales/en/messages.json` / `_locales/ja/messages.json` — Chrome extension metadata translations
- `icon-128.png` — Extension and desktop notification icon
- `LICENSE` — License (GNU General Public License v3.0)
- `shared.js` — Shared URL parsing, Google redirect unwrapping, rule matching, i18n dictionary, version comparison, and storage utilities
- `background.js` — Context menu registration, per-tab badge counter, update checker, and desktop notifications
- `content.js` / `content.css` — Page & Google Search link scanner, click blocker, header toggle, and hover pill UI
- `popup.html` / `popup.css` / `popup.js` — Management popup UI (update banner, quick hover switcher, one-click add, search, bulk import/export, settings)
- `test-page.html` — Local test page
- `docs/images/` — Screenshots for README documentation
- `versions/` — Archived snapshots of previous versions (`v1.0.0`–`v1.5.0`)

## License

[GNU General Public License v3.0 (GPL-3.0)](LICENSE) (Copyright (c) 2026 haijigif)

- You are free to use, copy, modify, and redistribute this software for personal or general use.
- If you redistribute modified versions, you must disclose the source code and license them under the same GPL-3.0 license.
- This software is provided "AS IS" without warranty of any kind.

## Version History

- **v1.5.1**:
  - Added prominent latest-release download links and UI screenshots (`docs/images/`) to `README.md` and `README.en.md`.
- **v1.5.0** (`versions/v1.5.0/`):
  - Renamed extension from *Link Blocker* to **LinkMute** and updated GitHub repository (`haijigif/link-mute`).
  - Added full **Japanese / English multilingual support** (`_locales` + in-popup language switcher: Auto / 日本語 / English).
  - Documented AI-assisted development in README and popup footer (`Built with AI · GPL-3.0`).
- **v1.4.1** (`versions/v1.4.1/`):
  - Switched license from MIT to **GNU General Public License v3.0 (GPL-3.0)**.
- **v1.4.0** (`versions/v1.4.0/`):
  - Added MIT License, `icon-128.png`, and GitHub Releases update notifications.
- **v1.3.0** (`versions/v1.3.0/`):
  - Hidden blocked sites in Google Search by default with a header toggle button.
- **v1.2.0** (`versions/v1.2.0/`):
  - Added version badge in popup and established versioning rules.
- **v1.1.0** (`versions/v1.1.0/`):
  - Changed hover pill default to `OFF` and added quick switcher, `Alt Only` mode, `× OFF` button, and `Alt + B` shortcut.
- **v1.0.0** (`versions/v1.0.0/`):
  - Initial release.
