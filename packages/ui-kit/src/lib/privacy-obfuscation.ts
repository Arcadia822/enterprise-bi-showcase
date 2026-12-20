/** Zero-width Word Joiner sentinel framing already-obfuscated spans so PrivacyBlurGuard spots them and freeform masking stays idempotent. */
export const PII_SENTINEL = '\u2060';
export const PII_SENTINEL_END = '\u2061';

function generateRandomSalt(): number {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    cryptoObj.getRandomValues(buf);
    return buf[0]! >>> 0;
  }
  const timePart = Math.imul(Date.now() >>> 0, 2654435761) >>> 0;
  const randPart = Math.floor(Math.random() * 0x1_0000_0000) >>> 0;
  return (timePart ^ randPart) >>> 0;
}

let sessionSalt: number = generateRandomSalt();

export function getPrivacySessionSalt(): number {
  return sessionSalt;
}

export function setPrivacySessionSalt(salt: number): void {
  sessionSalt = salt >>> 0;
}

export function resetPrivacySessionSalt(): number {
  let next = generateRandomSalt();
  if (next === sessionSalt) {
    next = (next + 0x9e3779b9) >>> 0;
  }
  sessionSalt = next;
  return sessionSalt;
}

export function hashSeed(input: string, salt?: number): number {
  const resolvedSalt = (salt ?? sessionSalt) >>> 0;
  let h = 2166136261;
  h ^= resolvedSalt & 0xff;
  h = Math.imul(h, 16777619);
  h ^= (resolvedSalt >>> 8) & 0xff;
  h = Math.imul(h, 16777619);
  h ^= (resolvedSalt >>> 16) & 0xff;
  h = Math.imul(h, 16777619);
  h ^= (resolvedSalt >>> 24) & 0xff;
  h = Math.imul(h, 16777619);
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function stripPiiSentinel(value: string): string {
  return value.includes(PII_SENTINEL) || value.includes(PII_SENTINEL_END)
    ? value.replace(/[\u2060\u2061]/g, '')
    : value;
}

export function obfuscateDigits(text: string, salt?: number): string {
  const clean = stripPiiSentinel(text);
  let h = hashSeed(clean, salt) ^ 0x9e3779b9;
  let digitIdx = 0;
  return clean.replace(/\d/g, (d) => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    let next = ((h >>> 24) % 9) + 1;
    if (digitIdx > 0 && d === '0') {
      next = (h >>> 20) % 10;
    }
    if (String(next) === d) {
      next = (next % 9) + 1;
    }
    digitIdx += 1;
    return String(next);
  });
}

export function obfuscateNumber(value: number, decimals = 0, salt?: number): number {
  if (!Number.isFinite(value) || value === 0) return value;
  const sign = value < 0 ? -1 : 1;
  const absStr = Math.abs(value).toFixed(decimals);
  const masked = obfuscateDigits(absStr, salt);
  const parsed = Number(masked);
  return Number.isFinite(parsed) ? sign * parsed : value;
}

export function obfuscateMoney(formatted: string, includeSentinel = true, salt?: number): string {
  const clean = stripPiiSentinel(formatted);
  const masked = obfuscateDigits(clean, salt);
  return includeSentinel ? `${PII_SENTINEL}${masked}${PII_SENTINEL_END}` : masked;
}
