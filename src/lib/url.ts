export const ALLOWED_TAB_PROTOCOLS = new Set(['http:', 'https:', 'file:']);
export const MAX_SAVED_TITLE_LENGTH = 500;

export function parseAllowedTabUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const parsed = new URL(value);
    return ALLOWED_TAB_PROTOCOLS.has(parsed.protocol) ? parsed : null;
  } catch {
    return null;
  }
}

export function isPrivateOrLocalHostname(hostname: unknown): boolean {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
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

export function displayDomain(url: unknown): string {
  const parsed = parseAllowedTabUrl(url);
  if (!parsed) return 'Unavailable';
  if (parsed.protocol === 'file:') return 'Local file';
  return parsed.hostname.replace(/^www\./, '') || parsed.protocol.replace(':', '');
}

export function faviconUrlFor(url: unknown, demoMode = false): string {
  if (demoMode) return '';
  const parsed = parseAllowedTabUrl(url);
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || isPrivateOrLocalHostname(parsed.hostname)) {
    return '';
  }
  return 'https://icons.duckduckgo.com/ip3/' + encodeURIComponent(parsed.hostname) + '.ico';
}
