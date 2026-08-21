# Tab Out

**Keep tabs on your tabs.**

## Why Tab Out?

When a browser fills up with tabs, tiny favicons and similar page titles make it difficult to find the page you actually need. The screenshots below show that problem; the demo shows how Tab Out turns the tab bar into a visual, window-aware overview.

<p align="center">
  <img src="./sceenshot-1.png" alt="A browser window with many open tabs and a long-form article in the active tab" width="49%" />
  <img src="./sceenshot-2.png" alt="A browser window with many open tabs and Hacker News in the active tab" width="49%" />
</p>

<p align="center"><em>With many tabs open, the tab strip alone makes visual context hard to recover.</em></p>

<p align="center">
  <img src="./demo.webp" alt="Animated Tab Out demo showing a visual overview of open tabs" width="100%" />
</p>

Tab Out is a Chrome extension that replaces your new tab page with a visual overview of everything you have open. Each card uses a real screenshot of that tab whenever one is available, so similarly titled YouTube, docs, or dashboard tabs are genuinely distinguishable.

This fork is maintained at [github.com/qibinlou/chrome-tab-master](https://github.com/qibinlou/chrome-tab-master).

No server. No account. No analytics. Just a Chrome extension with privacy-conscious font and favicon providers.

---

## Install with a coding agent

Send your coding agent (Claude Code, Codex, etc.) this repo and say **"install this"**:

```
https://github.com/qibinlou/chrome-tab-master
```

The agent will walk you through it. Takes about 1 minute.

---

## Features

- **See real tab views** as captured page screenshots, organized by Chrome window
- **Capture every open tab** with one explicit action; Tab Out briefly cycles through eligible tabs, then restores the active tab in each window
- **Stay current automatically** previews refresh after you visit a tab or it finishes loading
- **Open Tab Out from the toolbar** click the extension icon to capture the current page and open/focus a dedicated control-page URL
- **Switch context quickly** by clicking any card, including tabs in another window
- **Close or save individual tabs** from the card without losing your place
- **Duplicate detection** flags identical tabs without hiding the tabs that matter
- **Click any tab to jump to it** across windows, no new tab opened
- **Save for later** bookmark tabs to a checklist before closing them
- **Window-aware layout** keeps related workspaces spatially separate
- **Keyboard navigation** supports search, Escape to clear, and arrow-key movement between cards
- **Local-first** tab data stays in Chrome; Bunny Fonts and DuckDuckGo may receive normal font/icon requests (private/local hostnames are never sent for favicons)
- **Pure Chrome extension** no server, account, or runtime dependency; Vite and TypeScript are development-time tooling only

---

## Manual Setup

**1. Clone the repo**

```bash
git clone https://github.com/qibinlou/chrome-tab-master.git
```

**2. Install tooling and build the extension**

```bash
cd chrome-tab-master
pnpm install
pnpm build
```

**3. Load the Chrome extension**

1. Open Chrome and go to `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Navigate to the `dist/` folder inside the cloned repo and select it

**4. Open Tab Out**

Open a new tab to use the replacement page, or click Tab Out’s pinned toolbar icon to open the same control page in a normal extension tab.

## Development

The source uses a Vite + TypeScript build and pnpm for development tooling:

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

Load the generated `dist/` directory as an unpacked extension. The production
output is still a pure, self-contained Chrome extension; the build step is
needed only to produce that directory from `src/` and `public/`. `pnpm dev` is
available for browser-based static QA, with the local demo fallback active
when Chrome extension APIs are unavailable.

---

## How it works

```
You open a new tab or click the Tab Out toolbar icon
  -> Tab Out shows every eligible tab as a visual card, grouped by Chrome window
  -> Each card displays its latest real page screenshot and capture time
  -> Click “Capture all” to generate a current screenshot for every eligible open tab
  -> Click a card to jump to the tab, even in another window
  -> Save or close a single tab from its card
  -> Search and move between cards with the keyboard
```

Everything runs inside the Chrome extension. There is no backend, account, analytics, or remotely hosted code. Saved tabs are stored in `chrome.storage.local`; screenshot previews are compressed and kept only in `chrome.storage.session`, so they clear on browser restart or extension reload. Tab Out requests Chrome’s `<all_urls>` host access solely to capture the currently visible page after a tab activates and to support the explicit Capture all action. The dashboard uses Bunny Fonts for typography and DuckDuckGo's favicon service for public-site icons; those providers may receive their respective resource requests. Local and private hostnames use no remote favicon request.

---«

## Tech stack

| What | How |
|------|-----|
| Extension | Chrome Manifest V3, built from `src/` into `dist/` |
| Storage | `chrome.storage.local` for saved tabs; bounded `chrome.storage.session` cache for screenshots |
| Visual overview | Real JPEG screenshots from Chrome’s `captureVisibleTab()` API |
| Toolbar action | Captures the current page, then opens/focuses `index.html?source=action` |
| Animations | CSS transitions with reduced-motion support |
| Tooling | Vite, TypeScript, and Vitest (development only) |

---

## Credits

Maintained by [Leo](https://www.louqibin.me).

Forked from [Zara Zhang](https://x.com/zarazhangrui).

## License

MIT
