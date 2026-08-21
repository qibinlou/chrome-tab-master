import { describe, expect, it } from 'vitest';
import {
  displayDomain,
  faviconUrlFor,
  isPrivateOrLocalHostname,
  parseAllowedTabUrl,
} from '../src/lib/url';

describe('parseAllowedTabUrl', () => {
  it('allows only http, https, and file URLs', () => {
    expect(parseAllowedTabUrl('https://example.com/path')).toBeInstanceOf(URL);
    expect(parseAllowedTabUrl('http://example.com')).toBeInstanceOf(URL);
    expect(parseAllowedTabUrl('file:///tmp/example.html')).toBeInstanceOf(URL);
    expect(parseAllowedTabUrl('ftp://example.com')).toBeNull();
    expect(parseAllowedTabUrl('javascript:alert(1)')).toBeNull();
  });

  it('rejects invalid and non-string input', () => {
    expect(parseAllowedTabUrl('')).toBeNull();
    expect(parseAllowedTabUrl('not a URL')).toBeNull();
    expect(parseAllowedTabUrl(null)).toBeNull();
    expect(parseAllowedTabUrl({})).toBeNull();
  });
});

describe('isPrivateOrLocalHostname', () => {
  it.each([
    'localhost', 'app.localhost', 'printer.local', 'service.internal', 'router.lan',
    'suite.test', 'reserved.invalid', 'localhost.',
    '10.0.0.1', '127.0.0.1', '172.16.0.1', '172.31.255.255',
    '192.168.1.1', '169.254.1.1', '192.0.2.4', '198.51.100.8', '203.0.113.9',
    '::1', '[::1]', 'fc00::1', 'fd12::1', 'fe80::1', '[FE80::1].',
  ])('rejects %s as private or local', hostname => {
    expect(isPrivateOrLocalHostname(hostname)).toBe(true);
  });

  it.each(['example.com', '8.8.8.8', '172.15.0.1', '172.32.0.1', '2001:db8::1'])(
    'allows public hostname %s',
    hostname => expect(isPrivateOrLocalHostname(hostname)).toBe(false),
  );
});

describe('displayDomain and faviconUrlFor', () => {
  it('formats domains and special URLs', () => {
    expect(displayDomain('https://www.example.com/path')).toBe('example.com');
    expect(displayDomain('file:///tmp/example.html')).toBe('Local file');
    expect(displayDomain('invalid')).toBe('Unavailable');
  });

  it('only creates eligible public favicon requests', () => {
    expect(faviconUrlFor('https://www.example.com/path')).toContain('example.com.ico');
    expect(faviconUrlFor('https://localhost:3000')).toBe('');
    expect(faviconUrlFor('https://example.com', true)).toBe('');
    expect(faviconUrlFor('file:///tmp/example.html')).toBe('');
  });
});
