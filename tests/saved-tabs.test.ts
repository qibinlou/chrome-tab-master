import { describe, expect, it } from 'vitest';
import { hashString, normalizeSavedTab } from '../src/lib/saved-tabs';

describe('normalizeSavedTab', () => {
  it('normalizes legacy records and fills safe defaults', () => {
    const result = normalizeSavedTab({ url: 'https://example.com/a', title: 'Legacy' }, '2025-01-01T00:00:00.000Z');
    expect(result).toEqual({
      id: 'legacy-' + hashString('https://example.com/a'),
      url: 'https://example.com/a',
      title: 'Legacy',
      savedAt: '2025-01-01T00:00:00.000Z',
      completed: false,
      dismissed: false,
      completedAt: '',
    });
  });

  it('truncates titles and rejects bad records', () => {
    const result = normalizeSavedTab({ id: 7, url: 'https://example.com', title: 'x'.repeat(600) });
    expect(result?.id).toBe('7');
    expect(result?.title).toHaveLength(500);
    expect(normalizeSavedTab({ url: 'javascript:alert(1)' })).toBeNull();
    expect(normalizeSavedTab('not a record')).toBeNull();
  });
});
