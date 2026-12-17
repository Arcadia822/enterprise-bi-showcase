export function sanitizeAvatarUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed) || trimmed.includes('\\')) {
    return undefined;
  }
  if (trimmed.startsWith('data:image/svg+xml;')) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
      return undefined;
    }
    try {
      const parsed = new URL(trimmed, 'https://placeholder.invalid');
      if (parsed.origin === 'https://placeholder.invalid' && parsed.pathname.startsWith('/')) {
        return trimmed;
      }
    } catch {
      return undefined;
    }
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname.length > 0 &&
      !parsed.username &&
      !parsed.password
    ) {
      return parsed.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function optimizeFeishuAvatarUrl(
  raw: string | undefined,
  _targetPx: 72 | 240 = 72,
): string | undefined {
  return sanitizeAvatarUrl(raw);
}
