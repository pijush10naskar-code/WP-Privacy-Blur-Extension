# WhatsApp Blur — Privacy Guard

A lightweight, modern Chrome Extension (Manifest V3) that protects your privacy on **WhatsApp Web** (`https://web.whatsapp.com/`) by blurring sensitive information locally in your browser.

> **Disclaimer:** This is an independent personal privacy extension and is not affiliated with, endorsed by, or an official product of WhatsApp or Meta.

---

## Features

- **8 Granular Privacy Filters:**
  1. **Chat Messages** — Blurs all sent and received message content in active threads.
  2. **Contact Names** — Blurs 1:1 contact names in the chat list, headers, and message authors.
  3. **Profile Pictures** — Blurs profile avatars across the sidebar, chat headers, and drawers.
  4. **Chat List Previews** — Blurs last-message snippets in the left sidebar.
  5. **Images & Videos** — Blurs photos, videos, stickers, GIFs, and media viewer previews.
  6. **Group Names** — Blurs group titles in the chat list and group headers.
  7. **Online & Last Seen** — Blurs online, last-seen, typing, and recording indicators.
  8. **Message Previews** — Blurs quoted reply cards, rich link previews, and pinned message banners.
- **Master ON/OFF Toggle** & **Alt + B** keyboard shortcut.
- **Reveal on Hover** — Smoothly unblur any individual item when you hover over it.
- **Blur Strength Selector** — Switch between `Light`, `Medium`, and `Heavy` blur levels.
- **Funny Privacy Loader** — Playful, non-blocking 3-stage monkey & green-shield animation when WhatsApp Web initializes (never delays actual blur protection).
- **100% Local & Private** — Uses Chrome Storage API locally with zero analytics, no backend, and no external libraries.

---

## Project Structure

```text
whatsapp-blur/
├── manifest.json
├── popup.html
├── popup.css
├── popup.js
├── content.js
├── styles.css
├── background.js
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

---

## Local Installation Instructions (Unpacked Chrome Extension)

1. **Create / Verify the Project Folder**
   - Ensure the `whatsapp-blur/` folder contains all source files (`manifest.json`, `popup.html`, `popup.css`, `popup.js`, `content.js`, `styles.css`, `background.js`, `README.md`) and the `icons/` subfolder (`icon16.png`, `icon48.png`, `icon128.png`).
2. **Open Chrome Extensions**
   - Open Google Chrome and navigate to `chrome://extensions/`.
3. **Enable Developer Mode**
   - Toggle **Developer mode** ON in the top-right corner of the Extensions page.
4. **Load Unpacked**
   - Click **Load unpacked** in the top-left toolbar.
   - Select the `whatsapp-blur` folder.
5. **Pin & Test on WhatsApp Web**
   - Pin **WhatsApp Blur** from the Chrome puzzle icon in the toolbar.
   - Open [https://web.whatsapp.com/](https://web.whatsapp.com/).
   - Watch the Funny Privacy Loader animate while blur protection activates immediately, hover over items to peek, click the extension icon to customize filters, and press `Alt + B` to toggle Master Blur anytime.

---

## Troubleshooting

- **Already had WhatsApp Web open?** Reload the WhatsApp Web tab once after loading the unpacked extension so the content script attaches cleanly.
- **`Alt + B` not triggering?** Visit `chrome://extensions/shortcuts` to verify no other extension is using `Alt + B` (if unavailable globally, the in-page `Alt + B` fallback works automatically whenever the WhatsApp Web tab is focused).
