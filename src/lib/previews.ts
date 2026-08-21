import { parseAllowedTabUrl } from './url';

export const PREVIEW_MAX_COUNT = 56;
export const PREVIEW_BYTE_BUDGET = 8_200_000;

export interface Preview {
  url: string;
  dataUrl: string;
  capturedAt: number;
}

export type PreviewStore = Record<string, Preview>;

export function normalizePreviewStore(value: unknown): PreviewStore {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const previews: PreviewStore = {};
  Object.entries(value).forEach(([tabId, preview]) => {
    if (!/^[0-9]+$/.test(tabId) || !preview || typeof preview !== 'object') return;
    const record = preview as Record<string, unknown>;
    if (typeof record.url !== 'string' || typeof record.dataUrl !== 'string' || typeof record.capturedAt !== 'number') return;
    if (!record.dataUrl.startsWith('data:image/')) return;
    previews[tabId] = { url: record.url, dataUrl: record.dataUrl, capturedAt: record.capturedAt };
  });
  return previews;
}

export function prunePreviews(
  previews: Record<string, Partial<Preview>>,
  maxCount = PREVIEW_MAX_COUNT,
  byteBudget = PREVIEW_BYTE_BUDGET,
): PreviewStore {
  const ordered = Object.entries(previews)
    .filter(([, preview]) => preview && typeof preview.dataUrl === 'string' && typeof preview.capturedAt === 'number')
    .sort(([, left], [, right]) => right.capturedAt! - left.capturedAt!);
  const kept: PreviewStore = {};
  let bytes = 0;
  for (const [tabId, preview] of ordered) {
    const dataUrl = preview.dataUrl!;
    if (Object.keys(kept).length >= maxCount || bytes + dataUrl.length > byteBudget) continue;
    kept[tabId] = preview as Preview;
    bytes += dataUrl.length;
  }
  return kept;
}

export function isTabOutUrl(url: unknown, baseUrl: string): boolean {
  return typeof url === 'string' && url.startsWith(baseUrl);
}

export interface PreviewableTab {
  id?: number;
  windowId?: number;
  url?: string;
}

export function isPreviewableTab(tab: PreviewableTab | null | undefined, baseUrl: string): boolean {
  if (!tab || !Number.isInteger(tab.id) || !Number.isInteger(tab.windowId) || isTabOutUrl(tab.url, baseUrl)) return false;
  return typeof tab.url === 'string' && /^(https?|file):/i.test(tab.url);
}

export async function dataUrlForBlob(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return 'data:' + (blob.type || 'image/jpeg') + ';base64,' + btoa(binary);
}

export function blobForDataUrl(dataUrl: string): Blob {
  const commaIndex = dataUrl.indexOf(',');
  if (commaIndex === -1) throw new Error('Invalid capture data');
  const metadata = dataUrl.slice(0, commaIndex);
  const mimeMatch = /^data:([^;,]+)/i.exec(metadata);
  const binary = atob(dataUrl.slice(commaIndex + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: mimeMatch ? mimeMatch[1] : 'image/jpeg' });
}

export function isPreviewUrl(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('data:image/');
}
