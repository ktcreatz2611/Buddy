import { describe, it, expect } from 'vitest';
import { normalizeIp, validateUrl, validateProviderBaseUrl } from '@/lib/tools/ssrf-guard';

describe('SSRF guard', () => {
  it('normalizes bracketed IPv6 and zone identifiers', () => {
    expect(normalizeIp('[::1]')).toBe('::1');
    expect(normalizeIp('[fe80::1%eth0]')).toBe('fe80::1');
  });

  it('blocks private, loopback, metadata, CGNAT, and internal hosts', async () => {
    const blockedUrls = [
      'http://127.0.0.1:8080/secret',
      'http://localhost/admin',
      'http://localhost./admin',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://169.254.169.254/latest/meta-data/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://10.0.0.1/',
      'http://172.16.5.4/',
      'http://192.168.1.1/',
      'http://100.64.0.1/',
      'http://service.internal/health',
      'file:///etc/passwd',
      'ftp://example.com/data',
    ];

    for (const url of blockedUrls) {
      const result = await validateUrl(url);
      expect(result.allowed, `Expected blocked: ${url}`).toBe(false);
    }
  });

  it('allows public literal IP addresses', async () => {
    const res = await validateUrl('https://1.1.1.1/dns-query');
    expect(res.allowed).toBe(true);
  });

  it('allows localhost only for local inference engines and still blocks cloud metadata', async () => {
    expect((await validateProviderBaseUrl('http://localhost:11434/v1', 'ollama')).allowed).toBe(true);
    expect((await validateProviderBaseUrl('http://127.0.0.1:1234/v1', 'lmstudio')).allowed).toBe(true);
    expect((await validateProviderBaseUrl('http://127.0.0.1:8080/v1', 'custom')).allowed).toBe(false);
    expect((await validateProviderBaseUrl('http://169.254.169.254/v1', 'ollama')).allowed).toBe(false);
  });
});
