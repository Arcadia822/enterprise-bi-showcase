import {
  PII_SENTINEL,
  PII_SENTINEL_END,
  getPrivacySessionSalt,
  hashSeed,
  obfuscateDigits,
  obfuscateMoney,
  obfuscateNumber,
  resetPrivacySessionSalt,
  setPrivacySessionSalt,
  stripPiiSentinel,
} from '@local-bi/ui-kit/privacy';
import type { BiDataset } from '../data/types.ts';

export {
  PII_SENTINEL,
  PII_SENTINEL_END,
  getPrivacySessionSalt,
  hashSeed,
  obfuscateDigits,
  obfuscateMoney,
  obfuscateNumber,
  resetPrivacySessionSalt,
  setPrivacySessionSalt,
  stripPiiSentinel,
};

const UNASSIGNED = new Set([
  '',
  '-',
  '—',
  '未分配',
  '未指定',
  '未分配 PM',
  '未标注',
  '无关联项目',
  'Unassigned',
  'Unspecified',
  'N/A',
]);

const BASE_NON_PII_LABELS = [
  ...UNASSIGNED,
  'AI Robot',
  'DOOP产品部',
  '研发中心',
  '经营财务中心',
  'HR业务支持',
  'HR月度薪酬核算',
  '产研期间费用归集',
  'NovaPulse BI',
  'Factory I/O',
  '交付财务',
  'Finance Ops',
  '其他人员/中心',
  'Other Staff',
  '未登录用户',
  'Guest',
];

const NON_PII_LABELS = new Set<string>(BASE_NON_PII_LABELS);

const SAFE_CJK_SURNAMES = '云景远安清朗和宁明岚舟溪林风澄言简沐晨';
const SAFE_LATIN = 'aeiounrstlcmdh';
const ESCAPE_RE = /[.*+?^${}()|[\]\\]/g;
const WORD_CHAR = /[A-Za-z0-9_]/;

const MONEY_LITERAL_RE = /([+-−]?)\s*¥\s*[\d,]+(?:\.\d+)?(?:\s*(?:亿|万|M|k))?/g;
const EMAIL_RE = /[\w.+*•-]+@[\w*•-]+(?:\.[\w*•-]+)+/g;

let PERSON_RE: RegExp | null = null;
let PROJECT_RE: RegExp | null = null;
let CONTRACT_RE: RegExp | null = null;

function escapeRe(s: string): string {
  return s.replace(ESCAPE_RE, '\\$&');
}

function stripSentinel(value: string): string {
  return value.replace(/[\u2060\u2061]/g, '');
}

function obfuscateLatinToken(token: string, seedInit: number): string {
  let h = seedInit >>> 0;
  let out = '';
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i]!;
    if (/[A-Za-z]/.test(ch)) {
      h = (Math.imul(h, 1664525) + 1013904223 + ch.charCodeAt(0)) >>> 0;
      const mapped = SAFE_LATIN[h % SAFE_LATIN.length]!;
      out += ch === ch.toUpperCase() ? mapped.toUpperCase() : mapped;
    } else if (/\d/.test(ch)) {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      out += String((h >>> 24) % 10);
    } else {
      out += ch;
    }
  }
  return out;
}

function obfuscateAnySegment(segment: string, salt?: number): string {
  const clean = stripSentinel(segment);
  let h = hashSeed(clean, salt);
  let out = '';
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]!;
    if (/[\u4e00-\u9fff]/.test(ch)) {
      h = (Math.imul(h, 1664525) + 1013904223 + ch.charCodeAt(0)) >>> 0;
      out += SAFE_CJK_SURNAMES[h % SAFE_CJK_SURNAMES.length]!;
    } else if (/[A-Za-z]/.test(ch)) {
      h = (Math.imul(h, 1664525) + 1013904223 + ch.charCodeAt(0)) >>> 0;
      const mapped = SAFE_LATIN[h % SAFE_LATIN.length]!;
      out += ch === ch.toUpperCase() ? mapped.toUpperCase() : mapped;
    } else if (/\d/.test(ch)) {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      out += String(((h >>> 24) % 9) + 1);
    } else {
      out += ch;
    }
  }
  return out;
}

export function setPrivacyTokensFromDataset(ds: BiDataset): void {
  NON_PII_LABELS.clear();
  for (const lbl of BASE_NON_PII_LABELS) {
    NON_PII_LABELS.add(lbl);
  }
  for (const dept of ds.departments) {
    if (dept.nameZh) NON_PII_LABELS.add(dept.nameZh);
    if (dept.nameEn) NON_PII_LABELS.add(dept.nameEn);
    if (dept.parentOrgZh) NON_PII_LABELS.add(dept.parentOrgZh);
    if (dept.parentOrgEn) NON_PII_LABELS.add(dept.parentOrgEn);
  }
  for (const dept of ds.meta.taxonomy?.departments ?? []) {
    if (dept.labelZh) NON_PII_LABELS.add(dept.labelZh);
    if (dept.labelEn) NON_PII_LABELS.add(dept.labelEn);
    if (dept.canonicalLabelZh) NON_PII_LABELS.add(dept.canonicalLabelZh);
    for (const alias of dept.aliases ?? []) {
      if (alias) NON_PII_LABELS.add(alias);
    }
  }

  const personVariants = new Set<string>();
  const projectVariants = new Set<string>();
  const contractVariants = new Set<string>();

  const addPersonVariants = (raw?: string | null) => {
    if (!raw) return;
    const trimmed = raw.trim();
    if (!trimmed || NON_PII_LABELS.has(trimmed)) return;
    personVariants.add(trimmed);
    const m = trimmed.match(/^([^(（]+)[(（]([^)）]+)[)）]$/);
    if (m) {
      const en = m[1]!.trim();
      const zh = m[2]!.trim();
      if (en && !NON_PII_LABELS.has(en)) personVariants.add(en);
      if (zh && !NON_PII_LABELS.has(zh)) personVariants.add(zh);
    }
  };

  const addProjectVariant = (raw?: string | null) => {
    if (!raw) return;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length < 2 || NON_PII_LABELS.has(trimmed)) return;
    projectVariants.add(trimmed);
  };

  for (const am of ds.accountManagers) {
    addPersonVariants(am.name);
  }
  for (const br of ds.budgetReviews) {
    addPersonVariants(br.initiator);
    addPersonVariants(br.reviewer);
    addProjectVariant(br.title);
    addProjectVariant(br.projectName);
  }
  for (const proj of ds.projects) {
    addPersonVariants(proj.pm);
    addPersonVariants(proj.salesOwner);
    addProjectVariant(proj.name);
    addProjectVariant(proj.client);
    if (proj.contractNo && proj.contractNo.trim().length >= 4) {
      contractVariants.add(proj.contractNo.trim());
    }
  }
  for (const rec of ds.records) {
    addPersonVariants(rec.owner);
    addProjectVariant(rec.projectName);
    addProjectVariant(rec.counterparty);
    if (rec.contractNo && rec.contractNo.trim().length >= 4) {
      contractVariants.add(rec.contractNo.trim());
    }
  }

  const personList = [...personVariants].filter((s) => s.length >= 2).sort((a, b) => b.length - a.length);
  const projectList = [...projectVariants].filter((s) => s.length >= 3).sort((a, b) => b.length - a.length);
  const contractList = [...contractVariants].sort((a, b) => b.length - a.length);

  PERSON_RE = personList.length ? new RegExp(personList.map(escapeRe).join('|'), 'g') : null;
  PROJECT_RE = projectList.length ? new RegExp(projectList.map(escapeRe).join('|'), 'g') : null;
  CONTRACT_RE = contractList.length ? new RegExp(contractList.map(escapeRe).join('|'), 'g') : null;
}

function isSingleFramedSpan(value: string): boolean {
  if (value.length < 2) return false;
  if (!value.startsWith(PII_SENTINEL) || !value.endsWith(PII_SENTINEL_END)) return false;
  const inner = value.slice(1, -1);
  return !inner.includes(PII_SENTINEL) && !inner.includes(PII_SENTINEL_END);
}

export function maskEmail(
  email: string | null | undefined,
  masked: boolean,
  includeSentinel = true,
  salt?: number,
): string {
  if (!email) return email ?? '';
  if (!masked) return email;
  if (isSingleFramedSpan(email)) {
    return includeSentinel ? email : stripPiiSentinel(email);
  }
  const trimmed = stripPiiSentinel(email).trim();
  if (!trimmed || NON_PII_LABELS.has(trimmed)) return email;
  if (trimmed.includes('@')) {
    const [local, domain = 'demo.local'] = trimmed.split('@');
    const h = hashSeed(trimmed, salt);
    const domainParts = domain.split('.');
    const tld = domainParts.length > 1 ? domainParts[domainParts.length - 1]! : 'local';
    const maskedEmail = `${obfuscateLatinToken(local || 'user', h)}@${obfuscateLatinToken(domainParts[0] || 'workspace', h + 7)}.${tld}`;
    return includeSentinel ? `${PII_SENTINEL}${maskedEmail}${PII_SENTINEL_END}` : maskedEmail;
  }
  const out = obfuscateAnySegment(trimmed, salt);
  return includeSentinel ? `${PII_SENTINEL}${out}${PII_SENTINEL_END}` : out;
}

export function obfuscatePersonName(
  name: string | null | undefined,
  masked: boolean,
  includeSentinel = true,
  salt?: number,
): string {
  if (!name) return name ?? '';
  if (masked && isSingleFramedSpan(name)) {
    return includeSentinel ? name : stripPiiSentinel(name);
  }
  const clean = stripPiiSentinel(name);
  const trimmed = clean.trim();
  if (!masked || NON_PII_LABELS.has(trimmed)) return name;

  if (trimmed.includes('@')) {
    return maskEmail(clean, true, includeSentinel, salt);
  }

  const out = obfuscateAnySegment(clean, salt);
  return includeSentinel ? `${PII_SENTINEL}${out}${PII_SENTINEL_END}` : out;
}

export function obfuscateProjectName(
  name: string | null | undefined,
  masked: boolean,
  includeSentinel = true,
  salt?: number,
): string {
  if (!name) return name ?? '';
  if (masked && isSingleFramedSpan(name)) {
    return includeSentinel ? name : stripPiiSentinel(name);
  }
  const clean = stripPiiSentinel(name);
  const trimmed = clean.trim();
  if (!masked || NON_PII_LABELS.has(trimmed)) return name;

  const out = obfuscateAnySegment(clean, salt);
  return includeSentinel ? `${PII_SENTINEL}${out}${PII_SENTINEL_END}` : out;
}

export function obfuscateContractNo(
  code: string | null | undefined,
  masked: boolean,
  includeSentinel = true,
  salt?: number,
): string {
  if (!code) return code ?? '';
  if (masked && isSingleFramedSpan(code)) {
    return includeSentinel ? code : stripPiiSentinel(code);
  }
  const clean = stripPiiSentinel(code);
  const trimmed = clean.trim();
  if (!masked || UNASSIGNED.has(trimmed)) return code;
  const out = obfuscateDigits(clean, salt);
  return includeSentinel ? `${PII_SENTINEL}${out}${PII_SENTINEL_END}` : out;
}

function isWordBoundedMatch(source: string, match: RegExpMatchArray): boolean {
  const token = match[0]!;
  const idx = match.index ?? 0;
  if (token.includes('@')) return true;
  if (WORD_CHAR.test(token[0] ?? '') && WORD_CHAR.test(source[idx - 1] ?? '')) return false;
  if (WORD_CHAR.test(token[token.length - 1] ?? '') && WORD_CHAR.test(source[idx + token.length] ?? '')) {
    return false;
  }
  return true;
}

function replaceWithBounds(
  input: string,
  re: RegExp | null,
  replacer: (match: string) => string,
): string {
  if (!re || !input) return input;
  re.lastIndex = 0;
  let out = '';
  let last = 0;
  for (const m of input.matchAll(re)) {
    const idx = m.index ?? 0;
    if (!isWordBoundedMatch(input, m)) continue;
    out += input.slice(last, idx) + replacer(m[0]!);
    last = idx + m[0]!.length;
  }
  return last === 0 ? input : out + input.slice(last);
}

function maskPlainFreeformSegment(segment: string, salt?: number): string {
  if (!segment) return segment;
  let out = stripSentinel(segment);
  out = replaceWithBounds(out, PROJECT_RE, (m) => obfuscateProjectName(m, true, false, salt));
  out = replaceWithBounds(out, CONTRACT_RE, (m) => obfuscateContractNo(m, true, false, salt));
  out = out.replace(EMAIL_RE, (m) => obfuscatePersonName(m, true, false, salt));
  out = replaceWithBounds(out, PERSON_RE, (m) => obfuscatePersonName(m, true, false, salt));
  out = out.replace(MONEY_LITERAL_RE, (m) => obfuscateMoney(m, false, salt));
  return out;
}

const FRAMED_SENTINEL_SPAN_RE = /\u2060([^\u2060\u2061]*)\u2061/g;

export function maskFreeformText(
  text: string,
  masked: boolean,
  includeSentinel = true,
  salt?: number,
): string {
  if (!masked || !text) return text;

  // Explicitly framed `\u2060...\u2061` spans are already atomically obfuscated; preserve them untouched
  // while masking 100% of text outside framed spans (and stripping any stray unclosed sentinels).
  if (text.includes(PII_SENTINEL) && text.includes(PII_SENTINEL_END)) {
    let out = '';
    let last = 0;
    let changed = false;
    FRAMED_SENTINEL_SPAN_RE.lastIndex = 0;
    for (const match of text.matchAll(FRAMED_SENTINEL_SPAN_RE)) {
      const idx = match.index ?? 0;
      const before = text.slice(last, idx);
      const maskedBefore = maskPlainFreeformSegment(before, salt);
      if (maskedBefore !== before) changed = true;
      out += maskedBefore;
      const inner = match[1] ?? '';
      out += includeSentinel ? `${PII_SENTINEL}${inner}${PII_SENTINEL_END}` : inner;
      changed = true;
      last = idx + match[0].length;
    }
    const tail = text.slice(last);
    const maskedTail = maskPlainFreeformSegment(tail, salt);
    if (maskedTail !== tail) changed = true;
    out += maskedTail;
    if (!includeSentinel) return stripSentinel(out);
    if (changed && !out.includes(PII_SENTINEL)) {
      return `${PII_SENTINEL}${out}${PII_SENTINEL_END}`;
    }
    return out;
  }

  const out = maskPlainFreeformSegment(text, salt);
  if (!includeSentinel) return out;
  return out !== text ? `${PII_SENTINEL}${out}${PII_SENTINEL_END}` : out;
}

/** Native tooltips (`title` / `aria-label`) cannot be CSS-blurred, so mask them with bullet characters. */
export function scrubTooltipText(text: string | null | undefined, masked: boolean): string {
  if (!text) return text ?? '';
  if (!masked) return text;
  const hadSentinel = text.includes(PII_SENTINEL) || text.includes('\u2061');
  let out = stripSentinel(text);
  out = replaceWithBounds(out, PROJECT_RE, (m) => m.replace(/[^\s_\-（）()·]/g, '•'));
  out = replaceWithBounds(out, CONTRACT_RE, (m) => m.replace(/\d/g, '•'));
  out = out.replace(EMAIL_RE, (m) => m.replace(/[^@.]/g, '•'));
  out = replaceWithBounds(out, PERSON_RE, (m) => m.replace(/[^\s（）()]/g, '•'));
  out = out.replace(MONEY_LITERAL_RE, (m) => m.replace(/\d/g, '•'));
  if (hadSentinel) {
    out = out.replace(/[\u4e00-\u9fffA-Za-z0-9]/g, '•');
  }
  return out;
}

export function containsSensitiveText(text: string | null | undefined): boolean {
  if (!text) return false;
  if (text.includes(PII_SENTINEL) || text.includes('\u2061')) return true;
  const trimmed = text.trim();
  if (trimmed.length < 2) return false;

  MONEY_LITERAL_RE.lastIndex = 0;
  if (MONEY_LITERAL_RE.test(trimmed)) return true;

  EMAIL_RE.lastIndex = 0;
  if (EMAIL_RE.test(trimmed)) return true;

  for (const re of [CONTRACT_RE, PROJECT_RE, PERSON_RE]) {
    if (!re) continue;
    re.lastIndex = 0;
    for (const m of trimmed.matchAll(re)) {
      if (isWordBoundedMatch(trimmed, m)) return true;
    }
  }
  return false;
}
