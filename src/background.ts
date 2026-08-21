import {
  blobForDataUrl,
  dataUrlForBlob,
  isPreviewableTab as isPreviewableTabPure,
  isTabOutUrl as isTabOutUrlPure,
  prunePreviews,
  type Preview,
} from './lib/previews';

/*
 * The service worker owns tab-preview capture. Chrome only exposes pixels from
 * the active tab in a window, so we refresh a preview when a tab is visible and
 * provide an explicit, opt-in sweep for capturing every existing tab.
 */

const PREVIEW_STORE_KEY = 'tabPreviews';
const PREVIEW_PROGRESS_KEY = 'previewCaptureProgress';
const PREVIEW_MAX_DIMENSION = 560;
const PREVIEW_QUALITY = 0.62;
const PREVIEW_MAX_COUNT = 56;
const PREVIEW_BYTE_BUDGET = 8_200_000;
const CAPTURE_INTERVAL_MS = 560;
const CONTROL_PAGE_URL = chrome.runtime.getURL('index.html');

function isTabOutUrl(url: unknown): boolean {
  return isTabOutUrlPure(url, CONTROL_PAGE_URL);
}

function isPreviewableTab(tab: chrome.tabs.Tab | null | undefined): boolean {
  return isPreviewableTabPure(tab, CONTROL_PAGE_URL);
}

const captureTimers = new Map<number, ReturnType<typeof setTimeout>>();
let captureQueue: Promise<boolean> = Promise.resolve(true);
let lastCaptureAt = 0;
let batchCaptureRunning = false;

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function previewStoreFrom(result: { [key: string]: unknown }): Record<string, Preview> {
  const previews = result && result[PREVIEW_STORE_KEY];
  return previews && typeof previews === 'object' && !Array.isArray(previews)
    ? previews as Record<string, Preview>
    : {};
}

async function readPreviewStore() {
  return previewStoreFrom(await chrome.storage.session.get(PREVIEW_STORE_KEY));
}

async function resizeCapture(dataUrl: string): Promise<string> {
  try {
    const source = blobForDataUrl(dataUrl);
    const bitmap = await createImageBitmap(source);
    const scale = Math.min(1, PREVIEW_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Unable to create capture canvas context');
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return dataUrlForBlob(await canvas.convertToBlob({ type: 'image/jpeg', quality: PREVIEW_QUALITY }));
  } catch {
    return dataUrl.length <= 640_000 ? dataUrl : '';
  }
}

async function reserveCaptureSlot() {
  const wait = Math.max(0, CAPTURE_INTERVAL_MS - (Date.now() - lastCaptureAt));
  if (wait) await delay(wait);
  lastCaptureAt = Date.now();
}

function enqueueCapture(tabId: number, windowId: number): Promise<boolean> {
  captureQueue = captureQueue
    .catch(() => false)
    .then(() => capturePreview(tabId, windowId));
  return captureQueue;
}

async function capturePreview(tabId: number, windowId: number): Promise<boolean> {
  let tab: chrome.tabs.Tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return false;
  }
  if (!tab.active || typeof tab.url !== 'string' || !isPreviewableTab(tab)) return false;

  await reserveCaptureSlot();
  let capture;
  try {
    capture = await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 76 });
  } catch {
    return false;
  }
  const dataUrl = await resizeCapture(capture);
  if (!dataUrl) return false;

  let latest;
  try {
    latest = await chrome.tabs.get(tabId);
  } catch {
    return false;
  }
  if (!latest.active || latest.url !== tab.url) return false;

  const previews = await readPreviewStore();
  previews[String(tabId)] = {
    url: tab.url,
    dataUrl,
    capturedAt: Date.now(),
  };
  await chrome.storage.session.set({ [PREVIEW_STORE_KEY]: prunePreviews(previews) });
  return true;
}

function schedulePreviewCapture(tabId: number, windowId: number, wait = 520): void {
  if (batchCaptureRunning || !Number.isInteger(tabId) || !Number.isInteger(windowId)) return;
  const existing = captureTimers.get(tabId);
  if (existing) clearTimeout(existing);
  captureTimers.set(tabId, setTimeout(() => {
    captureTimers.delete(tabId);
    enqueueCapture(tabId, windowId);
  }, wait));
}

async function removePreview(tabId: number): Promise<void> {
  const previews = await readPreviewStore();
  if (!Object.hasOwn(previews, String(tabId))) return;
  delete previews[String(tabId)];
  await chrome.storage.session.set({ [PREVIEW_STORE_KEY]: previews });
}

type CapturableTab = chrome.tabs.Tab & { id: number; windowId: number };

function hasTabIdentity(tab: chrome.tabs.Tab): tab is CapturableTab {
  return Number.isInteger(tab.id) && Number.isInteger(tab.windowId);
}

async function captureActiveTabs(): Promise<void> {
  const activeTabs = await chrome.tabs.query({ active: true });
  const targets = activeTabs.filter((tab): tab is CapturableTab => isPreviewableTab(tab) && hasTabIdentity(tab));
  await Promise.all(targets.map(tab => enqueueCapture(tab.id, tab.windowId)));
}

interface CaptureProgress {
  active: boolean;
  completed: number;
  captured: number;
  total: number;
  finishedAt?: number;
}

async function setCaptureProgress(progress: CaptureProgress): Promise<void> {
  await chrome.storage.session.set({ [PREVIEW_PROGRESS_KEY]: progress });
}

async function captureAllPreviews(): Promise<{ alreadyRunning: true } | { completed: number; captured: number; total: number }> {
  if (batchCaptureRunning) return { alreadyRunning: true };
  batchCaptureRunning = true;
  const allTabs = await chrome.tabs.query({});
  const targets = allTabs.filter((tab): tab is CapturableTab => isPreviewableTab(tab) && hasTabIdentity(tab));
  const activeTabs = allTabs.filter((tab): tab is CapturableTab => tab.active === true && hasTabIdentity(tab));
  let completed = 0;
  let captured = 0;

  await setCaptureProgress({ active: true, completed, captured, total: targets.length });
  try {
    for (const tab of targets) {
      try {
        await chrome.tabs.update(tab.id, { active: true });
        await delay(180);
        if (await enqueueCapture(tab.id, tab.windowId)) captured += 1;
      } catch {
        // Closed, protected, or otherwise unavailable tabs are simply skipped.
      }
      completed += 1;
      await setCaptureProgress({ active: true, completed, captured, total: targets.length });
    }
  } finally {
    await Promise.all(activeTabs.map(tab => chrome.tabs.update(tab.id, { active: true }).catch(() => undefined)));
    batchCaptureRunning = false;
    await setCaptureProgress({ active: false, completed, captured, total: targets.length, finishedAt: Date.now() });
  }
  return { completed, captured, total: targets.length };
}

async function openControlPage(windowId: number | undefined): Promise<chrome.tabs.Tab | undefined> {
  const controlUrl = chrome.runtime.getURL('index.html?source=action');
  const tabs = await chrome.tabs.query({});
  const existing = tabs.find(tab => tab.url === controlUrl);
  if (existing && hasTabIdentity(existing)) {
    await chrome.windows.update(existing.windowId, { focused: true });
    await chrome.tabs.update(existing.id, { active: true });
    return existing;
  }
  return chrome.tabs.create({ windowId, url: controlUrl, active: true });
}

async function updateBadge() {
  try {
    const tabs = await chrome.tabs.query({});
    const count = tabs.filter(tab => {
      const url = tab.url || '';
      return !url.startsWith('chrome://') && !url.startsWith('chrome-extension://') &&
        !url.startsWith('about:') && !url.startsWith('edge://') && !url.startsWith('brave://');
    }).length;
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
    if (count === 0) return;
    const color = count <= 10 ? '#3d7a4a' : count <= 20 ? '#b8892e' : '#b35a5a';
    await chrome.action.setBadgeBackgroundColor({ color });
  } catch {
    chrome.action.setBadgeText({ text: '' });
  }
}

chrome.action.onClicked.addListener(tab => {
  const capture = isPreviewableTab(tab) && hasTabIdentity(tab)
    ? enqueueCapture(tab.id, tab.windowId)
    : Promise.resolve(false);
  capture.finally(() => openControlPage(tab && tab.windowId).catch(() => undefined));
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== 'capture-all-previews') return;
  captureAllPreviews()
    .then(result => sendResponse({ ok: true, ...result }))
    .catch(() => sendResponse({ ok: false }));
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  updateBadge();
  captureActiveTabs();
});

chrome.runtime.onStartup.addListener(() => {
  updateBadge();
  captureActiveTabs();
});

chrome.tabs.onCreated.addListener(updateBadge);
chrome.tabs.onRemoved.addListener((tabId) => {
  const timer = captureTimers.get(tabId);
  if (timer) clearTimeout(timer);
  captureTimers.delete(tabId);
  removePreview(tabId);
  updateBadge();
});
chrome.tabs.onActivated.addListener(({ tabId, windowId }) => schedulePreviewCapture(tabId, windowId));
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  updateBadge();
  if (changeInfo.url) removePreview(tabId);
  if (tab.active && (changeInfo.status === 'complete' || changeInfo.url)) {
    schedulePreviewCapture(tabId, tab.windowId, changeInfo.status === 'complete' ? 420 : 700);
  }
});
chrome.windows.onFocusChanged.addListener(windowId => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  chrome.tabs.query({ active: true, windowId }).then(([tab]) => {
    if (tab && hasTabIdentity(tab)) schedulePreviewCapture(tab.id, tab.windowId, 360);
  }).catch(() => undefined);
});

updateBadge();
