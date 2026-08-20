'use strict';

/*
 * Tab titles and URLs come from Chrome, so they are treated as untrusted.
 * The UI is built with DOM APIs and URLs are validated before every action.
 */

const HAS_EXTENSION_APIS = typeof chrome !== 'undefined' && !!chrome.tabs && !!chrome.storage;
const DEMO_MODE = !HAS_EXTENSION_APIS;
const ALLOWED_TAB_PROTOCOLS = new Set(['http:', 'https:', 'file:']);
const MAX_SAVED_TITLE_LENGTH = 500;
const REFRESH_DEBOUNCE_MS = 120;

const state = {
  tabs: [],
  saved: [],
  currentWindowId: null,
  query: '',
  savedOpen: false,
  archiveOpen: false,
  demoSaved: [],
  previews: {},
  captureProgress: null,
};

const DEMO_TABS = [
  { id: 101, windowId: 1, index: 0, active: false, url: 'https://linear.app/acme/issue/ENG-182', title: 'ENG-182 Polish workspace navigation · Linear' },
  { id: 102, windowId: 1, index: 1, active: true, url: 'https://www.figma.com/design/tab-out/overview', title: 'Tab Out visual overview · Figma' },
  { id: 103, windowId: 1, index: 2, active: false, url: 'https://vercel.com/acme/tab-out/deployments', title: 'Deployments – Tab Out · Vercel' },
  { id: 104, windowId: 1, index: 3, active: false, url: 'https://github.com/zarazhangrui/tab-out/pull/42', title: 'feat: visual tab canvas · Pull Request #42' },
  { id: 105, windowId: 1, index: 4, active: false, url: 'https://developer.chrome.com/docs/extensions/', title: 'Chrome Extensions documentation' },
  { id: 201, windowId: 2, index: 0, active: true, url: 'https://www.notion.so/acme/weekly-planning', title: 'Weekly planning' },
  { id: 202, windowId: 2, index: 1, active: false, url: 'https://calendar.google.com/calendar/u/0/r/week', title: 'Week of August 20, 2026' },
  { id: 203, windowId: 2, index: 2, active: false, url: 'https://docs.google.com/document/d/strategy-brief', title: 'Product strategy brief' },
  { id: 301, windowId: 3, index: 0, active: true, url: 'http://localhost:3000', title: 'Tab Out local preview' },
  { id: 302, windowId: 3, index: 1, active: false, url: 'https://github.com/zarazhangrui/tab-out/pull/42', title: 'feat: visual tab canvas · Pull Request #42' },
];

function parseAllowedTabUrl(value) {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const parsed = new URL(value);
    return ALLOWED_TAB_PROTOCOLS.has(parsed.protocol) ? parsed : null;
  } catch {
    return null;
  }
}

function hashString(value) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) - hash) + value.charCodeAt(index);
    hash |= 0;
  }
  return Math.abs(hash);
}

function makeSavedId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return String(Date.now()) + '-' + Math.random().toString(36).slice(2);
}

function normalizeSavedTab(value) {
  if (!value || typeof value !== 'object') return null;
  const parsed = parseAllowedTabUrl(value.url);
  if (!parsed) return null;
  return {
    id: typeof value.id === 'string' || typeof value.id === 'number'
      ? String(value.id)
      : 'legacy-' + hashString(parsed.toString()),
    url: parsed.toString(),
    title: typeof value.title === 'string'
      ? value.title.slice(0, MAX_SAVED_TITLE_LENGTH)
      : parsed.toString(),
    savedAt: typeof value.savedAt === 'string' ? value.savedAt : new Date().toISOString(),
    completed: value.completed === true,
    dismissed: value.dismissed === true,
    completedAt: typeof value.completedAt === 'string' ? value.completedAt : '',
  };
}

function isPrivateOrLocalHostname(hostname) {
  const host = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
      host.endsWith('.internal') || host.endsWith('.lan') || host.endsWith('.test') || host.endsWith('.invalid')) {
    return true;
  }
  const octets = host.split('.').map(Number);
  if (octets.length === 4 && octets.every(Number.isInteger) && octets.every(number => number >= 0 && number <= 255)) {
    return octets[0] === 10 || octets[0] === 127 ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168) ||
      (octets[0] === 169 && octets[1] === 254) ||
      (octets[0] === 192 && octets[1] === 0 && octets[2] === 2) ||
      (octets[0] === 198 && octets[1] === 51 && octets[2] === 100) ||
      (octets[0] === 203 && octets[1] === 0 && octets[2] === 113);
  }
  return host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:');
}

function faviconUrlFor(url) {
  if (DEMO_MODE) return '';
  const parsed = parseAllowedTabUrl(url);
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || isPrivateOrLocalHostname(parsed.hostname)) {
    return '';
  }
  return 'https://icons.duckduckgo.com/ip3/' + encodeURIComponent(parsed.hostname) + '.ico';
}

function displayDomain(url) {
  const parsed = parseAllowedTabUrl(url);
  if (!parsed) return 'Unavailable';
  if (parsed.protocol === 'file:') return 'Local file';
  return parsed.hostname.replace(/^www\./, '') || parsed.protocol.replace(':', '');
}

function initialFor(tab) {
  return displayDomain(tab.url).charAt(0).toUpperCase() || '•';
}

function timeAgo(value) {
  const elapsed = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(elapsed) || elapsed < 0) return 'just now';
  const minutes = Math.floor(elapsed / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return minutes + 'm ago';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + 'h ago';
  return Math.floor(hours / 24) + 'd ago';
}

function normalizePreviewStore(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const previews = {};
  Object.entries(value).forEach(([tabId, preview]) => {
    if (!/^[0-9]+$/.test(tabId) || !preview || typeof preview !== 'object') return;
    if (typeof preview.url !== 'string' || typeof preview.dataUrl !== 'string' || typeof preview.capturedAt !== 'number') return;
    if (!preview.dataUrl.startsWith('data:image/')) return;
    previews[tabId] = { url: preview.url, dataUrl: preview.dataUrl, capturedAt: preview.capturedAt };
  });
  return previews;
}

function previewForTab(tab) {
  const preview = state.previews[String(tab.id)];
  return preview && preview.url === tab.url ? preview : null;
}

function createSvgIcon(name) {
  const paths = {
    search: 'm21 21-4.35-4.35m1.35-5.15a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z',
    bookmark: 'M17.5 3.5H6.5a1 1 0 0 0-1 1v16l6.5-3.5 6.5 3.5v-16a1 1 0 0 0-1-1Z',
    refresh: 'M20 11a8 8 0 0 0-14.9-4M4 5v4h4m-4 4a8 8 0 0 0 14.9 4M20 19v-4h-4',
    close: 'm7 7 10 10M17 7 7 17',
    layers: 'm12 3 8 4.5-8 4.5-8-4.5L12 3Zm-8 9 8 4.5 8-4.5M4 15.5 12 20l8-4.5',
    archive: 'M4 5.5h16v3H4v-3Zm1 4h14v10H5v-10Zm5 3h4',
    camera: 'M4.5 7.5h3l1.5-2h6l1.5 2h3A1.5 1.5 0 0 1 21.5 9v9.5A1.5 1.5 0 0 1 20 20H4A1.5 1.5 0 0 1 2.5 18.5V9A1.5 1.5 0 0 1 4 7.5Zm7.5 9.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
    chevron: 'm7 10 5 5 5-5',
    check: 'm5 12 4.2 4.2L19 6.5',
    window: 'M4.5 5.5h15v13h-15v-13Zm0 3h15',
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', paths[name] || paths.layers);
  svg.appendChild(path);
  return svg;
}

function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach(element => {
    if (element.childElementCount === 0) element.appendChild(createSvgIcon(element.dataset.icon));
  });
}

function appendText(parent, className, value, tagName = 'span') {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  element.textContent = value == null ? '' : String(value);
  parent.appendChild(element);
  return element;
}

function createActionButton(options) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = options.className || 'card-action';
  button.dataset.action = options.action;
  if (options.tabId != null) button.dataset.tabId = String(options.tabId);
  if (options.savedId != null) button.dataset.savedId = String(options.savedId);
  button.setAttribute('aria-label', options.label);
  button.title = options.label;
  button.appendChild(createSvgIcon(options.icon));
  return button;
}

function createSiteMark(tab, className) {
  const mark = document.createElement('span');
  mark.className = className || 'site-mark';
  appendText(mark, 'site-monogram', initialFor(tab));
  const faviconUrl = faviconUrlFor(tab.url);
  if (faviconUrl) {
    const image = document.createElement('img');
    image.className = 'site-favicon';
    image.alt = '';
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.src = faviconUrl;
    image.addEventListener('load', () => mark.classList.add('has-favicon'), { once: true });
    image.addEventListener('error', () => image.remove(), { once: true });
    mark.appendChild(image);
  }
  return mark;
}

function isTabOutPage(tab) {
  return HAS_EXTENSION_APIS && typeof tab.url === 'string' && tab.url.startsWith(chrome.runtime.getURL('index.html'));
}

function normalizeTab(tab) {
  const parsed = parseAllowedTabUrl(tab.url);
  if (!parsed || isTabOutPage(tab)) return null;
  return {
    id: tab.id,
    index: Number.isInteger(tab.index) ? tab.index : 0,
    windowId: tab.windowId,
    active: tab.active === true,
    url: parsed.toString(),
    title: typeof tab.title === 'string' && tab.title.trim()
      ? tab.title.trim().slice(0, MAX_SAVED_TITLE_LENGTH)
      : displayDomain(parsed.toString()),
  };
}

async function readSavedTabs() {
  if (DEMO_MODE) return state.demoSaved.map(item => ({ ...item }));
  const result = await chrome.storage.local.get('deferred');
  const deferred = Array.isArray(result.deferred) ? result.deferred : [];
  return deferred.map(normalizeSavedTab).filter(Boolean);
}

async function writeSavedTabs(items) {
  if (DEMO_MODE) {
    state.demoSaved = items.map(item => ({ ...item }));
    return;
  }
  await chrome.storage.local.set({ deferred: items });
}

async function saveForLater(tab) {
  const parsed = parseAllowedTabUrl(tab && tab.url);
  if (!parsed) throw new Error('Unsupported tab URL');
  const saved = await readSavedTabs();
  if (saved.some(item => item.url === parsed.toString() && !item.dismissed && !item.completed)) return false;
  saved.unshift({
    id: makeSavedId(),
    url: parsed.toString(),
    title: typeof tab.title === 'string' ? tab.title.slice(0, MAX_SAVED_TITLE_LENGTH) : parsed.toString(),
    savedAt: new Date().toISOString(),
    completed: false,
    dismissed: false,
    completedAt: '',
  });
  await writeSavedTabs(saved);
  state.saved = saved;
  return true;
}

async function updateSavedTab(savedId, updates) {
  const saved = await readSavedTabs();
  const next = saved.map(item => item.id === String(savedId) ? { ...item, ...updates } : item);
  await writeSavedTabs(next);
  state.saved = next;
}

async function loadDashboard() {
  if (DEMO_MODE) {
    state.tabs = DEMO_TABS.map(tab => ({ ...tab }));
    state.currentWindowId = 1;
    state.saved = await readSavedTabs();
    state.previews = {};
    state.captureProgress = null;
    return;
  }
  const results = await Promise.all([
    chrome.tabs.query({}),
    chrome.windows.getCurrent(),
    readSavedTabs(),
    chrome.storage.session.get(['tabPreviews', 'previewCaptureProgress']),
  ]);
  state.tabs = results[0].map(normalizeTab).filter(Boolean);
  state.currentWindowId = results[1].id;
  state.saved = results[2];
  state.previews = normalizePreviewStore(results[3].tabPreviews);
  state.captureProgress = results[3].previewCaptureProgress || null;
}

function visibleWindowGroups() {
  const query = state.query.trim().toLowerCase();
  const tabs = state.tabs.filter(tab => {
    if (!query) return true;
    return (tab.title + ' ' + tab.url + ' ' + displayDomain(tab.url)).toLowerCase().includes(query);
  });
  const byWindow = new Map();
  tabs.forEach(tab => {
    if (!byWindow.has(tab.windowId)) byWindow.set(tab.windowId, []);
    byWindow.get(tab.windowId).push(tab);
  });
  const windowIds = [...byWindow.keys()].sort((left, right) => {
    if (left === state.currentWindowId) return -1;
    if (right === state.currentWindowId) return 1;
    return left - right;
  });
  return windowIds.map((windowId, index) => ({
    id: windowId,
    title: windowId === state.currentWindowId ? 'This window' : 'Window ' + String(index + 1),
    tabs: byWindow.get(windowId).sort((left, right) => left.index - right.index),
  }));
}

function duplicateCounts() {
  const counts = new Map();
  state.tabs.forEach(tab => counts.set(tab.url, (counts.get(tab.url) || 0) + 1));
  return counts;
}

function createPreview(tab) {
  const preview = document.createElement('div');
  preview.className = 'tab-preview';
  const captured = previewForTab(tab);
  if (captured) {
    const image = document.createElement('img');
    image.className = 'tab-preview-image';
    image.src = captured.dataUrl;
    image.alt = 'Captured preview of ' + tab.title;
    image.decoding = 'async';
    preview.appendChild(image);
    const timestamp = document.createElement('span');
    timestamp.className = 'preview-timestamp';
    timestamp.append(createSvgIcon('camera'));
    appendText(timestamp, '', 'Captured ' + timeAgo(captured.capturedAt));
    preview.appendChild(timestamp);
  } else {
    const empty = document.createElement('div');
    empty.className = 'preview-pending';
    empty.append(createSiteMark(tab, 'preview-hero-mark'));
    const copy = document.createElement('span');
    copy.className = 'preview-pending-copy';
    appendText(copy, 'preview-pending-title', 'Preview not captured', 'strong');
    appendText(copy, 'preview-pending-detail', 'Open this tab, or capture all tabs.');
    empty.appendChild(copy);
    preview.appendChild(empty);
  }
  return preview;
}

function createTabCard(tab, counts, cardIndex, animate) {
  const card = document.createElement('article');
  card.className = 'tab-card';
  if (tab.active) card.classList.add('is-active');
  if (animate && cardIndex < 12) {
    card.classList.add('is-entering');
    card.style.animationDelay = String(Math.min(cardIndex, 8) * 28) + 'ms';
  }

  const primary = document.createElement('button');
  primary.type = 'button';
  primary.className = 'tab-card-main';
  primary.dataset.action = 'focus-tab';
  primary.dataset.tabId = String(tab.id);
  primary.setAttribute('aria-label', 'Switch to ' + tab.title);
  primary.appendChild(createPreview(tab));

  const metadata = document.createElement('div');
  metadata.className = 'tab-card-meta';
  const title = appendText(metadata, 'tab-title', tab.title, 'strong');
  title.title = tab.title;
  const detail = document.createElement('div');
  detail.className = 'tab-detail';
  appendText(detail, 'tab-domain', displayDomain(tab.url));
  appendText(detail, 'tab-position', '#' + String(tab.index + 1));
  metadata.appendChild(detail);
  primary.appendChild(metadata);

  if (tab.active) {
    const activeBadge = document.createElement('span');
    activeBadge.className = 'active-badge';
    activeBadge.textContent = 'Active';
    card.appendChild(activeBadge);
  }
  const copies = counts.get(tab.url) || 1;
  if (copies > 1) {
    const duplicate = document.createElement('span');
    duplicate.className = 'duplicate-badge';
    duplicate.textContent = String(copies) + '×';
    duplicate.title = String(copies) + ' identical tabs are open';
    card.appendChild(duplicate);
  }

  const actions = document.createElement('div');
  actions.className = 'tab-card-actions';
  actions.append(
    createActionButton({ action: 'save-tab', label: 'Save for later', icon: 'bookmark', tabId: tab.id }),
    createActionButton({ action: 'close-tab', label: 'Close tab', icon: 'close', tabId: tab.id, className: 'card-action card-action-danger' }),
  );
  card.append(primary, actions);
  return card;
}

function createWindowSection(group, counts, cardOffset, animate) {
  const section = document.createElement('section');
  section.className = 'window-section';
  const header = document.createElement('div');
  header.className = 'window-section-header';
  const heading = document.createElement('div');
  heading.className = 'window-heading';
  const icon = document.createElement('span');
  icon.className = 'window-icon';
  icon.appendChild(createSvgIcon('window'));
  const copy = document.createElement('div');
  appendText(copy, 'window-kicker', group.id === state.currentWindowId ? 'CURRENT CONTEXT' : 'WINDOW ' + String(group.id).padStart(2, '0'));
  appendText(copy, 'window-title', group.title, 'h2');
  heading.append(icon, copy);
  const count = document.createElement('span');
  count.className = 'window-count';
  count.textContent = String(group.tabs.length) + ' tab' + (group.tabs.length === 1 ? '' : 's');
  header.append(heading, count);

  const grid = document.createElement('div');
  grid.className = 'tab-grid';
  group.tabs.forEach((tab, index) => grid.appendChild(createTabCard(tab, counts, cardOffset + index, animate)));
  section.append(header, grid);
  return section;
}

function renderOverview(options = {}) {
  const animate = options.animate === true;
  const groups = visibleWindowGroups();
  const counts = duplicateCounts();
  const windowList = document.getElementById('windowList');
  windowList.replaceChildren();
  let cardOffset = 0;
  groups.forEach(group => {
    windowList.appendChild(createWindowSection(group, counts, cardOffset, animate));
    cardOffset += group.tabs.length;
  });
  const visibleCount = groups.reduce((total, group) => total + group.tabs.length, 0);
  const windowCount = new Set(state.tabs.map(tab => tab.windowId)).size;
  const hasQuery = Boolean(state.query.trim());
  document.getElementById('emptyState').hidden = groups.length > 0;
  document.getElementById('emptyTitle').textContent = hasQuery ? 'No tabs match that view.' : 'Your workspace is clear.';
  document.getElementById('emptyCopy').textContent = hasQuery
    ? 'Try a different search, or clear the current filter.'
    : 'Open a new tab to start a fresh workspace.';
  document.getElementById('emptyClear').hidden = !hasQuery;
  document.getElementById('windowSummary').textContent = String(windowCount) + ' WINDOW' + (windowCount === 1 ? '' : 'S') + ' · ' + String(state.tabs.length) + ' TAB' + (state.tabs.length === 1 ? '' : 'S');
  document.getElementById('overviewMeta').textContent = hasQuery
    ? String(visibleCount) + ' result' + (visibleCount === 1 ? '' : 's') + ' across your workspace.'
    : 'A visual map of your open workspaces. Click a card to switch.';
  document.getElementById('headerStatus').textContent = hasQuery ? 'Filtered view' : 'Visual workspace';
  document.getElementById('footerStatus').textContent = hasQuery
    ? String(visibleCount) + ' tab' + (visibleCount === 1 ? '' : 's') + ' visible'
    : 'Press / to search';
  renderCaptureStatus();
}

function renderCaptureStatus() {
  const button = document.querySelector('[data-action="capture-previews"]');
  const label = button?.querySelector('[data-capture-label]');
  if (!button || !label) return;
  const progress = state.captureProgress;
  if (progress?.active) {
    button.disabled = true;
    label.textContent = 'Capturing ' + String(progress.completed || 0) + '/' + String(progress.total || 0);
    return;
  }
  button.disabled = false;
  label.textContent = 'Capture all';
}

function createSavedItem(item, archived) {
  const parsed = parseAllowedTabUrl(item.url);
  if (!parsed) return document.createDocumentFragment();
  const row = document.createElement('article');
  row.className = archived ? 'archive-item' : 'saved-item';
  const link = document.createElement('a');
  link.className = 'saved-link';
  link.href = parsed.toString();
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.referrerPolicy = 'no-referrer';
  link.title = item.title;
  link.appendChild(createSiteMark({ url: item.url }, 'saved-site-mark'));
  const copy = document.createElement('span');
  copy.className = 'saved-copy';
  appendText(copy, 'saved-title', item.title, 'strong');
  appendText(copy, 'saved-domain', displayDomain(item.url) + ' · ' + timeAgo(archived ? item.completedAt : item.savedAt));
  link.appendChild(copy);
  row.appendChild(link);

  if (!archived) {
    const controls = document.createElement('div');
    controls.className = 'saved-controls';
    controls.append(
      createActionButton({ action: 'complete-saved', label: 'Move to archive', icon: 'check', savedId: item.id, className: 'saved-action' }),
      createActionButton({ action: 'dismiss-saved', label: 'Remove saved tab', icon: 'close', savedId: item.id, className: 'saved-action saved-action-danger' }),
    );
    row.appendChild(controls);
  }
  return row;
}

function renderSavedRail() {
  const active = state.saved.filter(item => !item.dismissed && !item.completed);
  const archived = state.saved.filter(item => !item.dismissed && item.completed);
  document.getElementById('savedList').replaceChildren(...active.map(item => createSavedItem(item, false)));
  document.getElementById('savedEmpty').hidden = active.length > 0;
  document.getElementById('savedCount').textContent = String(active.length);
  document.getElementById('archiveSection').hidden = archived.length === 0;
  document.getElementById('archiveCount').textContent = '(' + String(archived.length) + ')';
  document.getElementById('archiveList').hidden = !state.archiveOpen;
  document.getElementById('archiveList').replaceChildren(...archived.map(item => createSavedItem(item, true)));
  const toggle = document.querySelector('[data-action="toggle-archive"]');
  if (toggle) toggle.setAttribute('aria-expanded', String(state.archiveOpen));
}

function setSavedRail(open) {
  state.savedOpen = open;
  document.body.classList.toggle('saved-rail-open', open);
  document.getElementById('savedRail').setAttribute('aria-hidden', String(!open));
  const trigger = document.querySelector('[data-action="open-saved"]');
  if (trigger) trigger.setAttribute('aria-expanded', String(open));
}

function showToast(message) {
  const toast = document.getElementById('toast');
  document.getElementById('toastText').textContent = message;
  toast.classList.add('is-visible');
  window.clearTimeout(showToast.timeout);
  showToast.timeout = window.setTimeout(() => toast.classList.remove('is-visible'), 2200);
}

function pause(milliseconds) {
  return new Promise(resolve => window.setTimeout(resolve, milliseconds));
}

async function focusTab(tabId) {
  const id = Number(tabId);
  if (!Number.isInteger(id)) return;
  if (DEMO_MODE) {
    state.tabs = state.tabs.map(tab => ({ ...tab, active: tab.id === id }));
    renderOverview();
    showToast('Switched to tab');
    return;
  }
  try {
    const tab = await chrome.tabs.get(id);
    if (!parseAllowedTabUrl(tab.url)) return;
    await chrome.windows.update(tab.windowId, { focused: true });
    await chrome.tabs.update(id, { active: true });
  } catch {
    showToast('That tab is no longer available');
    await refreshDashboard();
  }
}

async function closeTab(tabId, card, message) {
  const id = Number(tabId);
  if (!Number.isInteger(id)) return;
  card?.classList.add('is-leaving');
  await pause(110);
  if (DEMO_MODE) {
    state.tabs = state.tabs.filter(tab => tab.id !== id);
    renderOverview();
    showToast(message || 'Tab closed');
    return;
  }
  try {
    await chrome.tabs.remove(id);
    state.tabs = state.tabs.filter(tab => tab.id !== id);
    renderOverview();
    showToast(message || 'Tab closed');
  } catch {
    card?.classList.remove('is-leaving');
    showToast('That tab is no longer available');
    await refreshDashboard();
  }
}

async function saveAndClose(tabId, card) {
  const tab = state.tabs.find(item => item.id === Number(tabId));
  if (!tab) return;
  try {
    const added = await saveForLater(tab);
    renderSavedRail();
    await closeTab(tabId, card, added ? 'Saved for later' : 'Already in saved tabs');
  } catch {
    showToast('Could not save this tab');
  }
}

async function refreshDashboard(options = {}) {
  const refreshButton = document.querySelector('[data-action="refresh"]');
  refreshButton?.classList.add('is-refreshing');
  try {
    await loadDashboard();
    renderOverview(options);
    renderSavedRail();
  } catch {
    showToast('Could not refresh tabs');
  } finally {
    refreshButton?.classList.remove('is-refreshing');
  }
}

async function captureAllPreviews() {
  if (DEMO_MODE) {
    showToast('Live previews are available in the installed extension');
    return;
  }
  const button = document.querySelector('[data-action="capture-previews"]');
  button?.setAttribute('disabled', '');
  try {
    const result = await chrome.runtime.sendMessage({ type: 'capture-all-previews' });
    if (!result?.ok && !result?.alreadyRunning) throw new Error('Capture failed');
    showToast(result?.alreadyRunning ? 'Preview capture is already running' : 'Capturing current tab views');
  } catch {
    button?.removeAttribute('disabled');
    showToast('Could not start preview capture');
  }
}

function focusRelativeCard(delta) {
  const cards = [...document.querySelectorAll('.tab-card-main')];
  if (!cards.length) return;
  const current = cards.indexOf(document.activeElement);
  const next = current === -1 ? 0 : (current + delta + cards.length) % cards.length;
  cards[next].focus({ preventScroll: false });
}

function isTypingTarget(target) {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target?.isContentEditable;
}

let refreshTimer;
function scheduleRefresh() {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => refreshDashboard(), REFRESH_DEBOUNCE_MS);
}

document.addEventListener('click', async event => {
  const element = event.target.closest('[data-action]');
  if (!element) return;
  const action = element.dataset.action;
  const card = element.closest('.tab-card');

  if (action === 'focus-tab') await focusTab(element.dataset.tabId);
  if (action === 'close-tab') {
    event.stopPropagation();
    await closeTab(element.dataset.tabId, card);
  }
  if (action === 'save-tab') {
    event.stopPropagation();
    await saveAndClose(element.dataset.tabId, card);
  }
  if (action === 'open-saved') setSavedRail(true);
  if (action === 'close-saved') setSavedRail(false);
  if (action === 'refresh') {
    await refreshDashboard();
    showToast('Tab overview refreshed');
  }
  if (action === 'capture-previews') await captureAllPreviews();
  if (action === 'clear-search') {
    state.query = '';
    const search = document.getElementById('tabSearch');
    search.value = '';
    renderOverview();
    search.focus();
  }
  if (action === 'complete-saved') {
    await updateSavedTab(element.dataset.savedId, { completed: true, completedAt: new Date().toISOString() });
    renderSavedRail();
    showToast('Moved to archive');
  }
  if (action === 'dismiss-saved') {
    await updateSavedTab(element.dataset.savedId, { dismissed: true });
    renderSavedRail();
    showToast('Removed from saved tabs');
  }
  if (action === 'toggle-archive') {
    state.archiveOpen = !state.archiveOpen;
    renderSavedRail();
  }
});

document.getElementById('tabSearch').addEventListener('input', event => {
  state.query = event.target.value;
  renderOverview();
});

document.addEventListener('keydown', event => {
  const search = document.getElementById('tabSearch');
  const typing = isTypingTarget(event.target);
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    search.focus();
    search.select();
    return;
  }
  if (!typing && event.key === '/') {
    event.preventDefault();
    search.focus();
    return;
  }
  if (event.key === 'Escape') {
    if (state.savedOpen) {
      setSavedRail(false);
      return;
    }
    if (search.value) {
      state.query = '';
      search.value = '';
      renderOverview();
    }
    search.blur();
    return;
  }
  if (!typing && ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    focusRelativeCard(event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1);
  }
});

async function initialize() {
  hydrateIcons();
  await refreshDashboard({ animate: true });
  if (!DEMO_MODE) {
    chrome.tabs.onCreated.addListener(scheduleRefresh);
    chrome.tabs.onRemoved.addListener(scheduleRefresh);
    chrome.tabs.onUpdated.addListener(scheduleRefresh);
    chrome.tabs.onActivated.addListener(scheduleRefresh);
    chrome.tabs.onMoved.addListener(scheduleRefresh);
    chrome.windows.onFocusChanged.addListener(scheduleRefresh);
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes.deferred) scheduleRefresh();
      if (areaName === 'session' && changes.tabPreviews) {
        state.previews = normalizePreviewStore(changes.tabPreviews.newValue);
        renderOverview();
      }
      if (areaName === 'session' && changes.previewCaptureProgress) {
        state.captureProgress = changes.previewCaptureProgress.newValue || null;
        renderCaptureStatus();
      }
    });
  }
}

initialize();
