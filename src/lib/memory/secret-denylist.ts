const BASE_SECRET_PATTERNS: Array<{ source: string; flags: string }> = [
  { source: 'sk-(?:ant|proj|svcacct|admin|live|test)?-?[a-zA-Z0-9_-]{16,}', flags: 'g' }, // OpenAI, Anthropic, Stripe
  { source: '\\bAKIA[0-9A-Z]{16}\\b', flags: 'g' }, // AWS Access Key ID
  { source: '\\b[A-Z0-9]{20}:[A-Za-z0-9+/=]{40}\\b', flags: 'g' }, // AWS key:secret pair
  { source: '\\bAIza[0-9A-Za-z_-]{30,}\\b', flags: 'g' }, // Google API key
  { source: '\\bgsk_[0-9A-Za-z]{20,}\\b', flags: 'g' }, // Groq API key
  { source: '\\bgithub_pat_[A-Za-z0-9_]{20,}\\b', flags: 'g' }, // GitHub fine-grained PAT
  { source: '\\bgh[pousr]_[A-Za-z0-9_]{20,}\\b', flags: 'g' }, // GitHub classic tokens
  { source: '\\bxox[baprs]-[A-Za-z0-9-]{10,}\\b', flags: 'g' }, // Slack tokens
  { source: '\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\b', flags: 'g' }, // JWT
  { source: '-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY-----', flags: 'g' }, // PEM private keys
  { source: '(?:postgres|postgresql|mysql|redis|rediss|mongodb(?:\\+srv)?):\\/\\/[^:\\s]+:[^@\\s]+@\\S+', flags: 'gi' }, // DB URLs with credentials
  { source: '\\b\\d{3}-\\d{2}-\\d{4}\\b', flags: 'g' }, // US SSN
  { source: '"(?:password|passwd|secret|api_?key|access_?token|private_?key)"\\s*:\\s*"[^"]+"', flags: 'gi' }, // JSON secrets
  { source: '\\b(?:password|passwd)\\s*[:=]\\s*\\S+', flags: 'gi' }, // Key=value passwords
  { source: '\\bBearer\\s+[A-Za-z0-9._~+/-]{10,}=*', flags: 'gi' }, // Bearer tokens
];

const CARD_CANDIDATE_PATTERN = /\b\d(?:[ -]?\d){12,18}\b/g;

const SENSITIVE_KEY_PATTERN =
  /(?:^|[._-])(secret|password|passwd|passphrase|api_?key|apikey|access_?token|refresh_?token|auth_?token|private_?key|credential|bearer|jwt|ssn)(?:$|[._-])/i;

function isValidLuhn(digitsOnly: string): boolean {
  if (digitsOnly.length < 13 || digitsOnly.length > 19) return false;
  let sum = 0;
  let alternate = false;
  for (let i = digitsOnly.length - 1; i >= 0; i--) {
    let n = Number(digitsOnly[i]);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

export const SECRET_PATTERNS: RegExp[] = BASE_SECRET_PATTERNS.map((p) => new RegExp(p.source, p.flags));

/**
 * Checks if the text contains any matching secret patterns (including Luhn-verified card numbers).
 */
export function containsSecret(text: string): boolean {
  if (!text) return false;

  for (const def of BASE_SECRET_PATTERNS) {
    const regex = new RegExp(def.source, def.flags.replace('g', ''));
    if (regex.test(text)) {
      return true;
    }
  }

  for (const match of text.matchAll(CARD_CANDIDATE_PATTERN)) {
    const digits = match[0].replace(/[^0-9]/g, '');
    if (isValidLuhn(digits)) {
      return true;
    }
  }

  return false;
}

/**
 * Redacts secrets in the text by replacing them with [REDACTED].
 */
export function redactSecrets(text: string): string {
  if (!text) return text;
  let redacted = text;

  for (const def of BASE_SECRET_PATTERNS) {
    const regex = new RegExp(def.source, def.flags);
    redacted = redacted.replace(regex, '[REDACTED]');
  }

  redacted = redacted.replace(CARD_CANDIDATE_PATTERN, (candidate) => {
    const digits = candidate.replace(/[^0-9]/g, '');
    return isValidLuhn(digits) ? '[REDACTED]' : candidate;
  });

  return redacted;
}

/**
 * Recursively detects if a key-value pair or nested object contains secret-like data.
 */
export function isSecretLike(key: string, value: unknown): boolean {
  if (SENSITIVE_KEY_PATTERN.test(key) || containsSecret(key)) {
    return true;
  }

  if (typeof value === 'string') {
    return containsSecret(value);
  }

  if (Array.isArray(value)) {
    return value.some((item, idx) => isSecretLike(String(idx), item));
  }

  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).some(([k, v]) => isSecretLike(k, v));
  }

  return false;
}
