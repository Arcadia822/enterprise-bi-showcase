import {
  PII_SENTINEL,
  PII_SENTINEL_END,
  obfuscateDigits,
  obfuscateMoney,
  obfuscateNumber,
  stripPiiSentinel,
} from '@local-bi/ui-kit/privacy';

export {
  PII_SENTINEL,
  PII_SENTINEL_END,
  obfuscateDigits,
  obfuscateMoney,
  obfuscateNumber,
  stripPiiSentinel,
};

export type PrivacyDisplayKind = 'name' | 'text' | 'email' | 'money';

export function maskSensitiveName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    return '***';
  }
  if (trimmed.length <= 1) {
    return '*';
  }
  return `${trimmed[0]}${'*'.repeat(Math.min(3, trimmed.length - 1))}`;
}

export function maskSensitiveText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= 4) {
    return '****';
  }
  return `${trimmed.slice(0, 2)}***${trimmed.slice(-2)}`;
}

export function formatPlainAmount(value: number, fractionDigits = 2): string {
  if (!Number.isFinite(value)) {
    return '0.00';
  }
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

function maskEmailSegment(segment: string): string {
  if (segment.length <= 1) {
    return '*';
  }
  return `${segment[0]}***`;
}

export function maskSensitiveEmail(email: string, masked: boolean): string {
  if (!masked) {
    return email;
  }
  const trimmed = email.trim();
  if (!trimmed) {
    return '***';
  }
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || atIndex === trimmed.length - 1) {
    return maskSensitiveText(trimmed);
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const dotIndex = domain.lastIndexOf('.');
  const maskedLocal = maskEmailSegment(local);
  if (dotIndex > 0 && dotIndex < domain.length - 1) {
    const domainHead = domain.slice(0, dotIndex);
    const tld = domain.slice(dotIndex + 1);
    return `${maskedLocal}@${maskEmailSegment(domainHead)}.${tld}`;
  }
  return `${maskedLocal}@${maskEmailSegment(domain)}`;
}

export function formatDisplayAmount(
  value: number,
  masked: boolean,
  fractionDigits = 2,
): string {
  const plain = formatPlainAmount(value, fractionDigits);
  return masked ? obfuscateMoney(plain) : plain;
}

export function maskDisplayValue(
  value: string,
  masked: boolean,
  kind: PrivacyDisplayKind,
): string {
  if (!masked) {
    return value;
  }
  switch (kind) {
    case 'name':
      return maskSensitiveName(value);
    case 'text':
      return maskSensitiveText(value);
    case 'email':
      return maskSensitiveEmail(value, true);
    case 'money':
      return obfuscateMoney(value);
  }
}
