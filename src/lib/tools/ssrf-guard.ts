import dns from 'dns/promises';
import net from 'net';

/**
 * Normalizes an IP string (strips URL brackets / IPv6 zone IDs).
 */
export function normalizeIp(raw: string): string {
  let ip = raw.trim();
  if (ip.startsWith('[') && ip.endsWith(']')) {
    ip = ip.slice(1, -1);
  }
  const zoneIndex = ip.indexOf('%');
  if (zoneIndex !== -1) {
    ip = ip.slice(0, zoneIndex);
  }
  return ip.toLowerCase();
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT + Alibaba metadata
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local + cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // Multicast (224/4) & reserved (240/4)
  return false;
}

function expandIpv6(ip: string): number[] | null {
  let addr = ip.toLowerCase();

  // Handle IPv4-embedded suffix (e.g., ::ffff:127.0.0.1)
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const v4Part = addr.slice(lastColon + 1);
    const v4Nums = v4Part.split('.').map(Number);
    if (v4Nums.length !== 4 || v4Nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = ((v4Nums[0] << 8) | v4Nums[1]).toString(16);
    const lo = ((v4Nums[2] << 8) | v4Nums[3]).toString(16);
    addr = `${addr.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const sides = addr.split('::');
  if (sides.length > 2) return null;

  const left = sides[0] ? sides[0].split(':') : [];
  const right = sides.length === 2 && sides[1] ? sides[1].split(':') : [];

  if (sides.length === 1 && left.length !== 8) return null;
  const missing = 8 - (left.length + right.length);
  if (sides.length === 2 && missing < 0) return null;

  const groups = sides.length === 2
    ? [...left, ...Array(missing).fill('0'), ...right]
    : left;

  if (groups.length !== 8) return null;

  const words: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    words.push(parseInt(g, 16));
  }
  return words;
}

function wordsToIpv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function isBlockedIpv6(ip: string): boolean {
  const words = expandIpv6(ip);
  if (!words) return true;

  const isAllZeroPrefix = words.slice(0, 5).every((w) => w === 0);

  // :: (unspecified) and ::1 (loopback)
  if (isAllZeroPrefix && words[5] === 0 && words[6] === 0 && (words[7] === 0 || words[7] === 1)) {
    return true;
  }

  // ::ffff:0:0/96 (IPv4-mapped IPv6) and ::/96 (IPv4-compatible)
  if (isAllZeroPrefix && (words[5] === 0xffff || words[5] === 0)) {
    return isBlockedIpv4(wordsToIpv4(words[6], words[7]));
  }

  // 64:ff9b::/96 (NAT64)
  if (words[0] === 0x0064 && words[1] === 0xff9b && words[2] === 0 && words[3] === 0 && words[4] === 0 && words[5] === 0) {
    return isBlockedIpv4(wordsToIpv4(words[6], words[7]));
  }

  // 2002::/16 (6to4 embeds IPv4 in words[1], words[2])
  if (words[0] === 0x2002) {
    return isBlockedIpv4(wordsToIpv4(words[1], words[2]));
  }

  // 2001::/32 (Teredo)
  if (words[0] === 0x2001 && words[1] === 0x0000) {
    return true;
  }

  // fc00::/7 (Unique Local Address: fc00..fdff)
  if ((words[0] & 0xfe00) === 0xfc00) {
    return true;
  }

  // fe80::/10 (Link-local) and fec0::/10 (Deprecated site-local)
  if ((words[0] & 0xffc0) === 0xfe80 || (words[0] & 0xffc0) === 0xfec0) {
    return true;
  }

  // ff00::/8 (Multicast)
  if ((words[0] & 0xff00) === 0xff00) {
    return true;
  }

  return false;
}

/**
 * Checks if an IPv4 or IPv6 address (including bracketed or IPv4-mapped IPv6) is internal/blocked.
 */
export function isBlockedIP(rawIp: string): boolean {
  const ip = normalizeIp(rawIp);
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) {
    return isBlockedIpv4(ip);
  }
  if (ipVersion === 6) {
    return isBlockedIpv6(ip);
  }
  return false;
}

/**
 * Checks if a hostname is explicitly blocked.
 */
export function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/\.+$/, '');
  return (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.endsWith('.internal') ||
    normalized === 'metadata.google.internal'
  );
}

/**
 * Validates a URL against SSRF rules.
 * Resolves all DNS A/AAAA records using dns.lookup (honoring /etc/hosts and IPv6)
 * and rejects private, loopback, link-local, metadata, and CGNAT targets.
 */
export async function validateUrl(
  urlStr: string,
  options: { allowLocalNetwork?: boolean } = {},
): Promise<{ allowed: boolean; reason?: string; resolvedAddresses?: string[] }> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { allowed: false, reason: 'Invalid URL format' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: 'Only HTTP and HTTPS protocols are allowed' };
  }

  const host = normalizeIp(parsed.hostname);
  if (!host) {
    return { allowed: false, reason: 'Missing hostname' };
  }

  // Always block cloud metadata IP even when allowLocalNetwork is enabled (e.g., local Ollama)
  if (host === '169.254.169.254' || host === 'metadata.google.internal') {
    return { allowed: false, reason: 'Blocked cloud metadata endpoint' };
  }

  if (!options.allowLocalNetwork && isBlockedHostname(host)) {
    return { allowed: false, reason: 'Blocked hostname' };
  }

  const literalFamily = net.isIP(host);
  if (literalFamily !== 0) {
    if (!options.allowLocalNetwork && isBlockedIP(host)) {
      return { allowed: false, reason: 'Blocked IP address' };
    }
    return { allowed: true, resolvedAddresses: [host] };
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { allowed: false, reason: 'DNS resolution returned no addresses' };
    }
    const resolvedAddresses: string[] = [];
    for (const record of records) {
      const addr = normalizeIp(record.address);
      if (addr === '169.254.169.254') {
        return { allowed: false, reason: 'Domain resolves to cloud metadata IP' };
      }
      if (!options.allowLocalNetwork && isBlockedIP(addr)) {
        return { allowed: false, reason: 'Domain resolves to a blocked IP address' };
      }
      resolvedAddresses.push(addr);
    }
    return { allowed: true, resolvedAddresses };
  } catch {
    return { allowed: false, reason: 'DNS resolution failed' };
  }
}

/**
 * Validates custom AI provider baseUrl.
 * Local model servers ('ollama', 'lmstudio') may target localhost/LAN; all others enforce public SSRF checks.
 */
export async function validateProviderBaseUrl(
  baseUrl: string,
  providerType: string,
): Promise<{ allowed: boolean; reason?: string }> {
  const isLocalEngine = providerType === 'ollama' || providerType === 'lmstudio';
  return validateUrl(baseUrl, { allowLocalNetwork: isLocalEngine });
}
