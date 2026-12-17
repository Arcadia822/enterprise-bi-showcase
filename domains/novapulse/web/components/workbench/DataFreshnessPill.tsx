import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import type { PlatformStatusResponse } from '@local-bi/contracts';
import { LocalizedTimestamp, useTimezone } from '@local-bi/ui-kit/arc/localized-timestamp';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import { useOptionalWorkbench } from '../../context/workbench-context.tsx';
import type { DatasetMetadata } from '../../data/types.ts';
import { useI18n } from '../../i18n/context.tsx';
import {
  computeDataFreshness,
  evaluateBatchFailure,
  type FreshnessStatus,
} from './data-freshness.ts';
import styles from './DataFreshnessPill.module.css';

export interface DataFreshnessPillProps {
  readonly asOfDate?: string | null;
  readonly meta: DatasetMetadata;
  readonly now?: Date;
  readonly batchHealth?: PlatformStatusResponse['batchHealth'] | null;
  readonly timeZone?: string;
  readonly 'data-testid'?: string;
  readonly className?: string;
}

function StatusIcon({
  status,
  failed,
}: {
  status: FreshnessStatus;
  failed: boolean;
}) {
  if (failed) {
    return (
      <AlertTriangle
        size={13}
        strokeWidth={1.75}
        aria-hidden="true"
        className={styles.statusIcon}
      />
    );
  }
  if (status === 'updated') {
    return (
      <CheckCircle2
        size={13}
        strokeWidth={1.75}
        aria-hidden="true"
        className={styles.statusIcon}
      />
    );
  }
  if (status === 'pending') {
    return (
      <Clock
        size={13}
        strokeWidth={1.75}
        aria-hidden="true"
        className={styles.statusIcon}
      />
    );
  }
  return (
    <RefreshCw
      size={13}
      strokeWidth={1.75}
      aria-hidden="true"
      className={styles.statusIcon}
    />
  );
}

export function DataFreshnessPill({
  asOfDate,
  meta,
  now,
  batchHealth,
  timeZone,
  'data-testid': testId = 'data-freshness-pill',
  className,
}: DataFreshnessPillProps) {
  const { locale } = useI18n();
  const tzCtx = useTimezone();
  const activeTimeZone = timeZone ?? tzCtx.timeZone;
  const workbench = useOptionalWorkbench();
  const isZh = locale === 'zh';
  const txt = (zh: string, en: string) => (isZh ? zh : en);

  const [open, setOpen] = useState(false);
  const [tickNow, setTickNow] = useState<Date>(() => now ?? new Date());
  const [fetchedBatchHealth, setFetchedBatchHealth] = useState<
    PlatformStatusResponse['batchHealth'] | null
  >(null);

  useEffect(() => {
    if (now) return;
    setTickNow(new Date());
    const id = setInterval(() => {
      setTickNow(new Date());
    }, 60_000);
    return () => clearInterval(id);
  }, [now]);

  const apiBaseUrl = workbench?.apiBaseUrl;
  const isAuthenticated = Boolean(workbench?.isAuthenticated);
  const fetchProtected = workbench?.fetchProtected;

  useEffect(() => {
    if (batchHealth !== undefined) {
      return;
    }
    const hasGlobalFetch = typeof globalThis.fetch === 'function';
    const useProtected = Boolean(isAuthenticated && fetchProtected);
    if (!hasGlobalFetch && !useProtected) {
      return;
    }
    const fetcher = useProtected ? fetchProtected! : globalThis.fetch;
    if (typeof fetcher !== 'function') {
      return;
    }

    const trimmedBase = apiBaseUrl?.trim().replace(/\/+$/, '') ?? '';
    const url = trimmedBase ? `${trimmedBase}/api/status` : '/api/status';
    if (url.startsWith('/') && !useProtected && typeof window === 'undefined') {
      return;
    }

    const controller = new AbortController();
    let active = true;

    (async () => {
      try {
        const res = await fetcher(url, {
          credentials: 'include',
          signal: controller.signal,
        });
        if (!res || !res.ok) return;
        const payload = (await res.json()) as Partial<PlatformStatusResponse> | null;
        if (active && !controller.signal.aborted && payload?.ok === true && payload.batchHealth) {
          setFetchedBatchHealth(payload.batchHealth);
        }
      } catch {}
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [batchHealth, apiBaseUrl, isAuthenticated, fetchProtected, meta.dataVersion, asOfDate]);

  const effectiveNow = now ?? tickNow;
  const reportTime = meta.cadence?.reportTime;

  const info = useMemo(
    () =>
      computeDataFreshness({
        asOfDate,
        reportTime,
        now: effectiveNow,
        timeZone: activeTimeZone,
      }),
    [asOfDate, reportTime, effectiveNow, activeTimeZone],
  );

  const effectiveBatchHealth = batchHealth !== undefined ? batchHealth : fetchedBatchHealth;
  const batchFailure = useMemo(
    () => evaluateBatchFailure(effectiveBatchHealth),
    [effectiveBatchHealth],
  );

  const pillStatus = batchFailure.isFailed ? 'failed' : info.status;
  const pillLabel = batchFailure.isFailed
    ? txt('今日数据更新失败', 'Data update failed')
    : isZh
      ? info.pillZh
      : info.pillEn;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={[styles.trigger, className].filter(Boolean).join(' ')}
          data-testid={testId}
          data-freshness-status={pillStatus}
          data-batch-failed={batchFailure.isFailed ? 'true' : undefined}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <span className={styles.statusDot} data-status={pillStatus} aria-hidden="true" />
          <StatusIcon status={info.status} failed={batchFailure.isFailed} />
          <span>{pillLabel}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        role="dialog"
        aria-label={txt('数据同步详情', 'Data freshness details')}
        data-testid={`${testId}-popover`}
        className={styles.popover}
      >
        <div className={styles.card}>
          <div className={styles.cardHeader}>
            <div className={styles.statusBadge}>
              <span className={styles.statusDot} data-status={pillStatus} aria-hidden="true" />
              <span className={styles.statusBadgeText}>{pillLabel}</span>
            </div>
          </div>

          {batchFailure.isFailed && (
            <div
              className={styles.failureAlert}
              data-testid={`${testId}-failure-alert`}
              role="alert"
            >
              <AlertTriangle
                size={14}
                strokeWidth={1.75}
                aria-hidden="true"
                className={styles.failureAlertIcon}
              />
              <div className={styles.failureAlertBody}>
                <p className={styles.failureAlertText}>
                  {batchFailure.retainedFallbackActive
                    ? txt(
                        '最新数据批次更新失败，当前已自动保留上一可用版本数据。',
                        'The latest data batch failed to update. The previous verified dataset is retained.',
                      )
                    : txt(
                        '最新数据批次更新失败，部分数据可能未及时同步，请联系管理员或查看系统状态。',
                        'The latest data batch failed to update. Some data may be delayed.',
                      )}
                </p>
                {batchFailure.failedAt && (
                  <p className={styles.failureAlertTime}>
                    {txt('失败时间：', 'Failed at: ')}
                    <LocalizedTimestamp
                      value={batchFailure.failedAt}
                      locale={locale}
                      timeZone={activeTimeZone}
                      variant="datetime"
                      includeOffset
                    />
                  </p>
                )}
              </div>
            </div>
          )}

          <dl className={styles.rows}>
            <div className={styles.row}>
              <dt className={styles.rowLabel}>{txt('当前数据日期', 'Data date')}</dt>
              <dd className={styles.rowValue}>{info.asOfDate || '—'}</dd>
            </div>
            <div className={styles.row}>
              <dt className={styles.rowLabel}>{txt('下次更新时间', 'Next update')}</dt>
              <dd className={styles.rowValue}>
                <LocalizedTimestamp
                  value={info.nextUpdateAtIso}
                  locale={locale}
                  timeZone={activeTimeZone}
                  variant="datetime"
                  includeOffset
                />
                {!batchFailure.isFailed && info.status === 'awaiting_sync'
                  ? txt(' · 等待同步', ' · Awaiting sync')
                  : null}
              </dd>
            </div>
          </dl>
        </div>
      </PopoverContent>
    </Popover>
  );
}
