import { describe, expect, it } from 'vitest';
import { isIosSafari, swAllowed } from './pwa';

describe('pwa', () => {
  it('service worker só em HTTPS ou localhost', () => {
    expect(swAllowed({ protocol: 'https:', hostname: 'casa.exemplo.com' })).toBe(true);
    expect(swAllowed({ protocol: 'http:', hostname: 'localhost' })).toBe(true);
    expect(swAllowed({ protocol: 'http:', hostname: '127.0.0.1' })).toBe(true);
    expect(swAllowed({ protocol: 'http:', hostname: '192.168.0.10' })).toBe(false);
  });
  it('detecta Safari do iOS (não Chrome iOS nem desktop)', () => {
    const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    expect(isIosSafari(safari)).toBe(true);
    expect(isIosSafari(safari.replace('Version/18.0', 'CriOS/120.0'))).toBe(false);
    expect(isIosSafari('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537.36')).toBe(false);
    expect(isIosSafari('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Version/17 Safari/605', 5)).toBe(true);
    expect(isIosSafari('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Version/17 Safari/605', 0)).toBe(false);
  });
});
