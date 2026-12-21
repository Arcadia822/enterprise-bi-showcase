import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useReducedMotion } from 'motion/react';
import { ArrowUpRight, Sparkles, Square, X } from 'lucide-react';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { Dialog, DialogClose, DialogContent } from '@local-bi/ui-kit/arc/dialog/dialog.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import { TextShimmer } from '@local-bi/ui-kit/arc/text-shimmer/text-shimmer.tsx';
import { Tooltip } from '@local-bi/ui-kit/arc/tooltip/tooltip.tsx';
import { AI_FEATURES_ENABLED } from '../../config/feature-flags.ts';
import { useWorkbench, type AiChartChatMessage } from '../../context/workbench-context.tsx';
import { useI18n } from '../../i18n/context.tsx';
import styles from './ChartAiInsight.module.css';

export interface ChartAiDriver {
  id: string;
  label: string;
  value: number;
  formatted: string;
  tone?: 'good' | 'bad' | 'neutral';
}

export interface ChartAiSegment {
  text: string;
  driver?: string;
}

export interface ChartAiAnswer {
  segments: ChartAiSegment[];
  drivers: ChartAiDriver[];
}

export interface ChartAiFollowUp {
  id: string;
  label: string;
  answer: ChartAiAnswer;
}

export interface ChartAiConfig {
  chartTitle: string;
  thinkingLabel?: string;
  answer: ChartAiAnswer;
  followUps?: ChartAiFollowUp[];
  askAiPrompt?: string;
}

export type ChartAiStatus = 'idle' | 'thinking' | 'streaming' | 'done' | 'stopped';

const CHUNK_SIZES = [4, 6, 3, 5, 7, 4, 5];
const THINKING_MS = 480;
const TICK_MS = 34;

export interface ChartAiTriggerProps {
  open: boolean;
  status: ChartAiStatus;
  onClick: () => void;
  ariaExpanded: boolean;
  ariaControls: string;
  className?: string;
}

export interface ChartAiDrawerProps {
  id: string;
  open: boolean;
  status: ChartAiStatus;
  chartTitle: string;
  thinkingLabel: string;
  answer: ChartAiAnswer;
  visibleChars: number;
  activeDriverId: string | null;
  onHoverDriver: (id: string | null) => void;
  followUps: ChartAiFollowUp[];
  activeFollowUpId: string | null;
  onSelectFollowUp: (followUp: ChartAiFollowUp) => void;
  askAiPrompt?: string;
  onAskAi?: () => void;
  onStop?: () => void;
  onContinueInPanel?: () => void;
  onClose: () => void;
  renderChart?: () => ReactNode;
}

function answerCharLength(answer: ChartAiAnswer): number {
  return answer.segments.reduce((sum, seg) => sum + seg.text.length, 0);
}

function formatChartAiTurn(answer: ChartAiAnswer): string {
  const prose = answer.segments.map((seg) => seg.text).join('').trim();
  const topDrivers = answer.drivers.slice(0, 3);
  if (topDrivers.length === 0) return prose;
  const bullets = topDrivers
    .map((driver, idx) => `- **#${idx + 1} ${driver.label}**: ${driver.formatted}`)
    .join('\n');
  return `${prose}\n\n${bullets}`;
}

export function useChartAiInsight(config: ChartAiConfig) {
  const { locale } = useI18n();
  const { upsertChartAiChat, setAiOpen, effectivePermissions } = useWorkbench();
  const reduced = Boolean(useReducedMotion());
  const drawerId = useId();

  const [openState, setOpenState] = useState(false);
  const [statusState, setStatusState] = useState<ChartAiStatus>('idle');
  const open = AI_FEATURES_ENABLED ? openState : false;
  const status: ChartAiStatus = AI_FEATURES_ENABLED ? statusState : 'idle';
  const [visibleChars, setVisibleChars] = useState(0);
  const [activeDriverId, setActiveDriverId] = useState<string | null>(null);
  const [activeFollowUpId, setActiveFollowUpId] = useState<string | null>(null);

  const thinkingTimerRef = useRef<number | null>(null);
  const streamTimerRef = useRef<number | null>(null);
  const chatIdRef = useRef<string | null>(null);
  const chatHistoryRef = useRef<AiChartChatMessage[]>([]);
  const scopeSig = `${effectivePermissions.userId || ''}:${effectivePermissions.permHash || ''}`;
  const prevScopeSigRef = useRef<string>(scopeSig);

  const clearTimers = useCallback(() => {
    if (thinkingTimerRef.current !== null) {
      window.clearTimeout(thinkingTimerRef.current);
      thinkingTimerRef.current = null;
    }
    if (streamTimerRef.current !== null) {
      window.clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  // Reset chart AI session refs & close drawer whenever persona or V3 permHash changes.
  useEffect(() => {
    if (prevScopeSigRef.current === scopeSig) return;
    prevScopeSigRef.current = scopeSig;
    clearTimers();
    chatIdRef.current = null;
    chatHistoryRef.current = [];
    setOpenState(false);
    setStatusState('idle');
    setActiveDriverId(null);
    setActiveFollowUpId(null);
    setVisibleChars(0);
  }, [scopeSig, clearTimers]);

  const currentAnswer = useMemo<ChartAiAnswer>(() => {
    if (activeFollowUpId && config.followUps?.length) {
      const found = config.followUps.find((item) => item.id === activeFollowUpId);
      if (found) return found.answer;
    }
    return config.answer;
  }, [activeFollowUpId, config.answer, config.followUps]);

  const startStreaming = useCallback(
    (targetAnswer: ChartAiAnswer) => {
      if (!AI_FEATURES_ENABLED) return;
      clearTimers();
      const total = answerCharLength(targetAnswer);
      setOpenState(true);
      setActiveDriverId(null);

      if (reduced || total === 0) {
        setVisibleChars(total);
        setStatusState('done');
        return;
      }

      setVisibleChars(0);
      setStatusState('thinking');

      thinkingTimerRef.current = window.setTimeout(() => {
        thinkingTimerRef.current = null;
        setStatusState('streaming');
        let step = 0;
        let current = 0;
        streamTimerRef.current = window.setInterval(() => {
          const chunk = CHUNK_SIZES[step % CHUNK_SIZES.length] ?? 4;
          step += 1;
          current = Math.min(total, current + chunk);
          setVisibleChars(current);
          if (current >= total) {
            if (streamTimerRef.current !== null) {
              window.clearInterval(streamTimerRef.current);
              streamTimerRef.current = null;
            }
            setStatusState('done');
          }
        }, TICK_MS);
      }, THINKING_MS);
    },
    [clearTimers, reduced],
  );

  useEffect(() => {
    if (open && status === 'done') {
      setVisibleChars(answerCharLength(currentAnswer));
    }
  }, [currentAnswer, open, status]);

  const handleClose = useCallback(() => {
    clearTimers();
    setOpenState(false);
    setStatusState('idle');
    setActiveDriverId(null);
    setActiveFollowUpId(null);
    setVisibleChars(0);
  }, [clearTimers]);

  const handleStop = useCallback(() => {
    if (!AI_FEATURES_ENABLED) return;
    if (status === 'thinking' || status === 'streaming') {
      clearTimers();
      setStatusState('stopped');
    }
  }, [clearTimers, status]);

  const handleTriggerClick = useCallback(() => {
    if (!AI_FEATURES_ENABLED) return;
    setActiveFollowUpId(null);
    const freshId = `chart-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    chatIdRef.current = freshId;
    const initialPrompt =
      config.askAiPrompt ||
      (locale === 'zh'
        ? `分析「${config.chartTitle}」的驱动因子与结构变化`
        : `Analyze key drivers for ${config.chartTitle}`);
    const initialMessages: AiChartChatMessage[] = [
      { role: 'user', content: initialPrompt },
      { role: 'assistant', content: formatChartAiTurn(config.answer) },
    ];
    chatHistoryRef.current = initialMessages;
    upsertChartAiChat({
      id: freshId,
      title: config.chartTitle,
      messages: initialMessages,
    });
    startStreaming(config.answer);
  }, [
    config.answer,
    config.askAiPrompt,
    config.chartTitle,
    locale,
    startStreaming,
    upsertChartAiChat,
  ]);

  const handleSelectFollowUp = useCallback(
    (followUp: ChartAiFollowUp) => {
      if (!AI_FEATURES_ENABLED) return;
      setActiveFollowUpId(followUp.id);
      const chatId =
        chatIdRef.current ??
        `chart-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      chatIdRef.current = chatId;
      const nextMessages: AiChartChatMessage[] = [
        ...chatHistoryRef.current,
        { role: 'user', content: followUp.label },
        { role: 'assistant', content: formatChartAiTurn(followUp.answer) },
      ];
      chatHistoryRef.current = nextMessages;
      upsertChartAiChat({
        id: chatId,
        title: config.chartTitle,
        messages: nextMessages,
      });
      startStreaming(followUp.answer);
    },
    [config.chartTitle, startStreaming, upsertChartAiChat],
  );

  const handleContinueInPanel = useCallback(() => {
    if (!AI_FEATURES_ENABLED) return;
    if (!chatIdRef.current) {
      const freshId = `chart-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      chatIdRef.current = freshId;
      const initialPrompt =
        config.askAiPrompt ||
        (locale === 'zh'
          ? `分析「${config.chartTitle}」的驱动因子与结构变化`
          : `Analyze key drivers for ${config.chartTitle}`);
      const msgs: AiChartChatMessage[] = [
        { role: 'user', content: initialPrompt },
        { role: 'assistant', content: formatChartAiTurn(currentAnswer) },
      ];
      chatHistoryRef.current = msgs;
      upsertChartAiChat({
        id: freshId,
        title: config.chartTitle,
        messages: msgs,
      });
    }
    handleClose();
    setAiOpen(true);
  }, [
    config.askAiPrompt,
    config.chartTitle,
    currentAnswer,
    handleClose,
    locale,
    setAiOpen,
    upsertChartAiChat,
  ]);

  const defaultThinking =
    locale === 'zh'
      ? `正在分析「${config.chartTitle}」驱动因子…`
      : `Analyzing drivers for ${config.chartTitle}…`;

  const triggerProps: ChartAiTriggerProps = {
    open,
    status,
    onClick: handleTriggerClick,
    ariaExpanded: open,
    ariaControls: drawerId,
  };

  const drawerProps: ChartAiDrawerProps = {
    id: drawerId,
    open,
    status,
    chartTitle: config.chartTitle,
    thinkingLabel: config.thinkingLabel ?? defaultThinking,
    answer: currentAnswer,
    visibleChars,
    activeDriverId,
    onHoverDriver: setActiveDriverId,
    followUps: config.followUps ?? [],
    activeFollowUpId,
    onSelectFollowUp: handleSelectFollowUp,
    askAiPrompt: config.askAiPrompt,
    onAskAi: handleContinueInPanel,
    onStop: handleStop,
    onContinueInPanel: handleContinueInPanel,
    onClose: handleClose,
  };

  return { open, status, triggerProps, drawerProps };
}

export function ChartAiTrigger({
  open,
  onClick,
  ariaExpanded,
  ariaControls,
  className,
}: ChartAiTriggerProps) {
  const { locale } = useI18n();
  const label = locale === 'zh' ? 'AI 分析' : 'Explain';

  if (!AI_FEATURES_ENABLED) {
    const disabledLabel =
      locale === 'zh' ? 'AI 图表分析（暂未启用）' : 'AI Chart Analysis (Disabled)';
    return (
      <Tooltip content={disabledLabel} side="top">
        <span className={styles.disabledTooltipWrap} tabIndex={0}>
          <button
            type="button"
            disabled
            aria-disabled="true"
            data-ai-disabled="true"
            className={className ? `${styles.triggerBtn} ${className}` : styles.triggerBtn}
            aria-label={disabledLabel}
            onClick={undefined}
          >
            <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </span>
      </Tooltip>
    );
  }

  return (
    <Tooltip content={label} side="top">
      <button
        type="button"
        className={className ? `${styles.triggerBtn} ${className}` : styles.triggerBtn}
        data-open={open ? 'true' : undefined}
        aria-label={label}
        aria-expanded={ariaExpanded}
        aria-controls={ariaControls}
        onClick={onClick}
      >
        <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

export const ChartAiTriggerButton = ChartAiTrigger;

export function ChartAiDrawer(props: ChartAiDrawerProps) {
  if (!AI_FEATURES_ENABLED) {
    return null;
  }
  return <ChartAiDrawerInner {...props} />;
}

function ChartAiDrawerInner({
  id,
  open,
  status,
  chartTitle,
  thinkingLabel,
  answer,
  visibleChars,
  activeDriverId,
  onHoverDriver,
  followUps,
  activeFollowUpId,
  onSelectFollowUp,
  onStop,
  onContinueInPanel,
  onAskAi,
  onClose,
  renderChart,
}: ChartAiDrawerProps) {
  const { locale, maskText, maskTooltip } = useI18n();
  const isZh = locale === 'zh';

  const renderedSegments = useMemo(() => {
    let remaining = visibleChars;
    const out: Array<{ key: number; text: string; driver?: string }> = [];
    answer.segments.forEach((seg, idx) => {
      if (remaining <= 0) return;
      const masked = maskText(seg.text);
      const slice = masked.slice(0, remaining);
      remaining -= slice.length;
      if (slice) {
        out.push({ key: idx, text: slice, driver: seg.driver });
      }
    });
    return out;
  }, [answer.segments, maskText, visibleChars]);

  const topDrivers = useMemo(() => answer.drivers.slice(0, 3), [answer.drivers]);
  const maxMag = useMemo(
    () => Math.max(1, ...topDrivers.map((d) => Math.abs(d.value))),
    [topDrivers],
  );

  const isBusy = status === 'thinking' || status === 'streaming';
  const showBody = status === 'streaming' || status === 'done' || status === 'stopped';
  const showFollowUps = (status === 'done' || status === 'stopped') && followUps.length > 0;
  const continueHandler = onContinueInPanel ?? onAskAi;

  const modalTitle = `${maskText(chartTitle)} · ${isZh ? 'AI 图表分析' : 'Chart AI Analysis'}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        id={id}
        title={modalTitle}
        size={renderChart ? 'lg' : 'md'}
        flush
        hideHeader
        closeLabel={isZh ? '关闭' : 'Close'}
        contentClassName={styles.modal}
        bodyClassName={styles.dialogBody}
        data-has-chart={renderChart ? 'true' : undefined}
      >
        <header className={styles.modalHeader}>
          <div className={styles.modalTitleWrap}>
            <Sparkles
              size={15}
              strokeWidth={1.75}
              className={styles.headerIcon}
              aria-hidden="true"
            />
            <h2 className={styles.modalTitle}>{modalTitle}</h2>
          </div>
          <div className={styles.headerControls}>
            {isBusy && onStop ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className={styles.stopBtn}
                onClick={onStop}
              >
                <Square size={11} strokeWidth={2} aria-hidden="true" />
                <span>{isZh ? '停止' : 'Stop'}</span>
              </Button>
            ) : null}
            <DialogClose asChild>
              <button
                type="button"
                className={styles.closeBtn}
                aria-label={isZh ? '关闭' : 'Close'}
              >
                <X size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </DialogClose>
          </div>
        </header>

        <ScrollArea axis="vertical" overscroll="contain" className={styles.modalScroll}>
          {open && renderChart ? (
            <div className={styles.chartPreview}>{renderChart()}</div>
          ) : null}
          <div className={styles.modalBody}>
            {status === 'thinking' ? (
              <div className={styles.thinkingRow}>
                <TextShimmer active duration={1.6} className={styles.statusLabel}>
                  {thinkingLabel}
                </TextShimmer>
              </div>
            ) : null}

            {showBody ? (
              <>
                <p className={styles.answerText}>
                  {renderedSegments.map((seg) =>
                    seg.driver ? (
                      <button
                        key={seg.key}
                        type="button"
                        className={styles.mention}
                        data-active={activeDriverId === seg.driver ? 'true' : undefined}
                        onMouseEnter={() => onHoverDriver(seg.driver!)}
                        onMouseLeave={() => onHoverDriver(null)}
                        onFocus={() => onHoverDriver(seg.driver!)}
                        onBlur={() => onHoverDriver(null)}
                      >
                        {seg.text}
                      </button>
                    ) : (
                      <span key={seg.key}>{seg.text}</span>
                    ),
                  )}
                  {status === 'streaming' ? (
                    <span className={styles.caret} aria-hidden="true" />
                  ) : null}
                </p>

                {topDrivers.length > 0 ? (
                  <ol className={styles.driverList}>
                    {topDrivers.map((driver, idx) => {
                      const pct = Math.min(
                        100,
                        Math.max(4, (Math.abs(driver.value) / maxMag) * 100),
                      );
                      const driverLabel = maskText(driver.label);
                      const driverFormatted = maskText(driver.formatted);
                      return (
                        <li
                          key={driver.id}
                          className={styles.driverRow}
                          data-tone={driver.tone ?? 'neutral'}
                          data-highlighted={activeDriverId === driver.id ? 'true' : undefined}
                          onMouseEnter={() => onHoverDriver(driver.id)}
                          onMouseLeave={() => onHoverDriver(null)}
                        >
                          <span className={styles.driverRank}>{`#${idx + 1}`}</span>
                          <span className={styles.driverLabel} title={maskTooltip(driver.label)}>
                            {driverLabel}
                          </span>
                          <span className={styles.driverBarTrack} aria-hidden="true">
                            <span
                              className={styles.driverBarFill}
                              style={{ width: `${pct.toFixed(1)}%` }}
                            />
                          </span>
                          <span className={styles.driverValue}>{driverFormatted}</span>
                        </li>
                      );
                    })}
                  </ol>
                ) : null}

                {showFollowUps ? (
                  <div className={styles.followUpRow}>
                    {followUps.map((fu) => (
                      <button
                        key={fu.id}
                        type="button"
                        className={styles.chipBtn}
                        data-active={activeFollowUpId === fu.id ? 'true' : undefined}
                        onClick={() => onSelectFollowUp(fu)}
                      >
                        {fu.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </ScrollArea>

        <footer className={styles.modalFooter}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
          >
            {isZh ? '关闭' : 'Close'}
          </Button>
          {continueHandler ? (
            <button
              type="button"
              className={styles.continueBtn}
              onClick={continueHandler}
            >
              <span>{isZh ? '在右侧继续对话' : 'Continue in Right Panel'}</span>
              <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
