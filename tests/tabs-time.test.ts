import { describe, expect, it } from 'vitest';
import { normalizeTab, duplicateCounts, visibleWindowGroups, type NormalizedTab } from '../src/lib/tabs';
import { timeAgo } from '../src/lib/time';

const now = Date.parse('2025-01-01T00:00:00.000Z');

describe('timeAgo', () => {
  it.each([
    [0, 'just now'], [59_999, 'just now'], [60_000, '1m ago'], [3_599_999, '59m ago'],
    [3_600_000, '1h ago'], [86_399_999, '23h ago'], [86_400_000, '1d ago'],
  ])('formats the %s millisecond boundary', (elapsed, expected) => {
    expect(timeAgo(new Date(now - elapsed).toISOString(), now)).toBe(expected);
  });
  it('handles future and invalid timestamps', () => {
    expect(timeAgo(new Date(now + 1000).toISOString(), now)).toBe('just now');
    expect(timeAgo('bad timestamp', now)).toBe('just now');
  });
  it('accepts numeric epoch timestamps', () => {
    expect(timeAgo(now - 3_600_000, now)).toBe('1h ago');
  });
});

describe('tab normalization and grouping', () => {
  const tabs: NormalizedTab[] = [
    { id: 1, windowId: 2, index: 1, active: false, url: 'https://example.com/a', title: 'Example A' },
    { id: 2, windowId: 1, index: 2, active: true, url: 'https://duplicate.com', title: 'Duplicate' },
    { id: 3, windowId: 1, index: 0, active: false, url: 'https://duplicate.com', title: 'Duplicate two' },
    { id: 4, windowId: 3, index: 0, active: false, url: 'https://other.com', title: 'Other' },
  ];

  it('normalizes allowed tabs and excludes the control page', () => {
    expect(normalizeTab({ id: 1, windowId: 1, url: 'https://example.com', title: ' Example ' }, 'chrome-extension://abc/index.html'))
      .toMatchObject({ id: 1, title: 'Example', index: 0 });
    expect(normalizeTab({ id: 2, windowId: 1, url: 'chrome-extension://abc/index.html' }, 'chrome-extension://abc/index.html')).toBeNull();
    expect(normalizeTab({ id: 3, windowId: 1, url: 'chrome://settings' })).toBeNull();
  });

  it('counts duplicates and sorts current window, then tab indices', () => {
    expect(duplicateCounts(tabs).get('https://duplicate.com')).toBe(2);
    expect(visibleWindowGroups(tabs, 2)).toEqual([
      { id: 2, title: 'This window', tabs: [tabs[0]] },
      { id: 1, title: 'Window 2', tabs: [tabs[2], tabs[1]] },
      { id: 3, title: 'Window 3', tabs: [tabs[3]] },
    ]);
  });

  it('filters groups by title, URL, and domain', () => {
    expect(visibleWindowGroups(tabs, 2, 'other')).toEqual([
      { id: 3, title: 'Window 1', tabs: [tabs[3]] },
    ]);
    expect(visibleWindowGroups(tabs, 2, 'example.com')[0].tabs).toEqual([tabs[0]]);
  });
});
