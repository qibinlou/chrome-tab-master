import { MAX_SAVED_TITLE_LENGTH, parseAllowedTabUrl } from './url';

export interface SavedTab {
  id: string;
  url: string;
  title: string;
  savedAt: string;
  completed: boolean;
  dismissed: boolean;
  completedAt: string;
}

export function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) - hash) + value.charCodeAt(index);
    hash |= 0;
  }
  return Math.abs(hash);
}

export function makeSavedId(): string {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return String(Date.now()) + '-' + Math.random().toString(36).slice(2);
}

export function normalizeSavedTab(value: unknown, now = new Date().toISOString()): SavedTab | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const parsed = parseAllowedTabUrl(record.url);
  if (!parsed) return null;
  return {
    id: typeof record.id === 'string' || typeof record.id === 'number'
      ? String(record.id)
      : 'legacy-' + hashString(parsed.toString()),
    url: parsed.toString(),
    title: typeof record.title === 'string'
      ? record.title.slice(0, MAX_SAVED_TITLE_LENGTH)
      : parsed.toString(),
    savedAt: typeof record.savedAt === 'string' ? record.savedAt : now,
    completed: record.completed === true,
    dismissed: record.dismissed === true,
    completedAt: typeof record.completedAt === 'string' ? record.completedAt : '',
  };
}
