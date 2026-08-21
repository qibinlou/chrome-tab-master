# Tab Out — Agent Guide

Repository: [github.com/qibinlou/chrome-tab-master](https://github.com/qibinlou/chrome-tab-master)

This fork is maintained by Qibin Lou and preserves credit to the original author, Zara Zhang.

## Product and scope

Tab Out is a local-first Chrome Manifest V3 extension that replaces the new-tab page with a real-preview overview of open tabs.

- The default experience is a window-aware Tab Exposé: each window has a responsive grid of individual visual tab cards.
- There are two equivalent entry points: the new-tab override and the toolbar action, which opens or focuses `index.html?source=action` in a normal extension tab.
- Do not reintroduce domain-grouped cards or bulk hostname-based actions.
- The product is inspired by the spatial overview of Safari’s tab exposure, not by the supplied screenshot’s colors, typography, composition, or macOS styling.
- Preserve direct tab actions: focus, close, save for later, active-state indication, duplicate indication, search, keyboard navigation, and Capture all.
- The codebase is a pure extension: no backend, account, analytics, or server is required in production. Vite, TypeScript, and Vitest are development-time tooling used to produce the unpacked extension.

This is a repository operating guide for coding agents, not an end-user setup tutorial.

## Architecture

- index.html — Vite app shell.
- src/app/main.ts — tab/window query, safe DOM rendering, screenshot preview state, tab actions, saved-tab storage, keyboard behavior, demo fallback, and icon handling.
- src/app/style.css — Linear-inspired dark UI, responsive layout, interaction states, and reduced-motion handling.
- src/background.ts — toolbar badge count, preview capture/cache lifecycle, Capture all, and control-page opening.
- src/lib/ — pure URL, saved-tab, preview, tab-grouping, and time helpers.
- public/manifest.json and public/icons/ — packaged extension metadata and icons.
- vite.config.ts — emits the app and self-contained `background.js` entry into `dist/`.
- tests/ — Vitest unit tests for pure business logic.
- README.md — user-facing product and loading guide.

Saved tabs use the deferred key in chrome.storage.local. Treat its existing records as untrusted and backwards-compatible data.

## Design and interaction

Use a restrained Linear-style system:

- Near-black canvas, neutral elevated surfaces, hairline borders, Inter/system UI type, compact controls, and a single indigo interaction accent.
- Use signal colors only for local status, never as a page-wide theme.
- Tab cards must show the latest real captured page screenshot when available, plus title, hostname, index, active state, and direct actions. Never reintroduce fabricated CSS page mockups as a preview fallback.
- When a screenshot is unavailable, make that state explicit and useful: explain that visiting the tab or Capture all will create it.
- Keep saved tabs in the right-side rail so the main canvas remains about active tabs.
- Prefer clear hierarchy and dense-but-breathable information over decorative treatments.

Follow the Emilkowalski Designkit when changing UI or motion:

- Animate only to communicate entry, state, spatial continuity, or completion.
- Use compositor-friendly transform and opacity; avoid broad transition declarations.
- Keep frequent actions and keyboard navigation immediate. Use short, interruptible transitions for hover, rail, toast, and close/save feedback.
- Buttons need subtle press feedback in the scale(0.97) range.
- Use custom ease-out curves for entering UI; no slow or bouncy decorative motion.
- Respect prefers-reduced-motion, prefers-reduced-transparency, and higher-contrast preferences.
- Do not make an action wait on an animation to become usable.

## Privacy and security

Open tabs and captured previews are sensitive browser data.

- Never add telemetry, analytics, accounts, a backend, tracking pixels, remote code, or console logging of browsing data.
- Build tab-derived UI with DOM APIs and textContent. Do not interpolate tab titles, URLs, or storage values into innerHTML.
- Validate URLs with URL and allow only http:, https:, and intentional file: flows. Revalidate immediately before focus, save, close, or navigation.
- Use tab IDs and window IDs as action identities. Do not identify a tab solely by URL or title.
- Close tabs by exact ID. Do not broaden a close action to a whole hostname unless the product requirement explicitly calls for it.
- `tabs`, `storage`, and the `<all_urls>` host permission are required. `<all_urls>` is intentionally present so the service worker can call `captureVisibleTab()` when a tab becomes active and run the user-requested Capture all sweep. Do not add `scripting`, `tabCapture`, `debugger`, or `unlimitedStorage` for this feature.
- Preserve the manifest CSP. Do not add eval, inline executable script, remote JavaScript, object embeds, or relaxed script sources.
- Store screenshots only in the bounded `chrome.storage.session` `tabPreviews` cache. Entries must match both tab ID and current URL, must be deleted on tab close or URL change, and must not sync or persist across browser restarts.
- `captureVisibleTab()` only reads the currently active tab of the given window and is limited to two calls per second. Throttle capture work. The explicit Capture all action may temporarily activate each eligible tab; it must restore the previously active tab in every window and show progress.
- Bunny Fonts is the only font provider. DuckDuckGo may receive a favicon request only for an eligible public hostname. Never send a full URL, path, title, query, localhost, private IP, .local, .internal, .lan, .test, .invalid, or other private host to an external provider.
- Any new remote resource requires a CSP review and an accurate README disclosure.

## Implementation conventions

- Keep rendering idempotent: a refresh should reconcile the visible canvas with the current Chrome tab state.
- Capture the action-clicked tab before opening the control page. Opening a new-tab override first would capture Tab Out instead of the page the user meant to inspect.
- Exclude browser-internal and Tab Out pages from the visual tab canvas.
- Preserve the local demo fallback in `src/app/main.ts`; it makes static browser QA possible without mocking Chrome APIs.
- Never let a stale action fail silently. Reconcile state and give concise user feedback.
- Keep focus states, narrow layouts, empty states, and saved/archive states usable.
- Update README.md, manifest text, and this guide whenever user-visible behavior, permissions, providers, or privacy boundaries change.

## Verification

For every change:

1. Read git status and preserve unrelated changes.
2. Run `pnpm typecheck`, `pnpm test`, and `pnpm build`.
3. Parse `dist/manifest.json` and verify every manifest-referenced file exists in `dist/`.
4. Use the vercel:agent-browser skill for visual and interaction QA. The local Vite preview renders demo cards automatically when Chrome APIs are unavailable.
5. Start the preview with `/bin/zsh -lic 'pnpm dev --host 127.0.0.1'`.
6. Run agent-browser open http://127.0.0.1:5173/, wait for network idle, inspect a snapshot, and capture a full screenshot.
7. Exercise search, card focus, save-and-close, saved rail, archive, keyboard navigation, and narrow/wide viewport behavior in the demo. Static demo cards intentionally show the unavailable-preview state because Chrome capture APIs are absent.
8. Load `dist/` with a disposable extension browser, visit at least two visibly different web pages, then open Tab Out and verify their data-image screenshots render. Exercise Capture all, inspect progress, and verify the original active tab is restored.
9. Verify `chrome.action.onClicked` opens or focuses the `?source=action` control-page URL after the source tab is captured. Check for console errors, CSP violations, unexpected third-party requests, and private-host favicon leakage before claiming completion.

## Workflow

- Run terminal commands through /bin/zsh -lic '...'.
- Use apply_patch for source edits.
- Prefer pnpm if a future dependency/tooling need is approved.
- Keep temporary downloads and disposable browser profiles under the repository’s .tmp/ directory; remove only the exact temporary paths created for the task.
- Do not install dependencies, commit, publish, deploy, change external services, or use destructive git commands unless explicitly requested.
- Before handoff, report changed files, verification performed, limitations, and any path that remains unverified.
