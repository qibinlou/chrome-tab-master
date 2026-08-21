import { describe, expect, it } from 'vitest';
import {
  blobForDataUrl,
  dataUrlForBlob,
  isPreviewableTab,
  isTabOutUrl,
  normalizePreviewStore,
  prunePreviews,
} from '../src/lib/previews';

describe('normalizePreviewStore', () => {
  it('keeps only numeric tab IDs with image data URLs and correct types', () => {
    expect(normalizePreviewStore({
      '12': { url: 'https://example.com', dataUrl: 'data:image/jpeg;base64,AA==', capturedAt: 1 },
      abc: { url: 'https://example.com', dataUrl: 'data:image/jpeg;base64,AA==', capturedAt: 2 },
      '13': { url: 'https://example.com', dataUrl: 'https:text/html', capturedAt: 3 },
      '14': { url: 'https://example.com', dataUrl: 'data:image/jpeg;base64,AA==', capturedAt: '4' },
      '15': null,
    })).toEqual({
      '12': { url: 'https://example.com', dataUrl: 'data:image/jpeg;base64,AA==', capturedAt: 1 },
    });
  });
});

describe('prunePreviews', () => {
  it('keeps newest entries first under count and byte limits', () => {
    const previews = {
      '1': { url: 'https://one.test', dataUrl: 'data:image/jpeg;base64,1111', capturedAt: 1 },
      '2': { url: 'https://two.test', dataUrl: 'data:image/jpeg;base64,22', capturedAt: 3 },
      '3': { url: 'https://three.test', dataUrl: 'data:image/jpeg;base64,333', capturedAt: 2 },
    };
    expect(prunePreviews(previews, 2, 60)).toEqual({
      '2': previews['2'],
      '3': previews['3'],
    });
  });
});

describe('preview eligibility and data URLs', () => {
  const baseUrl = 'chrome-extension://abc/index.html';

  it('rejects control pages and unsupported tabs', () => {
    expect(isTabOutUrl(baseUrl + '?source=action', baseUrl)).toBe(true);
    expect(isPreviewableTab({ id: 1, windowId: 2, url: baseUrl }, baseUrl)).toBe(false);
    expect(isPreviewableTab({ id: 1, windowId: 2, url: 'chrome://settings' }, baseUrl)).toBe(false);
    expect(isPreviewableTab({ id: 1, windowId: 2, url: 'https://example.com' }, baseUrl)).toBe(true);
    expect(isPreviewableTab({ id: 1, windowId: 2, url: 'file:///tmp/a.html' }, baseUrl)).toBe(true);
  });

  it('round-trips blobs through data URLs', async () => {
    const source = new Blob([new Uint8Array([0, 1, 2, 255])], { type: 'image/png' });
    const dataUrl = await dataUrlForBlob(source);
    const result = blobForDataUrl(dataUrl);
    expect(result.type).toBe('image/png');
    expect([...new Uint8Array(await result.arrayBuffer())]).toEqual([0, 1, 2, 255]);
  });
});
