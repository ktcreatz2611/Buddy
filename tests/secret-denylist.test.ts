import { describe, it, expect } from 'vitest';
import { containsSecret, redactSecrets, isSecretLike } from '@/lib/memory/secret-denylist';

describe('Memory secret denylist', () => {
  it('detects common API keys, JWTs, DB URLs, and PEM blocks', () => {
    expect(containsSecret('token: sk-proj-abcdefghijklmnopqrstuvwxyz123456')).toBe(true);
    expect(containsSecret('anthropic sk-ant-api03-abcdefghijklmnopqrstuvwxyz')).toBe(true);
    expect(containsSecret('AIzaSyDummyKeyValue1234567890abcdefghijklmno')).toBe(true);
    expect(containsSecret('postgres://admin:supersecret@db.host.com:5432/prod')).toBe(true);
    expect(containsSecret('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature123')).toBe(true);
    expect(containsSecret('{"password": "my-secret-password"}')).toBe(true);
  });

  it('detects Luhn-valid payment card numbers and ignores invalid digit sequences', () => {
    // Valid Luhn test card (4111...)
    expect(containsSecret('Card: 4111 1111 1111 1111')).toBe(true);
    // Non-Luhn 16-digit ID
    expect(containsSecret('Order ID: 1234567890123456')).toBe(false);
  });

  it('redacts sensitive tokens in logs cleanly', () => {
    const input = 'Connect with postgres://user:pass123@localhost:5432/db and AIzaSyDummyKeyValue1234567890abcdefghijklmno';
    const clean = redactSecrets(input);
    expect(clean).not.toContain('pass123');
    expect(clean).not.toContain('AIzaSy');
    expect(clean).toContain('[REDACTED]');
  });

  it('flags sensitive key names safely without false-positiving on normal memory keys', () => {
    expect(isSecretLike('openai_api_key', 'abc')).toBe(true);
    expect(isSecretLike('coding_style', 'Prefer strict TypeScript')).toBe(false);
  });
});
