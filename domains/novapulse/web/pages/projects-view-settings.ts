import type { EffectivePermissionsResponse } from '@local-bi/contracts';
import {
  formatTaxonomyEnumLabel,
  resolveBudgetReviewStatus,
  resolveContractStatus,
  resolveOpportunityStatus,
} from '../../contracts/domain-taxonomy.ts';
import type {
  DepartmentKey,
  FeishuProjectStatusMeta,
  ProjectInlineMilestone,
  ProjectWithInlineMilestones,
} from '../data/types.ts';
import { isBudgetReviewAllowedByDataSource } from '../lib/permissions-scope.ts';

export type ProjectSummaryMetricId =
  | 'contract'
  | 'budget'
  | 'collected'
  | 'spend'
  | 'advanceGap';

export const DEFAULT_SUMMARY_METRIC_IDS: readonly ProjectSummaryMetricId[] = [
  'contract',
  'budget',
  'collected',
  'spend',
  'advanceGap',
];

export type KanbanGroupFieldId =
  | 'stage'
  | 'department'
  | 'opportunityStatus'
  | 'contractStatus'
  | 'budgetReviewStatus'
  | 'pm';

export type KanbanSummaryFieldId =
  | 'contractNo'
  | 'client'
  | 'department'
  | 'stage'
  | 'pm'
  | 'budgetReviewStatus'
  | 'advanceGap'
  | 'milestone'
  | 'tags';

export const ALL_KANBAN_SUMMARY_FIELD_IDS: readonly KanbanSummaryFieldId[] = [
  'contractNo',
  'client',
  'department',
  'stage',
  'pm',
  'budgetReviewStatus',
  'advanceGap',
  'milestone',
  'tags',
];

export type TimelineFirstColumnFieldId =
  | 'name'
  | 'contractNo'
  | 'client'
  | 'department'
  | 'pm';

export type TimelineStartFieldId =
  | 'ganttStart'
  | 'kickoffDate'
  | 'archiveDate'
  | 'milestoneDate';

export type TimelineEndFieldId =
  | 'ganttEnd'
  | 'acceptanceDate'
  | 'milestoneDate'
  | 'none';

export type TimelineScale = 'week' | 'month' | 'quarter';
export type TimelineZoom = 'focus' | 'full';

export type TimelineGroupFieldId =
  | 'none'
  | 'stage'
  | 'department'
  | 'opportunityStatus'
  | 'contractStatus'
  | 'budgetReviewStatus'
  | 'pm';

export type CalendarDateFieldId =
  | 'milestones'
  | 'kickoffDate'
  | 'acceptanceDate'
  | 'ganttStart'
  | 'ganttEnd'
  | 'archiveDate';

export type CalendarDisplayMode = 'month' | 'agenda';
export type CalendarWeekStartsOn = 'monday' | 'sunday';

export interface ProjectPerViewSettings {
  showSummaryBar: boolean;
  summaryMetricIds: ProjectSummaryMetricId[];
  kanbanFieldId: KanbanGroupFieldId;
  showAllStatuses: boolean;
  kanbanWipLimit: number | null;
  kanbanSummaryFieldIds: KanbanSummaryFieldId[];
  timelineFirstColumnFieldId: TimelineFirstColumnFieldId;
  timelineStartFieldId: TimelineStartFieldId;
  timelineEndFieldId: TimelineEndFieldId;
  timelineScale: TimelineScale;
  timelineZoom: TimelineZoom;
  timelineGroupFieldId: TimelineGroupFieldId;
  calendarDateFieldId: CalendarDateFieldId;
  calendarDisplay: CalendarDisplayMode;
  calendarWeekStartsOn: CalendarWeekStartsOn;
}

export const DEFAULT_PROJECT_VIEW_SETTINGS: ProjectPerViewSettings = {
  showSummaryBar: true,
  summaryMetricIds: [...DEFAULT_SUMMARY_METRIC_IDS],
  kanbanFieldId: 'stage',
  showAllStatuses: false,
  kanbanWipLimit: null,
  kanbanSummaryFieldIds: [],
  timelineFirstColumnFieldId: 'name',
  timelineStartFieldId: 'ganttStart',
  timelineEndFieldId: 'ganttEnd',
  timelineScale: 'month',
  timelineZoom: 'focus',
  timelineGroupFieldId: 'none',
  calendarDateFieldId: 'milestones',
  calendarDisplay: 'month',
  calendarWeekStartsOn: 'monday',
};

const VALID_SUMMARY_METRICS = new Set<ProjectSummaryMetricId>(DEFAULT_SUMMARY_METRIC_IDS);
const VALID_KANBAN_FIELDS = new Set<KanbanGroupFieldId>([
  'stage',
  'department',
  'opportunityStatus',
  'contractStatus',
  'budgetReviewStatus',
  'pm',
]);
const VALID_KANBAN_SUMMARY_FIELDS = new Set<KanbanSummaryFieldId>(ALL_KANBAN_SUMMARY_FIELD_IDS);
const VALID_TIMELINE_FIRST_COLS = new Set<TimelineFirstColumnFieldId>([
  'name',
  'contractNo',
  'client',
  'department',
  'pm',
]);
const VALID_TIMELINE_START_FIELDS = new Set<TimelineStartFieldId>([
  'ganttStart',
  'kickoffDate',
  'archiveDate',
  'milestoneDate',
]);
const VALID_TIMELINE_END_FIELDS = new Set<TimelineEndFieldId>([
  'ganttEnd',
  'acceptanceDate',
  'milestoneDate',
  'none',
]);
const VALID_TIMELINE_GROUP_FIELDS = new Set<TimelineGroupFieldId>([
  'none',
  'stage',
  'department',
  'opportunityStatus',
  'contractStatus',
  'budgetReviewStatus',
  'pm',
]);
const VALID_CALENDAR_DATE_FIELDS = new Set<CalendarDateFieldId>([
  'milestones',
  'kickoffDate',
  'acceptanceDate',
  'ganttStart',
  'ganttEnd',
  'archiveDate',
]);

export function normalizeSummaryMetricIds(
  raw?: readonly string[],
): ProjectSummaryMetricId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_SUMMARY_METRIC_IDS];
  const seen = new Set<ProjectSummaryMetricId>();
  for (const item of raw) {
    if (VALID_SUMMARY_METRICS.has(item as ProjectSummaryMetricId)) {
      seen.add(item as ProjectSummaryMetricId);
    }
  }
  return DEFAULT_SUMMARY_METRIC_IDS.filter((id) => seen.has(id));
}

export function normalizeKanbanFieldId(raw?: string): KanbanGroupFieldId {
  if (raw === 'status') return 'stage';
  return VALID_KANBAN_FIELDS.has(raw as KanbanGroupFieldId)
    ? (raw as KanbanGroupFieldId)
    : 'stage';
}

export function normalizeKanbanWipLimit(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const rounded = Math.round(raw);
  if (rounded < 1 || rounded > 999) return null;
  return rounded;
}

export function normalizeKanbanSummaryFieldIds(
  raw?: readonly string[],
): KanbanSummaryFieldId[] {
  if (!Array.isArray(raw)) return [];
  const out: KanbanSummaryFieldId[] = [];
  const seen = new Set<KanbanSummaryFieldId>();
  for (const item of raw) {
    if (
      VALID_KANBAN_SUMMARY_FIELDS.has(item as KanbanSummaryFieldId) &&
      !seen.has(item as KanbanSummaryFieldId)
    ) {
      seen.add(item as KanbanSummaryFieldId);
      out.push(item as KanbanSummaryFieldId);
    }
  }
  return out;
}

export function normalizeTimelineFirstColumnFieldId(
  raw?: string,
): TimelineFirstColumnFieldId {
  return VALID_TIMELINE_FIRST_COLS.has(raw as TimelineFirstColumnFieldId)
    ? (raw as TimelineFirstColumnFieldId)
    : 'name';
}

export function normalizeTimelineStartFieldId(raw?: string): TimelineStartFieldId {
  return VALID_TIMELINE_START_FIELDS.has(raw as TimelineStartFieldId)
    ? (raw as TimelineStartFieldId)
    : 'ganttStart';
}

export function normalizeTimelineEndFieldId(raw?: string): TimelineEndFieldId {
  return VALID_TIMELINE_END_FIELDS.has(raw as TimelineEndFieldId)
    ? (raw as TimelineEndFieldId)
    : 'ganttEnd';
}

export function normalizeTimelineScale(raw?: string): TimelineScale {
  if (raw === 'week' || raw === 'day') return 'week';
  if (raw === 'quarter') return 'quarter';
  return 'month';
}

export function normalizeTimelineZoom(raw?: string): TimelineZoom {
  return raw === 'full' ? 'full' : 'focus';
}

export function normalizeTimelineGroupFieldId(raw?: string): TimelineGroupFieldId {
  if (raw === 'status') return 'stage';
  return VALID_TIMELINE_GROUP_FIELDS.has(raw as TimelineGroupFieldId)
    ? (raw as TimelineGroupFieldId)
    : 'none';
}

export function normalizeCalendarDateFieldId(raw?: string): CalendarDateFieldId {
  return VALID_CALENDAR_DATE_FIELDS.has(raw as CalendarDateFieldId)
    ? (raw as CalendarDateFieldId)
    : 'milestones';
}

export function normalizeCalendarDisplay(raw?: string): CalendarDisplayMode {
  return raw === 'agenda' ? 'agenda' : 'month';
}

export function normalizeCalendarWeekStartsOn(raw?: string): CalendarWeekStartsOn {
  return raw === 'sunday' ? 'sunday' : 'monday';
}

export function stringArraysEqual(
  a: readonly string[],
  b: readonly string[],
): boolean {
  return a.length === b.length && a.every((v, idx) => v === b[idx]);
}

export interface ProjectGroupBucket {
  key: string;
  label: string;
  isPerson?: boolean;
  statusMeta?: FeishuProjectStatusMeta;
  items: ProjectWithInlineMilestones[];
  contractSum: number;
  order: number;
}

export function opaqueDomKey(prefix: string, raw: string): string {
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}-${(hash >>> 0).toString(36)}`;
}

function shortPersonName(raw: string, locale: 'zh' | 'en'): string {
  const m = raw.match(/^([^（(]+)[（(]([^）)]+)[）)]$/);
  if (!m) return raw;
  return locale === 'zh' ? m[2].trim() : m[1].trim();
}

export function buildProjectBuckets(params: {
  projects: readonly ProjectWithInlineMilestones[];
  allProjects?: readonly ProjectWithInlineMilestones[];
  fieldId: KanbanGroupFieldId;
  includeEmpty: boolean;
  phaseMetas: readonly FeishuProjectStatusMeta[];
  resolvePhaseKey: (p: ProjectWithInlineMilestones) => string;
  allowedDepts: readonly DepartmentKey[];
  getDepartmentLabel: (key: DepartmentKey | 'all') => string;
  taxonomyEnums?: {
    opportunityStatuses?: ReadonlyArray<{ code: string; labelZh: string }>;
    contractStatuses?: ReadonlyArray<{ code: string; labelZh: string }>;
    budgetReviewStatuses?: ReadonlyArray<{ code: string; labelZh: string }>;
  };
  effectivePermissions: EffectivePermissionsResponse | null | undefined;
  locale: 'zh' | 'en';
  maskName: (raw: string) => string;
}): ProjectGroupBucket[] {
  const {
    projects,
    allProjects,
    fieldId,
    includeEmpty,
    phaseMetas,
    resolvePhaseKey,
    allowedDepts,
    getDepartmentLabel,
    taxonomyEnums,
    effectivePermissions,
    locale,
    maskName,
  } = params;

  const isZh = locale === 'zh';
  const unassignedStatus = isZh ? '未标注' : 'Unspecified';
  const unassignedPerson = isZh ? '未指定' : 'Unassigned';
  const stageIdx = new Map(phaseMetas.map((s, i) => [s.key, i]));

  const buckets = new Map<string, ProjectGroupBucket>();

  if (includeEmpty) {
    if (fieldId === 'stage') {
      for (const meta of phaseMetas) {
        buckets.set(meta.key, {
          key: meta.key,
          label: isZh ? meta.labelZh : meta.labelEn,
          statusMeta: meta,
          items: [],
          contractSum: 0,
          order: stageIdx.get(meta.key) ?? 99,
        });
      }
    } else if (fieldId === 'department') {
      allowedDepts.forEach((dk, idx) => {
        buckets.set(dk, {
          key: dk,
          label: getDepartmentLabel(dk),
          items: [],
          contractSum: 0,
          order: idx,
        });
      });
    } else if (fieldId === 'opportunityStatus') {
      (taxonomyEnums?.opportunityStatuses ?? []).forEach((item, idx) => {
        const raw = item.labelZh || item.code;
        if (!raw) return;
        let key = raw;
        let label = formatTaxonomyEnumLabel('opportunity_status', raw, locale);
        try {
          const resolved = resolveOpportunityStatus(raw);
          key = resolved.labelZh;
          label = isZh ? resolved.labelZh : resolved.labelEn;
        } catch {}
        if (!buckets.has(key)) {
          buckets.set(key, { key, label, items: [], contractSum: 0, order: idx });
        }
      });
    } else if (fieldId === 'contractStatus') {
      (taxonomyEnums?.contractStatuses ?? []).forEach((item, idx) => {
        const raw = item.labelZh || item.code;
        if (!raw) return;
        let key = raw;
        let label = formatTaxonomyEnumLabel('contract_status', raw, locale);
        try {
          const resolved = resolveContractStatus(raw);
          key = resolved.labelZh;
          label = isZh ? resolved.labelZh : resolved.labelEn;
        } catch {}
        if (!buckets.has(key)) {
          buckets.set(key, { key, label, items: [], contractSum: 0, order: idx });
        }
      });
    } else if (fieldId === 'budgetReviewStatus') {
      const canSeeAnyBudget = (allProjects ?? projects).some((p) =>
        isBudgetReviewAllowedByDataSource(p, effectivePermissions),
      );
      if (canSeeAnyBudget) {
        (taxonomyEnums?.budgetReviewStatuses ?? []).forEach((item, idx) => {
          const raw = item.labelZh || item.code;
          if (!raw) return;
          let key = raw;
          let label = formatTaxonomyEnumLabel('budget_review_status', raw, locale);
          try {
            const resolved = resolveBudgetReviewStatus(raw);
            key = resolved.labelZh;
            label = isZh ? resolved.labelZh : resolved.labelEn;
          } catch {}
          if (!buckets.has(key)) {
            buckets.set(key, { key, label, items: [], contractSum: 0, order: idx });
          }
        });
      }
    } else if (fieldId === 'pm') {
      for (const p of allProjects ?? []) {
        const trimmedPm = p.pm.trim();
        const key = trimmedPm || unassignedPerson;
        if (!buckets.has(key)) {
          buckets.set(key, {
            key,
            label: trimmedPm ? maskName(shortPersonName(trimmedPm, locale)) : unassignedPerson,
            isPerson: Boolean(trimmedPm),
            items: [],
            contractSum: 0,
            order: 0,
          });
        }
      }
    }
  }

  for (const p of projects) {
    let key = '';
    let label = '';
    let statusMeta: FeishuProjectStatusMeta | undefined;
    let order = 999;

    if (fieldId === 'stage') {
      const phaseKey = resolvePhaseKey(p);
      const meta = phaseMetas.find((m) => m.key === phaseKey) ?? p.statusMeta;
      key = phaseKey;
      label = isZh ? meta.labelZh : meta.labelEn;
      statusMeta = meta;
      order = stageIdx.get(meta.key) ?? 99;
    } else if (fieldId === 'department') {
      key = p.departmentKey;
      label = p.departmentName || getDepartmentLabel(p.departmentKey);
      const deptOrder = allowedDepts.indexOf(p.departmentKey);
      order = deptOrder >= 0 ? deptOrder : 999;
    } else if (fieldId === 'opportunityStatus') {
      const raw = p.opportunityStatus?.trim();
      if (!raw) {
        key = unassignedStatus;
        label = unassignedStatus;
      } else {
        try {
          const resolved = resolveOpportunityStatus(raw);
          key = resolved.labelZh;
          label = isZh ? resolved.labelZh : resolved.labelEn;
        } catch {
          key = raw;
          label = formatTaxonomyEnumLabel('opportunity_status', raw, locale);
        }
      }
    } else if (fieldId === 'contractStatus') {
      const raw = p.contractStatus.trim();
      if (!raw) {
        key = unassignedStatus;
        label = unassignedStatus;
      } else {
        try {
          const resolved = resolveContractStatus(raw);
          key = resolved.labelZh;
          label = isZh ? resolved.labelZh : resolved.labelEn;
        } catch {
          key = raw;
          label = formatTaxonomyEnumLabel('contract_status', raw, locale);
        }
      }
    } else if (fieldId === 'budgetReviewStatus') {
      const raw = isBudgetReviewAllowedByDataSource(p, effectivePermissions)
        ? p.budgetReviewStatus?.trim()
        : null;
      if (!raw) {
        key = unassignedStatus;
        label = unassignedStatus;
      } else {
        try {
          const resolved = resolveBudgetReviewStatus(raw);
          key = resolved.labelZh;
          label = isZh ? resolved.labelZh : resolved.labelEn;
        } catch {
          key = raw;
          label = formatTaxonomyEnumLabel('budget_review_status', raw, locale);
        }
      }
    } else {
      const trimmedPm = p.pm.trim();
      key = trimmedPm || unassignedPerson;
      label = trimmedPm ? maskName(shortPersonName(trimmedPm, locale)) : unassignedPerson;
    }

    const existing = buckets.get(key);
    if (existing) {
      existing.items.push(p);
      existing.contractSum += p.contractAmountCny;
    } else {
      buckets.set(key, {
        key,
        label,
        isPerson: fieldId === 'pm' && Boolean(p.pm.trim()),
        statusMeta,
        items: [p],
        contractSum: p.contractAmountCny,
        order,
      });
    }
  }

  return Array.from(buckets.values())
    .filter((b) => includeEmpty || b.items.length > 0)
    .sort((a, b) => {
      if (fieldId === 'stage') return a.order - b.order;
      if (includeEmpty && a.items.length === 0 && b.items.length > 0) return 1;
      if (includeEmpty && a.items.length > 0 && b.items.length === 0) return -1;
      return b.contractSum - a.contractSum || a.order - b.order || a.label.localeCompare(b.label);
    });
}

function isIsoDate(raw: string | null | undefined): raw is string {
  if (typeof raw !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    Number.isFinite(dt.getTime()) &&
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function resolveProjectDateFieldValue(
  p: ProjectWithInlineMilestones,
  fieldId: Exclude<CalendarDateFieldId, 'milestones'> | TimelineStartFieldId | Exclude<TimelineEndFieldId, 'none'>,
): string | null {
  switch (fieldId) {
    case 'ganttStart':
      return isIsoDate(p.ganttStart) ? p.ganttStart : null;
    case 'ganttEnd':
      return isIsoDate(p.ganttEnd) ? p.ganttEnd : null;
    case 'kickoffDate':
      return isIsoDate(p.kickoffDate) ? p.kickoffDate : null;
    case 'acceptanceDate':
      return isIsoDate(p.acceptanceDate) ? p.acceptanceDate : null;
    case 'archiveDate':
      return isIsoDate(p.archiveDate) ? p.archiveDate : null;
    case 'milestoneDate':
      return isIsoDate(p.milestoneDate) ? p.milestoneDate : null;
  }
}

export function resolveProjectTimelineSpan(
  p: ProjectWithInlineMilestones,
  startFieldId: TimelineStartFieldId,
  endFieldId: TimelineEndFieldId,
): { start: string | null; end: string | null; isPoint: boolean } {
  const start = resolveProjectDateFieldValue(p, startFieldId);
  if (endFieldId === 'none') {
    return { start, end: start, isPoint: Boolean(start) };
  }
  const end = resolveProjectDateFieldValue(p, endFieldId);
  if (!start && !end) {
    return { start: null, end: null, isPoint: false };
  }
  if (start && end) {
    return start <= end
      ? { start, end, isPoint: start === end }
      : { start: end, end: start, isPoint: false };
  }
  const single = start ?? end;
  return { start: single, end: single, isPoint: true };
}

export interface TimelineDomainResult {
  minMs: number;
  maxMs: number;
  span: number;
  toPct: (iso: string) => number;
  ticks: Array<{ key: string; label: string; pct: number }>;
  todayPct: number;
  trackWidth: number;
}

export function buildTimelineDomain(params: {
  projects: readonly ProjectWithInlineMilestones[];
  focusYear: number;
  snapshotDate: string;
  timelineZoom: TimelineZoom;
  timelineScale: TimelineScale;
  startFieldId: TimelineStartFieldId;
  endFieldId: TimelineEndFieldId;
  isZh: boolean;
}): TimelineDomainResult {
  const {
    projects,
    focusYear,
    snapshotDate,
    timelineZoom,
    timelineScale,
    startFieldId,
    endFieldId,
    isZh,
  } = params;

  let minMs = Date.parse(`${focusYear}-01-01T00:00:00Z`);
  let maxMs = Date.parse(`${focusYear + 1}-02-01T00:00:00Z`);

  if (timelineZoom === 'full' && projects.length > 0) {
    let obsMin = Infinity;
    let obsMax = -Infinity;
    for (const p of projects) {
      const spanDates = resolveProjectTimelineSpan(p, startFieldId, endFieldId);
      if (spanDates.start) {
        const s = Date.parse(`${spanDates.start}T00:00:00Z`);
        if (Number.isFinite(s) && s < obsMin) obsMin = s;
      }
      if (spanDates.end) {
        const e = Date.parse(`${spanDates.end}T00:00:00Z`);
        if (Number.isFinite(e) && e > obsMax) obsMax = e;
      }
      for (const m of p.milestones) {
        if (!m.date) continue;
        const md = Date.parse(`${m.date}T00:00:00Z`);
        if (Number.isFinite(md)) {
          if (md < obsMin) obsMin = md;
          if (md > obsMax) obsMax = md;
        }
      }
    }
    if (Number.isFinite(obsMin) && Number.isFinite(obsMax)) {
      const pad = 14 * 86400000;
      minMs = obsMin - pad;
      maxMs = obsMax + pad;
    }
  }

  const span = Math.max(86400000 * 30, maxMs - minMs);
  const toPct = (iso: string) => {
    if (!iso) return 0;
    const tMs = Date.parse(`${iso}T00:00:00Z`);
    if (!Number.isFinite(tMs)) return 0;
    return Math.min(100, Math.max(0, ((tMs - minMs) / span) * 100));
  };

  const ticks: Array<{ key: string; label: string; pct: number }> = [];
  const startDt = new Date(minMs);

  if (timelineScale === 'week') {
    const dayMs = 86400000;
    const totalWeeks = Math.max(1, Math.ceil(span / (7 * dayMs)));
    const stepWeeks = totalWeeks > 120 ? Math.ceil(totalWeeks / 100) : 1;
    const cur = new Date(Date.UTC(startDt.getUTCFullYear(), startDt.getUTCMonth(), startDt.getUTCDate()));
    const offsetToMon = (cur.getUTCDay() + 6) % 7;
    cur.setUTCDate(cur.getUTCDate() - offsetToMon);
    while (cur.getTime() <= maxMs) {
      const ms = cur.getTime();
      if (ms >= minMs) {
        const y = cur.getUTCFullYear();
        const m = cur.getUTCMonth() + 1;
        const d = cur.getUTCDate();
        const pct = ((ms - minMs) / span) * 100;
        const label = `${m}/${d}`;
        ticks.push({ key: `${y}-${m}-${d}`, label, pct });
      }
      cur.setUTCDate(cur.getUTCDate() + 7 * stepWeeks);
    }
  } else {
    const totalMonths = Math.max(1, Math.ceil(span / (30.4375 * 86400000)));
    const stepMonths =
      timelineScale === 'quarter'
        ? 3
        : totalMonths > 60
          ? 2
          : 1;
    const firstMonth =
      timelineScale === 'quarter'
        ? Math.floor(startDt.getUTCMonth() / 3) * 3
        : startDt.getUTCMonth();
    const cur = new Date(Date.UTC(startDt.getUTCFullYear(), firstMonth, 1));
    while (cur.getTime() <= maxMs) {
      const ms = cur.getTime();
      if (ms >= minMs) {
        const y = cur.getUTCFullYear();
        const m = cur.getUTCMonth() + 1;
        const pct = ((ms - minMs) / span) * 100;
        const label =
          timelineScale === 'quarter'
            ? `${y} Q${Math.floor((m - 1) / 3) + 1}`
            : isZh
              ? `${y === focusYear ? '' : `${y.toString().slice(2)}/`}${m}月`
              : `${cur.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}${y === focusYear ? '' : ` '${y.toString().slice(2)}`}`;
        ticks.push({ key: `${y}-${m}`, label, pct });
      }
      cur.setUTCMonth(cur.getUTCMonth() + stepMonths);
    }
  }

  const months = Math.max(12, Math.round(span / (30.4375 * 86400000)));
  let trackWidth: number;
  if (timelineScale === 'week') {
    trackWidth = Math.max(timelineZoom === 'focus' ? 2400 : 4800, ticks.length * 46);
  } else if (timelineScale === 'quarter') {
    trackWidth = timelineZoom === 'focus' ? 960 : Math.max(1680, ticks.length * 140);
  } else {
    trackWidth = timelineZoom === 'focus' ? 1440 : Math.max(4224, months * 88);
  }

  const todayPct = snapshotDate ? toPct(snapshotDate) : -1;
  return { minMs, maxMs, span, toPct, ticks, todayPct, trackWidth };
}

export interface CalendarCell {
  iso: string;
  dayNum: number;
  isCurrentMonth: boolean;
}

export function buildCalendarCells(
  ym: string,
  weekStartsOn: CalendarWeekStartsOn = 'monday',
): CalendarCell[] {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return [];
  const [yStr, mStr] = ym.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const firstDay = new Date(Date.UTC(year, monthIdx, 1));
  const rawDay = firstDay.getUTCDay();
  const leadDays = weekStartsOn === 'sunday' ? rawDay : (rawDay + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const totalCells = Math.ceil((leadDays + daysInMonth) / 7) * 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dt = new Date(Date.UTC(year, monthIdx, 1 - leadDays + i));
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const day = dt.getUTCDate();
    const iso = `${y}-${m}-${String(day).padStart(2, '0')}`;
    cells.push({
      iso,
      dayNum: day,
      isCurrentMonth: y === year && dt.getUTCMonth() === monthIdx,
    });
  }
  return cells;
}

export function getCalendarWeekdays(
  isZh: boolean,
  weekStartsOn: CalendarWeekStartsOn = 'monday',
): string[] {
  if (weekStartsOn === 'sunday') {
    return isZh
      ? ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
      : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  }
  return isZh
    ? ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
    : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
}

export interface ProjectCalendarEvent {
  id: string;
  date: string;
  project: ProjectWithInlineMilestones;
  label: string;
  status: ProjectInlineMilestone['status'];
  amountCny?: number;
}

export function buildCalendarEventsByDate(params: {
  projects: readonly ProjectWithInlineMilestones[];
  dateFieldId: CalendarDateFieldId;
  isZh: boolean;
}): Map<string, ProjectCalendarEvent[]> {
  const { projects, dateFieldId, isZh } = params;
  const map = new Map<string, ProjectCalendarEvent[]>();

  const pushEvent = (date: string, ev: ProjectCalendarEvent) => {
    const list = map.get(date);
    if (list) list.push(ev);
    else map.set(date, [ev]);
  };

  if (dateFieldId === 'milestones') {
    for (const p of projects) {
      const projKey = p.id || p.contractNo;
      for (const m of p.milestones) {
        if (!m.date) continue;
        pushEvent(m.date, {
          id: `${projKey}-${m.id}`,
          date: m.date,
          project: p,
          label: m.label,
          status: m.status,
          amountCny: m.amountCny,
        });
      }
    }
    return map;
  }

  const fieldLabels: Record<Exclude<CalendarDateFieldId, 'milestones'>, { zh: string; en: string }> = {
    kickoffDate: { zh: '启动日期', en: 'Kickoff' },
    acceptanceDate: { zh: '验收日期', en: 'Acceptance' },
    ganttStart: { zh: '计划开始', en: 'Planned Start' },
    ganttEnd: { zh: '计划结束', en: 'Planned End' },
    archiveDate: { zh: '归档日期', en: 'Archived' },
  };
  const labelText = isZh ? fieldLabels[dateFieldId].zh : fieldLabels[dateFieldId].en;

  for (const p of projects) {
    const dateVal = resolveProjectDateFieldValue(p, dateFieldId);
    if (!dateVal) continue;
    const status: ProjectInlineMilestone['status'] =
      p.statusMeta.isCompleted || dateFieldId === 'archiveDate'
        ? 'done'
        : p.milestones.some((m) => m.status === 'overdue')
          ? 'overdue'
          : p.riskNodeCount > 0 || p.advanceGapCny > 0
            ? 'risk'
            : 'planned';
    const projKey = p.id || p.contractNo;
    pushEvent(dateVal, {
      id: `${projKey}-${dateFieldId}`,
      date: dateVal,
      project: p,
      label: labelText,
      status,
      amountCny: p.contractAmountCny > 0 ? p.contractAmountCny : undefined,
    });
  }

  return map;
}
