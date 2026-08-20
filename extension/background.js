'use strict';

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

const captureTimers = new Map();
let captureQueue = Promise.resolve();
let lastCaptureAt = 0;
let batchCaptureRunning = false;

function delay(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function isTabOutUrl(url) {
  return typeof url === 'string' && url.startsWith(chrome.runtime.getURL('index.html'));
}

function isPreviewableTab(tab) {
  if (!tab || !Number.isInteger(tab.id) || !Number.isInteger(tab.windowId) || isTabOutUrl(tab.url)) return false;
  return typeof tab.url === 'string' && /^(https?|file):/i.test(tab.url);
}

function previewStoreFrom(result) {
  const previews = result && result[PREVIEW_STORE_KEY];
  return previews && typeof previews === 'object' && !Array.isArray(previews) ? previews : {};
}

async function readPreviewStore() {
  return previewStoreFrom(await chrome.storage.session.get(PREVIEW_STORE_KEY));
}

function prunePreviews(previews) {
  const ordered = Object.entries(previews)
    .filter(([, preview]) => preview && typeof preview.dataUrl === 'string' && typeof preview.capturedAt === 'number')
    .sort(([, left], [, right]) => right.capturedAt - left.capturedAt);
  const kept = {};
  let bytes = 0;
  for (const [tabId, preview] of ordered) {
    const nextBytes = preview.dataUrl.length;
    if (Object.keys(kept).length >= PREVIEW_MAX_COUNT || bytes + nextBytes > PREVIEW_BYTE_BUDGET) continue;
    kept[tabId] = preview;
    bytes += nextBytes;
  }
  return kept;
}

async function dataUrlForBlob(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return 'data:' + (blob.type || 'image/jpeg') + ';base64,' + btoa(binary);
}

function blobForDataUrl(dataUrl) {
  const commaIndex = dataUrl.indexOf(',');
  if (commaIndex === -1) throw new Error('Invalid capture data');
  const metadata = dataUrl.slice(0, commaIndex);
  const mimeMatch = /^data:([^;,]+)/i.exec(metadata);
  const binary = atob(dataUrl.slice(commaIndex + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: mimeMatch ? mimeMatch[1] : 'image/jpeg' });
}

async function resizeCapture(dataUrl) {
  try {
    const source = blobForDataUrl(dataUrl);
    const bitmap = await createImageBitmap(source);
    const scale = Math.min(1, PREVIEW_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { alpha: false });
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

function enqueueCapture(tabId, windowId) {
  captureQueue = captureQueue
    .catch(() => undefined)
    .then(() => capturePreview(tabId, windowId));
  return captureQueue;
}

async function capturePreview(tabId, windowId) {
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return false;
  }
  if (!tab.active || !isPreviewableTab(tab)) return false;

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

function schedulePreviewCapture(tabId, windowId, wait = 520) {
  if (batchCaptureRunning || !Number.isInteger(tabId) || !Number.isInteger(windowId)) return;
  const existing = captureTimers.get(tabId);
  if (existing) clearTimeout(existing);
  captureTimers.set(tabId, setTimeout(() => {
    captureTimers.delete(tabId);
    enqueueCapture(tabId, windowId);
  }, wait));
}

async function removePreview(tabId) {
  const previews = await readPreviewStore();
  if (!Object.hasOwn(previews, String(tabId))) return;
  delete previews[String(tabId)];
  await chrome.storage.session.set({ [PREVIEW_STORE_KEY]: previews });
}

async function captureActiveTabs() {
  const activeTabs = await chrome.tabs.query({ active: true });
  await Promise.all(activeTabs.filter(isPreviewableTab).map(tab => enqueueCapture(tab.id, tab.windowId)));
}

async function setCaptureProgress(progress) {
  await chrome.storage.session.set({ [PREVIEW_PROGRESS_KEY]: progress });
}

async function captureAllPreviews() {
  if (batchCaptureRunning) return { alreadyRunning: true };
  batchCaptureRunning = true;
  const allTabs = await chrome.tabs.query({});
  const targets = allTabs.filter(isPreviewableTab);
  const activeTabs = allTabs.filter(tab => tab.active && Number.isInteger(tab.id));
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

async function openControlPage(windowId) {
  const controlUrl = chrome.runtime.getURL('index.html?source=action');
  const tabs = await chrome.tabs.query({});
  const existing = tabs.find(tab => tab.url === controlUrl);
  if (existing && Number.isInteger(existing.id)) {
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
  const capture = isPreviewableTab(tab) ? enqueueCapture(tab.id, tab.windowId) : Promise.resolve();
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
    if (tab) schedulePreviewCapture(tab.id, tab.windowId, 360);
  }).catch(() => undefined);
});

updateBadge();
