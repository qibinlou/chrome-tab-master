import { displayDomain, MAX_SAVED_TITLE_LENGTH, parseAllowedTabUrl } from './url';
import { isTabOutUrl } from './previews';

export interface NormalizedTab {
  id: number;
  index: number;
  windowId: number;
  active: boolean;
  url: string;
  title: string;
}

export interface ChromeTabLike {
  id?: number;
  index?: number;
  windowId?: number;
  active?: boolean;
  url?: string;
  title?: string;
}

export function normalizeTab(tab: ChromeTabLike, tabOutBaseUrl = ''): NormalizedTab | null {
  const parsed = parseAllowedTabUrl(tab.url);
  if (!parsed || (tabOutBaseUrl && isTabOutUrl(tab.url, tabOutBaseUrl)) ||
      !Number.isInteger(tab.id) || !Number.isInteger(tab.windowId)) return null;
  return {
    id: tab.id!,
    index: Number.isInteger(tab.index) ? tab.index! : 0,
    windowId: tab.windowId!,
    active: tab.active === true,
    url: parsed.toString(),
    title: typeof tab.title === 'string' && tab.title.trim()
      ? tab.title.trim().slice(0, MAX_SAVED_TITLE_LENGTH)
      : displayDomain(parsed.toString()),
  };
}

export interface WindowGroup {
  id: number;
  title: string;
  tabs: NormalizedTab[];
}

export function visibleWindowGroups(
  tabs: NormalizedTab[],
  currentWindowId: number | null,
  query = '',
): WindowGroup[] {
  const normalizedQuery = query.trim().toLowerCase();
  const visibleTabs = tabs.filter(tab => {
    if (!normalizedQuery) return true;
    return (tab.title + ' ' + tab.url + ' ' + displayDomain(tab.url)).toLowerCase().includes(normalizedQuery);
  });
  const byWindow = new Map<number, NormalizedTab[]>();
  visibleTabs.forEach(tab => {
    if (!byWindow.has(tab.windowId)) byWindow.set(tab.windowId, []);
    byWindow.get(tab.windowId)!.push(tab);
  });
  const windowIds = [...byWindow.keys()].sort((left, right) => {
    if (left === currentWindowId) return -1;
    if (right === currentWindowId) return 1;
    return left - right;
  });
  return windowIds.map((windowId, index) => ({
    id: windowId,
    title: windowId === currentWindowId ? 'This window' : 'Window ' + String(index + 1),
    tabs: byWindow.get(windowId)!.sort((left, right) => left.index - right.index),
  }));
}

export function duplicateCounts(tabs: NormalizedTab[]): Map<string, number> {
  const counts = new Map<string, number>();
  tabs.forEach(tab => counts.set(tab.url, (counts.get(tab.url) || 0) + 1));
  return counts;
}
