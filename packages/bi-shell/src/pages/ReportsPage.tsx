import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Download,
  Maximize2,
  RefreshCw,
  Sparkles,
  TableProperties,
} from 'lucide-react';
import type {
  DomainPermissionsCatalog,
  Locale,
  ReportDeliveryChannelDescriptor,
  ReportRoutineRecord,
  ReportRunRecord,
} from '@local-bi/contracts';
import {
  AgentRoutines,
  RoutineReport,
  type Routine,
  type RoutineDestinationOption,
  type RoutineModelOption,
  type RoutineRun,
  type RoutineRunResult,
  type RoutineSourceOption,
} from '@local-bi/ui-kit/arc/blocks/agent-routines';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import { useOptionalAppShell } from '../AppShellContext.tsx';
import { createReportsApiClient } from '../data/reports-client.ts';
import { downloadReportRunPdf } from './reports-pdf.ts';
import styles from './ReportsPage.module.css';

export interface ReportsPageLabels {
  readonly title: string;
  readonly subtitle: string;
  readonly refresh: string;
  readonly dismiss: string;
}

export interface AppReportsPageProps {
  readonly locale?: Locale;
  readonly apiBaseUrl?: string;
  readonly fetchProtected?: typeof fetch;
  readonly routeId?: string;
  readonly locationSearch?: string;
  readonly onSyncQueryParams?: (params: {
    readonly routine: string | null;
    readonly run: string | null;
  }) => void;
  readonly sourceCatalog?: readonly RoutineSourceOption[];
  readonly destinationCatalog?: readonly RoutineDestinationOption[];
  readonly modelCatalog?: readonly RoutineModelOption[];
  readonly permissionsCatalog?: DomainPermissionsCatalog | null;
  readonly labels?: Partial<ReportsPageLabels>;
  /** Enable AI badges & AI synthesis copy. Set false for zero-residue no-AI deployments. Default true. */
  readonly aiEnabled?: boolean;
}

function mapRunRecordToUiRun(run: ReportRunRecord): RoutineRun {
  return {
    id: run.runId,
    status: run.status,
    at: run.startedAt,
    durationMs: run.durationMs,
    summary: run.summary,
    report: run.analysis?.markdown,
    aiMode: run.aiMode,
    model: run.model,
    error: run.error,
  };
}

function mapRoutineRecordToUiRoutine(
  record: ReportRoutineRecord,
  runsOldestFirst: readonly ReportRunRecord[],
): Routine {
  const history = runsOldestFirst.map(mapRunRecordToUiRun);
  const latestWithReport = [...runsOldestFirst]
    .reverse()
    .find((run) => Boolean(run.analysis?.markdown));
  return {
    id: record.id,
    name: record.name,
    instruction: record.instruction,
    schedule: {
      frequency: record.schedule.frequency,
      time: record.schedule.time,
      ...(record.schedule.day !== undefined ? { day: record.schedule.day } : {}),
    },
    sources: [...record.sources],
    destination: record.destination,
    model: record.model,
    enabled: record.enabled,
    history,
    report: latestWithReport?.analysis?.markdown,
  };
}

function formatDeliveryChannelLabel(
  channel: ReportDeliveryChannelDescriptor,
  isZh: boolean,
): string {
  const normalized = channel.id.trim().toLowerCase();
  if (normalized === 'workspace') {
    return isZh ? '工作台报告档案' : 'Workspace Archive';
  }
  if (normalized === 'webhook') {
    return isZh ? '通用 Webhook 推送' : 'Generic Webhook';
  }
  if (normalized === 'feishu') {
    return isZh ? '飞书机器人 / 群聊推送' : 'Feishu Bot / Chat';
  }
  return channel.displayName?.trim() || channel.id;
}

export function buildReportDestinationCatalog(
  baseCatalog: readonly RoutineDestinationOption[] | undefined,
  backendChannels: readonly ReportDeliveryChannelDescriptor[],
  locale: Locale,
): readonly RoutineDestinationOption[] {
  const isZh = locale === 'zh';
  const out: RoutineDestinationOption[] = [];
  const seen = new Set<string>();

  const seed: readonly RoutineDestinationOption[] =
    baseCatalog && baseCatalog.length > 0
      ? baseCatalog
      : [
          {
            id: 'workspace',
            label: isZh ? '工作台报告档案' : 'Workspace Archive',
          },
        ];

  for (const item of seed) {
    const key = item.id.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }

  for (const ch of backendChannels) {
    const key = ch.id.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: ch.id,
      label: formatDeliveryChannelLabel(ch, isZh),
    });
  }

  return out;
}

export function buildReportSourcesFromCatalog(
  permissionsCatalog: DomainPermissionsCatalog | null | undefined,
  locale: Locale,
): readonly RoutineSourceOption[] {
  if (!permissionsCatalog?.dataSources?.length) return [];
  const isZh = locale === 'zh';
  return permissionsCatalog.dataSources.map((ds) => ({
    id: ds.key,
    name: isZh ? ds.label.zh : ds.label.en,
    keywords: [ds.key, ds.label.zh, ds.label.en].filter(Boolean),
  }));
}

interface ReportRunRichViewProps {
  routine: ReportRoutineRecord;
  run: ReportRunRecord;
  locale: Locale;
  surface: 'inline' | 'fullscreen';
  aiEnabled?: boolean;
}

function ReportRunRichView({
  routine,
  run,
  locale,
  surface,
  aiEnabled = true,
}: ReportRunRichViewProps) {
  const isZh = locale === 'zh';
  const txt = (zh: string, en: string) => (isZh ? zh : en);
  const snapshot = run.snapshot;
  const analysis = run.analysis;
  const showAiBadge = aiEnabled && run.aiMode === 'llm';

  return (
    <div
      className={styles.runDetail}
      data-testid={surface === 'fullscreen' ? 'report-run-fullscreen-body' : `report-run-detail-${run.runId}`}
    >
      <div className={styles.runBadges}>
        <Badge color={showAiBadge ? 'violet' : undefined} tone={showAiBadge ? undefined : 'info'}>
          {showAiBadge ? (
            <>
              <Sparkles size={11} strokeWidth={1.8} aria-hidden="true" />
              <span>
                {txt(`AI 分析 · ${run.model ?? routine.model}`, `AI Synthesis · ${run.model ?? routine.model}`)}
              </span>
            </>
          ) : (
            <>
              <TableProperties size={11} strokeWidth={1.8} aria-hidden="true" />
              <span>
                {aiEnabled
                  ? txt('结构化快照诊断（未配置 LLM）', 'Structured Snapshot Diagnostic')
                  : txt('结构化数据快照', 'Structured Data Snapshot')}
              </span>
            </>
          )}
        </Badge>
        <Badge tone={run.status === 'success' ? 'success' : run.status === 'failed' ? 'danger' : 'neutral'}>
          {run.status === 'success'
            ? txt('运行成功', 'Succeeded')
            : run.status === 'failed'
              ? txt('运行失败', 'Failed')
              : txt('已跳过', 'Skipped')}
        </Badge>
        <Badge tone="neutral">
          {run.trigger === 'schedule' ? txt('定时调度', 'Scheduled') : txt('手动运行', 'Manual')}
        </Badge>
        {run.delivery ? (
          <Badge
            tone={
              run.delivery.status === 'delivered'
                ? 'success'
                : run.delivery.status === 'failed'
                  ? 'danger'
                  : 'neutral'
            }
            data-testid={`report-run-delivery-badge-${run.runId}`}
          >
            {`${run.delivery.channel} · ${
              run.delivery.status === 'delivered'
                ? txt('已投递', 'Delivered')
                : run.delivery.status === 'failed'
                  ? txt('投递失败', 'Delivery failed')
                  : txt('已跳过投递', 'Delivery skipped')
            }`}
          </Badge>
        ) : null}
      </div>

      <p className={styles.metaLine}>
        {[
          `${txt('运行 ID', 'Run')} ${run.runId}`,
          `${txt('耗时', 'Duration')} ${run.durationMs} ms`,
          snapshot ? `${txt('数据版本', 'Release')} ${snapshot.dataVersion}` : null,
          snapshot ? (isZh ? snapshot.scopeSummary.zh : snapshot.scopeSummary.en) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>

      {snapshot && snapshot.metrics.length > 0 ? (
        <div className={styles.kpiGrid} data-testid="report-snapshot-kpis">
          {snapshot.metrics.map((metric) => (
            <div key={metric.key} className={styles.kpiCard}>
              <span className={styles.kpiLabel}>{isZh ? metric.label.zh : metric.label.en}</span>
              <span className={styles.kpiValue} data-tone={metric.tone ?? 'neutral'}>
                {metric.formattedValue}
              </span>
              {metric.detail ? <span className={styles.kpiDetail}>{metric.detail}</span> : null}
            </div>
          ))}
        </div>
      ) : null}

      {analysis ? (
        <div className={styles.analysisCard} data-testid="report-analysis-card">
          <RoutineReport report={analysis.markdown} streaming={false} />
          {aiEnabled && analysis.fallbackNotice ? (
            <div className={styles.fallbackBanner} data-testid="report-fallback-notice">
              <span>{isZh ? analysis.fallbackNotice.zh : analysis.fallbackNotice.en}</span>
              <div className={styles.envCodeRow}>
                {analysis.fallbackNotice.envVars.map((envVar) => (
                  <code key={envVar} className={styles.envCode}>
                    {envVar}
                  </code>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {snapshot && snapshot.sections.length > 0
        ? snapshot.sections.map((section) => (
            <div key={section.key} className={styles.tableSection}>
              <h5 className={styles.tableHeading}>
                {isZh ? section.title.zh : section.title.en}
              </h5>
              <div className={styles.tableWrap}>
                <table className={styles.dataTable}>
                  <thead>
                    <tr>
                      {section.columns.map((col) => (
                        <th
                          key={col.key}
                          className={col.align === 'right' ? styles.numCell : undefined}
                        >
                          {isZh ? col.label.zh : col.label.en}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.rows.map((row, rowIdx) => (
                      <tr key={`${section.key}-${rowIdx}`}>
                        {section.columns.map((col) => (
                          <td
                            key={col.key}
                            className={col.align === 'right' ? styles.numCell : undefined}
                          >
                            {row[col.key] ?? '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        : null}
    </div>
  );
}

function getSelectedRunForRoutine(
  map: Readonly<Record<string, string | null>>,
  routineId: string,
): string | null {
  return Object.prototype.hasOwnProperty.call(map, routineId) ? (map[routineId] ?? null) : null;
}

function makeReportsQuerySig(routine: string | null, run: string | null): string {
  return `${routine ?? ''}\0${run ?? ''}`;
}

export function AppReportsPage({
  locale: localeProp,
  apiBaseUrl: apiBaseUrlProp,
  fetchProtected: fetchProtectedProp,
  routeId: routeIdProp,
  locationSearch: locationSearchProp,
  onSyncQueryParams,
  sourceCatalog: sourceCatalogProp,
  destinationCatalog: destinationCatalogProp,
  modelCatalog: modelCatalogProp,
  permissionsCatalog,
  labels: labelOverrides,
  aiEnabled: aiEnabledProp,
}: AppReportsPageProps) {
  const appShell = useOptionalAppShell();
  const aiEnabled =
    aiEnabledProp ??
    appShell?.shell?.features?.aiEnabled ??
    appShell?.shell?.aiEnabled ??
    true;
  const locale: Locale = localeProp ?? appShell?.runtime.locale ?? 'zh';
  const usingRuntimeFetchProtected =
    Boolean(appShell?.runtime.fetchProtected) &&
    (!fetchProtectedProp || fetchProtectedProp === appShell?.runtime.fetchProtected);
  const fetchProtected =
    fetchProtectedProp ?? appShell?.runtime.fetchProtected ?? appShell?.runtime.fetchImpl;
  const apiBaseUrl = usingRuntimeFetchProtected
    ? undefined
    : (apiBaseUrlProp ?? appShell?.runtime.apiBaseUrl);
  const route = routeIdProp ?? appShell?.routeId ?? 'reports';
  const locationSearch =
    locationSearchProp ??
    appShell?.search ??
    (typeof window !== 'undefined' && window.location ? window.location.search : '');

  const isZh = locale === 'zh';
  const txt = useCallback((zh: string, en: string) => (isZh ? zh : en), [isZh]);

  const api = useMemo(
    () =>
      createReportsApiClient({
        fetchImpl: fetchProtected,
        apiBaseUrl,
      }),
    [apiBaseUrl, fetchProtected],
  );

  const initialUrlParams = useMemo(() => {
    const params = new URLSearchParams(locationSearch);
    return {
      routine: params.get('routine')?.trim() || null,
      run: params.get('run')?.trim() || null,
    };
    // Initial hydration only; subsequent popstate/favorite URL transitions are handled by effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [routineRecords, setRoutineRecords] = useState<readonly ReportRoutineRecord[]>([]);
  const [backendChannels, setBackendChannels] = useState<
    readonly ReportDeliveryChannelDescriptor[]
  >([]);
  const [runRecordsById, setRunRecordsById] = useState<ReadonlyMap<string, ReportRunRecord>>(
    () => new Map(),
  );
  const [runIdsByRoutine, setRunIdsByRoutine] = useState<ReadonlyMap<string, readonly string[]>>(
    () => new Map(),
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openRoutineId, setOpenRoutineId] = useState<string | null>(() => initialUrlParams.routine);
  const [selectedRunByRoutine, setSelectedRunByRoutine] = useState<Record<string, string | null>>(
    () =>
      initialUrlParams.routine && initialUrlParams.run
        ? { [initialUrlParams.routine]: initialUrlParams.run }
        : {},
  );
  const [fullscreenTarget, setFullscreenTarget] = useState<{
    routineId: string;
    runId: string;
  } | null>(null);

  const sourceCatalog = useMemo<readonly RoutineSourceOption[]>(() => {
    if (sourceCatalogProp) return sourceCatalogProp;
    return buildReportSourcesFromCatalog(permissionsCatalog, locale);
  }, [locale, permissionsCatalog, sourceCatalogProp]);

  const destinationCatalog = useMemo<readonly RoutineDestinationOption[]>(
    () => buildReportDestinationCatalog(destinationCatalogProp, backendChannels, locale),
    [backendChannels, destinationCatalogProp, locale],
  );

  const modelCatalog = useMemo<readonly RoutineModelOption[]>(
    () =>
      !aiEnabled
        ? []
        : (modelCatalogProp ?? [
            {
              id: 'auto',
              name: txt('服务端默认模型 / 自动降级', 'Server Default / Auto'),
              short: txt('自动', 'Auto'),
              provider: 'generic',
            },
            { id: 'gemini-3-8-flash', name: 'Gemini Flash', short: 'Gemini', provider: 'google' },
            { id: 'claude-sonnet-5-5', name: 'Claude Sonnet', short: 'Sonnet', provider: 'anthropic' },
            { id: 'gpt-6-luna', name: 'OpenAI GPT', short: 'GPT', provider: 'openai' },
          ]),
    [aiEnabled, modelCatalogProp, txt],
  );

  const pageLabels = useMemo<ReportsPageLabels>(
    () => ({
      title: labelOverrides?.title ?? txt('报告报表', 'Reports'),
      subtitle:
        labelOverrides?.subtitle ??
        (aiEnabled
          ? txt(
              '配置定时报告任务，基于授权数据快照实时采集并结合 AI 生成分析报告与历史归档。',
              'Configure scheduled report routines backed by authorized live data snapshots, AI analysis, and historical archives.',
            )
          : txt(
              '配置定时报告任务，基于授权数据快照实时采集并归档结构化报告。',
              'Configure scheduled report routines backed by authorized live data snapshots and historical archives.',
            )),
      refresh: labelOverrides?.refresh ?? txt('刷新', 'Refresh'),
      dismiss: labelOverrides?.dismiss ?? txt('关闭', 'Dismiss'),
    }),
    [aiEnabled, labelOverrides, txt],
  );

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const routineRunsSeqRef = useRef(0);
  const selectRunSeqRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const locationSearchRef = useRef(locationSearch);
  locationSearchRef.current = locationSearch;
  const openRoutineIdRef = useRef(openRoutineId);
  openRoutineIdRef.current = openRoutineId;
  const routineRecordsRef = useRef(routineRecords);
  routineRecordsRef.current = routineRecords;
  const runRecordsByIdRef = useRef(runRecordsById);
  runRecordsByIdRef.current = runRecordsById;
  const lastAppliedQuerySigRef = useRef<string>(
    makeReportsQuerySig(initialUrlParams.routine, initialUrlParams.run),
  );

  const syncReportsQuery = useCallback(
    (nextRoutine: string | null, nextRun: string | null) => {
      lastAppliedQuerySigRef.current = makeReportsQuerySig(nextRoutine, nextRun);
      if (onSyncQueryParams) {
        onSyncQueryParams({ routine: nextRoutine, run: nextRun });
        return;
      }
      if (appShell) {
        const params = new URLSearchParams(locationSearch);
        if (nextRoutine) params.set('routine', nextRoutine);
        else params.delete('routine');
        if (nextRun) params.set('run', nextRun);
        else params.delete('run');
        const qs = params.toString();
        const basePath =
          appShell.pathname && appShell.pathname.startsWith('/')
            ? appShell.pathname
            : `/${route.replace(/^\/+/, '')}`;
        appShell.navigate(`${basePath}${qs ? `?${qs}` : ''}`, { replace: true });
      }
    },
    [appShell, locationSearch, onSyncQueryParams, route],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const mergeRoutineRuns = useCallback((routineId: string, runs: readonly ReportRunRecord[]) => {
    setRunRecordsById((current) => {
      const next = new Map(current);
      for (const run of runs) {
        next.set(run.runId, run);
      }
      return next;
    });
    setRunIdsByRoutine((current) => {
      const next = new Map(current);
      const sorted = [...runs]
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
        .map((item) => item.runId);
      const existingIds = next.get(routineId) ?? [];
      const mergedSet = new Set([...existingIds, ...sorted]);
      const combined = Array.from(mergedSet);
      next.set(routineId, combined);
      return next;
    });
  }, []);

  const loadRoutineRuns = useCallback(
    async (routineId: string) => {
      const seq = ++routineRunsSeqRef.current;
      try {
        const runs = await api.listRuns({ routineId, limit: 20 });
        if (!mountedRef.current || routineRunsSeqRef.current !== seq) return;
        mergeRoutineRuns(routineId, runs);
      } catch {
        // Non-blocking background per-routine history refresh.
      }
    },
    [api, mergeRoutineRuns],
  );

  const hydrateRunDetailIfNeeded = useCallback(
    (runId: string, existingMap?: ReadonlyMap<string, ReportRunRecord>) => {
      const mapToCheck = existingMap ?? runRecordsByIdRef.current;
      const existing = mapToCheck.get(runId);
      if (existing && (existing.snapshot !== null || existing.status === 'failed')) {
        return;
      }
      const seq = ++selectRunSeqRef.current;
      void api
        .getRunDetail(runId)
        .then((detail) => {
          if (!mountedRef.current || selectRunSeqRef.current !== seq) return;
          mergeRoutineRuns(detail.routineId, [detail]);
        })
        .catch(() => undefined);
    },
    [api, mergeRoutineRuns],
  );

  const loadData = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [routinesResult, runs] = await Promise.all([
        api.listRoutinesWithChannels(),
        api.listRuns({ limit: 200 }),
      ]);
      if (!mountedRef.current || loadSeqRef.current !== seq) return;
      const routines = routinesResult.routines;
      if (Array.isArray(routinesResult.deliveryChannels)) {
        setBackendChannels(routinesResult.deliveryChannels);
      }
      const byId = new Map<string, ReportRunRecord>();
      const grouped = new Map<string, ReportRunRecord[]>();
      for (const run of runs) {
        byId.set(run.runId, run);
        const list = grouped.get(run.routineId) ?? [];
        list.push(run);
        grouped.set(run.routineId, list);
      }
      const idsByRoutine = new Map<string, readonly string[]>();
      for (const [rId, list] of grouped.entries()) {
        list.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
        idsByRoutine.set(
          rId,
          list.map((item) => item.runId),
        );
      }
      setRoutineRecords(routines);
      setRunRecordsById(byId);
      setRunIdsByRoutine(idsByRoutine);
      hasLoadedRef.current = true;

      const currentParams = new URLSearchParams(locationSearchRef.current);
      const urlRoutine = currentParams.get('routine')?.trim() || null;
      const urlRun = currentParams.get('run')?.trim() || null;
      const candidateRoutine = urlRoutine ?? openRoutineIdRef.current;
      const matchedRoutine =
        candidateRoutine && routines.some((item) => item.id === candidateRoutine)
          ? candidateRoutine
          : null;
      const nextOpenId = matchedRoutine ?? (routines[0]?.id ?? null);
      setOpenRoutineId(nextOpenId);

      if (currentParams.has('routine') || currentParams.has('run')) {
        if (!matchedRoutine) {
          setSelectedRunByRoutine({});
          syncReportsQuery(nextOpenId, null);
        } else if (urlRun) {
          setSelectedRunByRoutine((current) =>
            getSelectedRunForRoutine(current, matchedRoutine) === urlRun
              ? current
              : { ...current, [matchedRoutine]: urlRun },
          );
          hydrateRunDetailIfNeeded(urlRun, byId);
        }
      }
    } catch (err) {
      if (!mountedRef.current || loadSeqRef.current !== seq) return;
      setError(
        err instanceof Error ? err.message : txt('加载报告任务失败', 'Failed to load report routines'),
      );
    } finally {
      if (mountedRef.current && loadSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [api, hydrateRunDetailIfNeeded, syncReportsQuery, txt]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (route !== 'reports') return;
    const params = new URLSearchParams(locationSearch);
    const reqRoutine = params.get('routine')?.trim() || null;
    const reqRun = params.get('run')?.trim() || null;
    const sig = makeReportsQuerySig(reqRoutine, reqRun);
    if (lastAppliedQuerySigRef.current === sig) return;
    lastAppliedQuerySigRef.current = sig;

    if (reqRoutine) {
      if (
        hasLoadedRef.current &&
        !routineRecordsRef.current.some((item) => item.id === reqRoutine)
      ) {
        const fallbackId = routineRecordsRef.current[0]?.id ?? null;
        setOpenRoutineId(fallbackId);
        setSelectedRunByRoutine({});
        syncReportsQuery(fallbackId, null);
        return;
      }
      setOpenRoutineId(reqRoutine);
      setSelectedRunByRoutine((current) =>
        getSelectedRunForRoutine(current, reqRoutine) === reqRun
          ? current
          : { ...current, [reqRoutine]: reqRun },
      );
      if (reqRun) {
        hydrateRunDetailIfNeeded(reqRun);
      }
    } else {
      setSelectedRunByRoutine((current) => (Object.keys(current).length > 0 ? {} : current));
      const fallbackId = routineRecordsRef.current[0]?.id ?? null;
      if (fallbackId !== null) {
        setOpenRoutineId(fallbackId);
      }
    }
  }, [hydrateRunDetailIfNeeded, locationSearch, route, syncReportsQuery]);

  const handleOpenRoutineChange = useCallback(
    (nextId: string | null) => {
      const nextRun = nextId ? getSelectedRunForRoutine(selectedRunByRoutine, nextId) : null;
      setOpenRoutineId(nextId);
      syncReportsQuery(nextId, nextRun);
      if (nextId) {
        void loadRoutineRuns(nextId);
      }
    },
    [loadRoutineRuns, selectedRunByRoutine, syncReportsQuery],
  );

  const routineRecordById = useMemo(
    () => new Map(routineRecords.map((item) => [item.id, item])),
    [routineRecords],
  );

  const uiRoutines = useMemo<Routine[]>(
    () =>
      routineRecords.map((record) => {
        const ids = runIdsByRoutine.get(record.id) ?? [];
        const runs = ids
          .map((runId) => runRecordsById.get(runId))
          .filter((item): item is ReportRunRecord => Boolean(item))
          .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
        return mapRoutineRecordToUiRoutine(record, runs);
      }),
    [routineRecords, runIdsByRoutine, runRecordsById],
  );

  const handleSave = useCallback(
    async (routine: Routine, meta: { created: boolean }) => {
      setError(null);
      try {
        const existingTimezone = routineRecordById.get(routine.id)?.schedule.timezone;
        const scheduleWithTimezone =
          existingTimezone &&
          !('timezone' in routine.schedule && (routine.schedule as { timezone?: string }).timezone)
            ? { ...routine.schedule, timezone: existingTimezone }
            : routine.schedule;
        const saved = meta.created
          ? await api.createRoutine({
              id: routine.id,
              name: routine.name,
              instruction: routine.instruction,
              schedule: scheduleWithTimezone,
              sources: routine.sources,
              destination: routine.destination,
              model: routine.model,
              enabled: routine.enabled,
            })
          : await api.updateRoutine(routine.id, {
              name: routine.name,
              instruction: routine.instruction,
              schedule: scheduleWithTimezone,
              sources: routine.sources,
              destination: routine.destination,
              model: routine.model,
              enabled: routine.enabled,
            });
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setRoutineRecords((current) => {
          const exists = current.some((item) => item.id === saved.id);
          return exists
            ? current.map((item) => (item.id === saved.id ? saved : item))
            : [saved, ...current];
        });
        if (meta.created) {
          setOpenRoutineId(saved.id);
          syncReportsQuery(saved.id, null);
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setRoutineRecords((current) => [...current]);
        setError(err instanceof Error ? err.message : txt('保存任务失败', 'Failed to save routine'));
      }
    },
    [api, routineRecordById, syncReportsQuery, txt],
  );

  const handleToggle = useCallback(
    async (id: string, enabled: boolean) => {
      setError(null);
      try {
        const updated = await api.updateRoutine(id, { enabled });
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setRoutineRecords((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
      } catch (err) {
        if (!mountedRef.current) return;
        setRoutineRecords((current) => [...current]);
        setError(err instanceof Error ? err.message : txt('更新任务状态失败', 'Failed to toggle routine'));
      }
    },
    [api, txt],
  );

  const handleDelete = useCallback(
    async (routine: Routine) => {
      setError(null);
      try {
        await api.deleteRoutine(routine.id);
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        const remaining = routineRecordsRef.current.filter((item) => item.id !== routine.id);
        setRoutineRecords(remaining);
        setRunIdsByRoutine((current) => {
          const next = new Map(current);
          next.delete(routine.id);
          return next;
        });
        setSelectedRunByRoutine((current) => {
          if (!Object.prototype.hasOwnProperty.call(current, routine.id)) return current;
          const next = { ...current };
          delete next[routine.id];
          return next;
        });
        if (openRoutineIdRef.current === routine.id) {
          const nextFallbackId = remaining[0]?.id ?? null;
          setOpenRoutineId(nextFallbackId);
          syncReportsQuery(nextFallbackId, null);
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setRoutineRecords((current) => [...current]);
        setError(err instanceof Error ? err.message : txt('删除任务失败', 'Failed to delete routine'));
      }
    },
    [api, syncReportsQuery, txt],
  );

  const handleRun = useCallback(
    async (routine: Routine): Promise<RoutineRunResult> => {
      setError(null);
      const response = await api.runRoutineNow(routine.id);
      if (mountedRef.current) {
        loadSeqRef.current += 1;
        setRoutineRecords((current) =>
          current.map((item) => (item.id === response.routine.id ? response.routine : item)),
        );
        setRunRecordsById((current) => {
          const next = new Map(current);
          next.set(response.run.runId, response.run);
          return next;
        });
        setRunIdsByRoutine((current) => {
          const next = new Map(current);
          const prev = next.get(response.routine.id) ?? [];
          if (!prev.includes(response.run.runId)) {
            next.set(response.routine.id, [...prev, response.run.runId]);
          }
          return next;
        });
        setSelectedRunByRoutine((current) => ({ ...current, [response.routine.id]: null }));
        setOpenRoutineId(response.routine.id);
        syncReportsQuery(response.routine.id, null);
      }
      return {
        run: mapRunRecordToUiRun(response.run),
        report: response.run.analysis?.markdown,
      };
    },
    [api, syncReportsQuery],
  );

  const handleSelectRun = useCallback(
    (routine: Routine, run: RoutineRun | null) => {
      setSelectedRunByRoutine((current) => ({
        ...current,
        [routine.id]: run?.id ?? null,
      }));
      syncReportsQuery(routine.id, run?.id ?? null);
      if (!run) return;
      hydrateRunDetailIfNeeded(run.id);
    },
    [hydrateRunDetailIfNeeded, syncReportsQuery],
  );

  const handleDownloadPdf = useCallback(
    (routine: ReportRoutineRecord, run: ReportRunRecord) => {
      downloadReportRunPdf(routine, run, locale, { aiEnabled });
    },
    [aiEnabled, locale],
  );

  const renderRunActions = useCallback(
    (routine: Routine, uiRun: RoutineRun | null) => {
      if (!uiRun) return null;
      const routineRec = routineRecordById.get(routine.id);
      const runRec = runRecordsById.get(uiRun.id);
      if (!routineRec || !runRec) return null;
      return (
        <>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-testid={`report-run-fullscreen-btn-${runRec.runId}`}
            onClick={() => setFullscreenTarget({ routineId: routineRec.id, runId: runRec.runId })}
          >
            <Maximize2 size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>{txt('全屏阅读', 'Fullscreen')}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            data-testid={`report-run-download-pdf-${runRec.runId}`}
            onClick={() => handleDownloadPdf(routineRec, runRec)}
          >
            <Download size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>{txt('下载 PDF', 'Download PDF')}</span>
          </Button>
        </>
      );
    },
    [handleDownloadPdf, routineRecordById, runRecordsById, txt],
  );

  const renderRunDetail = useCallback(
    (routine: Routine, uiRun: RoutineRun) => {
      const routineRec = routineRecordById.get(routine.id);
      const runRec = runRecordsById.get(uiRun.id);
      if (!routineRec || !runRec) {
        return uiRun.report ? <RoutineReport report={uiRun.report} /> : null;
      }
      return (
        <ReportRunRichView
          routine={routineRec}
          run={runRec}
          locale={locale}
          surface="inline"
          aiEnabled={aiEnabled}
        />
      );
    },
    [aiEnabled, locale, routineRecordById, runRecordsById],
  );

  const fullscreenRoutine = fullscreenTarget
    ? routineRecordById.get(fullscreenTarget.routineId) ?? null
    : null;
  const fullscreenRun = fullscreenTarget
    ? runRecordsById.get(fullscreenTarget.runId) ?? null
    : null;
  const isFullscreenOpen = Boolean(fullscreenRoutine && fullscreenRun);

  useEffect(() => {
    if (!isFullscreenOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body?.style?.overflow ?? '';
    if (document.body?.style) {
      document.body.style.overflow = 'hidden';
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const otherDialogs =
        typeof document.querySelectorAll === 'function'
          ? Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"]')).filter(
              (el) => el.getAttribute?.('data-testid') !== 'report-run-fullscreen-overlay',
            )
          : [];
      if (otherDialogs.length > 0) return;
      event.preventDefault();
      setFullscreenTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (document.body?.style) {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [isFullscreenOpen]);

  const fullscreenOverlayNode =
    fullscreenRoutine && fullscreenRun ? (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={fullscreenRun.analysis?.title ?? fullscreenRoutine.name}
        data-testid="report-run-fullscreen-overlay"
        className={styles.fullscreenOverlay}
      >
        <header className={styles.fullscreenToolbar}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="report-run-exit-fullscreen"
            onClick={() => setFullscreenTarget(null)}
          >
            <ArrowLeft size={14} strokeWidth={1.85} aria-hidden="true" />
            <span>{txt('退出全屏', 'Exit Fullscreen')}</span>
          </Button>

          <h2 className={styles.fullscreenTitle}>
            {fullscreenRun.analysis?.title ?? fullscreenRoutine.name}
          </h2>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-testid="report-run-fullscreen-download-pdf"
            onClick={() => handleDownloadPdf(fullscreenRoutine, fullscreenRun)}
          >
            <Download size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>{txt('下载 PDF', 'Download PDF')}</span>
          </Button>
        </header>

        <ScrollArea axis="vertical" overscroll="contain" className={styles.fullscreenScroll}>
          <article className={styles.fullscreenContent}>
            <div className={styles.fullscreenDocHeader}>
              <h1 className={styles.fullscreenDocTitle}>
                {fullscreenRun.analysis?.title ?? fullscreenRoutine.name}
              </h1>
              <p className={styles.pageSubtitle}>{fullscreenRoutine.instruction}</p>
            </div>
            <ReportRunRichView
              routine={fullscreenRoutine}
              run={fullscreenRun}
              locale={locale}
              surface="fullscreen"
              aiEnabled={aiEnabled}
            />
          </article>
        </ScrollArea>
      </div>
    ) : null;

  return (
    <div className={styles.page} data-testid="reports-page">
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1 className={styles.pageTitle}>{pageLabels.title}</h1>
          <p className={styles.pageSubtitle}>{pageLabels.subtitle}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-testid="reports-refresh-btn"
          disabled={loading}
          onClick={() => void loadData()}
        >
          <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>{pageLabels.refresh}</span>
        </Button>
      </header>

      {error ? (
        <div role="alert" className={styles.errorBanner} data-testid="reports-error-banner">
          <span>{error}</span>
          <Button type="button" size="sm" variant="ghost" onClick={() => setError(null)}>
            {pageLabels.dismiss}
          </Button>
        </div>
      ) : null}

      <AgentRoutines
        routines={uiRoutines}
        locale={locale}
        fullWidth
        className={styles.routinesCard}
        openId={openRoutineId}
        onOpenIdChange={handleOpenRoutineChange}
        selectedRunByRoutineId={selectedRunByRoutine}
        sourceCatalog={sourceCatalog}
        destinationCatalog={destinationCatalog}
        modelCatalog={modelCatalog}
        aiEnabled={aiEnabled}
        onRun={handleRun}
        onToggle={(id, enabled) => void handleToggle(id, enabled)}
        onSave={(routine, meta) => void handleSave(routine, meta)}
        onDelete={(routine) => void handleDelete(routine)}
        onSelectRun={handleSelectRun}
        renderRunActions={renderRunActions}
        renderRunDetail={renderRunDetail}
      />

      {fullscreenOverlayNode && typeof document !== 'undefined' && document.body
        ? createPortal(fullscreenOverlayNode, document.body)
        : fullscreenOverlayNode}
    </div>
  );
}

export { AppReportsPage as ReportsPage };
export default AppReportsPage;
