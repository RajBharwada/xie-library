import { describe, expect, it } from 'vitest';

import { isAllowedOrigin, parseAppOrigin } from '../../src/config/origin-policy.js';

describe('Application origin policy', () => {
  it.each([
    'http://localhost:8080',
    'http://127.0.0.1:5173',
    'https://library.xavier.ac.in',
    'https://example.com:8443',
    'http://[::1]:8080',
  ])('accepts canonical origin %s', (origin) => {
    expect(parseAppOrigin(origin)).toBe(origin);
  });

  it.each([
    '',
    'not-a-url',
    'null',
    '*',
    'ftp://example.com',
    'file:///tmp/test',
    'javascript:alert(1)',
    'https://user:pass@example.com',
    'https://example.com/login',
    'https://example.com?test=1',
    'https://example.com#fragment',
    'https://example.com/',
    'https://example.com:443',
    ' https://example.com',
    'https://EXAMPLE.COM',
  ])('rejects invalid or noncanonical origin %s', (origin) => {
    expect(() => parseAppOrigin(origin)).toThrow('Invalid application origin');
  });

  const allowed = 'https://library.xavier.ac.in';

  it('accepts the exact trusted origin', () => {
    expect(isAllowedOrigin(allowed, allowed)).toBe(true);
  });

  it.each([
    undefined,
    '',
    'null',
    '*',
    'http://library.xavier.ac.in',
    'https://library.xavier.ac.in:8443',
    'https://library.xavier.ac.in.evil.test',
    'https://evil.test',
    'https://library.xavier.ac.in/',
    'https://library.xavier.ac.in, https://evil.test',
  ])('rejects untrusted request origin %s', (origin) => {
    expect(isAllowedOrigin(origin, allowed)).toBe(false);
  });

  it('does not expose invalid configuration values', () => {
    expect(() => parseAppOrigin('https://user:synthetic-password@example.com')).toThrow(
      /^Invalid application origin$/,
    );
  });
});
