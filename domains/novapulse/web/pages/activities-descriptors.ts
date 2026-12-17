import type { BadgeColor, BadgeTone } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import type { DepartmentKey, DrilldownFilterState, Locale } from '../data/types.ts';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalizeIsoDate(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (!ISO_DATE_RE.test(trimmed)) return '';
  const year = Number(trimmed.slice(0, 4));
  const month = Number(trimmed.slice(5, 7));
  const day = Number(trimmed.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return '';
  }
  return trimmed;
}

export function getLocalTodayIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function resolveActivityDateCap(
  latestBusinessDay?: string | null,
  todayIso?: string,
): string {
  const rawToday = todayIso ? normalizeIsoDate(todayIso) : getLocalTodayIso();
  const rawBiz = normalizeIsoDate(latestBusinessDay);
  if (rawToday && rawBiz) {
    return rawToday >= rawBiz ? rawToday : rawBiz;
  }
  return rawToday || rawBiz;
}

export function isDateWithinCap(
  isoDate: string | null | undefined,
  dateCap: string,
): boolean {
  return Boolean(isoDate && (!dateCap || isoDate <= dateCap));
}

export type ActivityItemKind =
  | 'receipt'
  | 'spend'
  | 'budget'
  | 'milestone'
  | 'risk';

export type ActivityFilterCategory = 'receipts' | 'spend' | 'milestones';

export type ActivityDotTone = 'green' | 'sky' | 'amber' | 'teal' | 'rose';

export type ActivityPreviewSectionKind =
  | 'date'
  | 'dept'
  | 'category'
  | 'contract'
  | 'project'
  | 'counterparty'
  | 'person'
  | 'status'
  | 'docNo'
  | 'notes';

export interface ActivitySummarySegment {
  kind?: 'project' | 'contract' | 'person' | 'money' | 'plain';
  text?: string;
  userId?: string | null;
  money?: number;
  signed?: boolean;
}

export interface ActivityRowBadge {
  label: string;
  color?: BadgeColor;
  tone?: BadgeTone;
}

export interface ActivityInboxItem {
  id: string;
  kind: ActivityItemKind;
  date: string;
  month: string;
  category: ActivityFilterCategory;
  sortOrder: number;
  title: string;
  titleProjectName?: string;
  titleSuffix?: string;
  summaryText: string;
  summarySegments?: ActivitySummarySegment[];
  badges?: ActivityRowBadge[];
  amountValue?: number;
  amountSigned?: boolean;
  amountTone?: 'positive' | 'negative' | 'warning' | 'neutral';
  departmentKey: DepartmentKey | 'all';
  departmentLabel: string;
  subDept?: string;
  filterCategoryKey: string;
  categoryLabel: string;
  isHighRisk: boolean;
  isMicroOutflow?: boolean;
  searchBlob: string;
  contractNo?: string | null;
  projectName?: string;
  counterparty?: string;
  actorName?: string;
  actorUserId?: string | null;
  notes?: string;
  docNo?: string | null;
  statusLabel?: string;
  drilldownFilters?: DrilldownFilterState;
  drilldownTitleZh?: string;
  drilldownTitleEn?: string;
}

export interface ActivityPreviewSection {
  label: string;
  kind: ActivityPreviewSectionKind;
}

export interface ActivityItemDescriptor {
  kind: ActivityItemKind;
  dotTone: ActivityDotTone;
  getKindLabel(locale: Locale): string;
  getCompactSummary(item: ActivityInboxItem, locale: Locale): string;
  getPreviewSections(item: ActivityInboxItem, locale: Locale): ActivityPreviewSection[];
}

function buildOptionalSections(
  item: ActivityInboxItem,
  locale: Locale,
  orderedKinds: readonly ActivityPreviewSectionKind[],
): ActivityPreviewSection[] {
  const isZh = locale === 'zh';
  const labels: Record<ActivityPreviewSectionKind, string> = {
    date: isZh ? '业务日期' : 'Business Date',
    dept: isZh ? '组织' : 'Organization',
    category: isZh ? '业务分类' : 'Category',
    contract: isZh ? '合同编号' : 'Contract No.',
    project: isZh ? '关联项目' : 'Project',
    counterparty: isZh ? '往来方' : 'Counterparty',
    person: isZh ? '经办 / 负责人' : 'Owner',
    status: isZh ? '状态 / 风险' : 'Status / Risk',
    docNo: isZh ? '单据编号' : 'Document No.',
    notes: isZh ? '备注说明' : 'Notes',
  };

  const hasValue = (kind: ActivityPreviewSectionKind): boolean => {
    switch (kind) {
      case 'date':
        return Boolean(item.date);
      case 'dept':
        return Boolean(item.departmentLabel);
      case 'category':
        return Boolean(item.categoryLabel);
      case 'contract':
        return Boolean(item.contractNo);
      case 'project':
        return Boolean(item.projectName);
      case 'counterparty':
        return Boolean(item.counterparty);
      case 'person':
        return Boolean(item.actorName);
      case 'status':
        return Boolean(item.statusLabel || item.isHighRisk);
      case 'docNo':
        return Boolean(item.docNo);
      case 'notes':
        return Boolean(item.notes);
      default:
        return false;
    }
  };

  const sections: ActivityPreviewSection[] = [];
  for (const kind of orderedKinds) {
    if (hasValue(kind)) {
      sections.push({ label: labels[kind], kind });
    }
  }
  return sections;
}

const DEFAULT_RECEIPT_DESCRIPTOR: ActivityItemDescriptor = {
  kind: 'receipt',
  dotTone: 'green',
  getKindLabel(locale) {
    return locale === 'zh' ? '实际回款' : 'Receipt';
  },
  getCompactSummary(item, locale) {
    return item.summaryText || (locale === 'zh' ? '收到项目回款' : 'Collection received');
  },
  getPreviewSections(item, locale) {
    return buildOptionalSections(item, locale, [
      'date',
      'dept',
      'category',
      'contract',
      'project',
      'counterparty',
      'person',
      'docNo',
      'status',
      'notes',
    ]);
  },
};

const DEFAULT_SPEND_DESCRIPTOR: ActivityItemDescriptor = {
  kind: 'spend',
  dotTone: 'sky',
  getKindLabel(locale) {
    return locale === 'zh' ? '支出占用' : 'Spend';
  },
  getCompactSummary(item, locale) {
    return item.summaryText || (locale === 'zh' ? '新增经营支出' : 'Spend recorded');
  },
  getPreviewSections(item, locale) {
    return buildOptionalSections(item, locale, [
      'date',
      'dept',
      'category',
      'person',
      'counterparty',
      'project',
      'contract',
      'docNo',
      'status',
      'notes',
    ]);
  },
};

const DEFAULT_BUDGET_DESCRIPTOR: ActivityItemDescriptor = {
  kind: 'budget',
  dotTone: 'amber',
  getKindLabel(locale) {
    return locale === 'zh' ? '预算评审' : 'Budget Review';
  },
  getCompactSummary(item, locale) {
    return item.summaryText || (locale === 'zh' ? '预算评审状态更新' : 'Budget review updated');
  },
  getPreviewSections(item, locale) {
    return buildOptionalSections(item, locale, [
      'date',
      'dept',
      'category',
      'contract',
      'project',
      'counterparty',
      'person',
      'status',
      'notes',
    ]);
  },
};

const DEFAULT_MILESTONE_DESCRIPTOR: ActivityItemDescriptor = {
  kind: 'milestone',
  dotTone: 'teal',
  getKindLabel(locale) {
    return locale === 'zh' ? '关键节点' : 'Milestone';
  },
  getCompactSummary(item, locale) {
    return item.summaryText || (locale === 'zh' ? '项目节点状态更新' : 'Milestone updated');
  },
  getPreviewSections(item, locale) {
    return buildOptionalSections(item, locale, [
      'date',
      'dept',
      'category',
      'contract',
      'project',
      'counterparty',
      'person',
      'docNo',
      'status',
      'notes',
    ]);
  },
};

const DEFAULT_RISK_DESCRIPTOR: ActivityItemDescriptor = {
  kind: 'risk',
  dotTone: 'rose',
  getKindLabel(locale) {
    return locale === 'zh' ? '风险预警' : 'Risk Alert';
  },
  getCompactSummary(item, locale) {
    return item.summaryText || (locale === 'zh' ? '垫资风险升至高风险' : 'Risk escalated to high');
  },
  getPreviewSections(item, locale) {
    return buildOptionalSections(item, locale, [
      'date',
      'status',
      'dept',
      'category',
      'contract',
      'project',
      'counterparty',
      'person',
      'docNo',
      'notes',
    ]);
  },
};

export const ACTIVITY_DESCRIPTOR_REGISTRY: Record<ActivityItemKind, ActivityItemDescriptor> = {
  receipt: DEFAULT_RECEIPT_DESCRIPTOR,
  spend: DEFAULT_SPEND_DESCRIPTOR,
  budget: DEFAULT_BUDGET_DESCRIPTOR,
  milestone: DEFAULT_MILESTONE_DESCRIPTOR,
  risk: DEFAULT_RISK_DESCRIPTOR,
};

export function createActivityDescriptorRegistry(
  overrides?: Partial<Record<ActivityItemKind, ActivityItemDescriptor>>,
): Record<ActivityItemKind, ActivityItemDescriptor> {
  if (!overrides) return { ...ACTIVITY_DESCRIPTOR_REGISTRY };
  return {
    ...ACTIVITY_DESCRIPTOR_REGISTRY,
    ...overrides,
  };
}

export function getActivityDescriptor(
  kind: ActivityItemKind,
  registry: Record<ActivityItemKind, ActivityItemDescriptor> = ACTIVITY_DESCRIPTOR_REGISTRY,
): ActivityItemDescriptor {
  return registry[kind] ?? ACTIVITY_DESCRIPTOR_REGISTRY.milestone;
}
