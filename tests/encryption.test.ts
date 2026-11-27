import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { encryptApiKey, decryptApiKey } from '@/lib/security/encryption';

describe('API key encryption (AES-256-GCM)', () => {
  const originalKey = process.env.ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.ENCRYPTION_KEY;
    } else {
      process.env.ENCRYPTION_KEY = originalKey;
    }
  });

  it('encrypts and decrypts back to the exact plaintext', () => {
    const secret = 'sk-proj-test-key-1234567890';
    const ciphertext = encryptApiKey(secret);
    expect(ciphertext).not.toContain(secret);
    expect(ciphertext.split(':')).toHaveLength(3);
    expect(decryptApiKey(ciphertext)).toBe(secret);
  });

  it('produces unique IVs across identical inputs', () => {
    const c1 = encryptApiKey('identical-secret');
    const c2 = encryptApiKey('identical-secret');
    expect(c1).not.toBe(c2);
    expect(decryptApiKey(c1)).toBe('identical-secret');
    expect(decryptApiKey(c2)).toBe('identical-secret');
  });

  it('rejects missing or invalid length ENCRYPTION_KEY', () => {
    delete process.env.ENCRYPTION_KEY;
    expect(() => encryptApiKey('abc')).toThrow(/ENCRYPTION_KEY/);

    process.env.ENCRYPTION_KEY = 'short-hex';
    expect(() => encryptApiKey('abc')).toThrow(/64-character/);
  });

  it('rejects tampered ciphertext, short IVs, or invalid formats', () => {
    const valid = encryptApiKey('my-api-key');
    const [iv, tag, data] = valid.split(':');

    const flippedTag = (tag.startsWith('a') ? 'b' : 'a') + tag.slice(1);
    expect(() => decryptApiKey(`${iv}:${flippedTag}:${data}`)).toThrow();
    expect(() => decryptApiKey('badformat')).toThrow();
    expect(() => decryptApiKey(`abcd:${tag}:${data}`)).toThrow();
  });
});
