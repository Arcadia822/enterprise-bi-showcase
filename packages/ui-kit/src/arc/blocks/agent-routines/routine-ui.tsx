"use client";

import { useEffect, useRef, useState, type ReactNode, type SVGProps } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CircleCheck, CircleMinus, CircleX, Database, Send, Sparkles } from "lucide-react";
import {
  ClaudeMark,
  GeminiColorMark,
  GithubMark,
  GoogleCalendarMark,
  LinearMark,
  NotionMark,
  OpenaiMark,
  SentryMark,
  SlackColorMark,
} from "./agent-routines-marks.tsx";
import {
  resolveModelMeta,
  resolveSourceLabel,
  type BuiltinConnectorId,
  type ConnectorId,
  type RoutineModelId,
  type RoutineModelOption,
  type RoutineSourceOption,
  type RunStatus,
} from "./agent-routines-data.ts";
import styles from "./agent-routines.module.css";

export const ease = [0.22, 1, 0.36, 1] as const;
export const smooth = { type: "spring", visualDuration: 0.32, bounce: 0 } as const;
export const slide = { duration: 0.24, ease } as const;

export const statusIcon: Record<RunStatus, typeof CircleCheck> = {
  success: CircleCheck,
  failed: CircleX,
  skipped: CircleMinus,
};

export interface LiveState {
  status: "idle" | "running" | "failed";
  step: number;
  steps: string[];
  error?: string;
  attempts: number;
  streamKey: number;
}
export const idleState: LiveState = {
  status: "idle",
  step: 0,
  steps: [],
  attempts: 0,
  streamKey: 0,
};

export function Fade({
  swapKey,
  reduced,
  className,
  children,
}: {
  swapKey: string;
  reduced: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={swapKey}
        className={className}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.1, ease } }}
        transition={{ duration: reduced ? 0.12 : 0.16, ease }}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

export function AutoWidth({
  reduced,
  className,
  children,
}: {
  reduced: boolean;
  className?: string;
  children: ReactNode;
}) {
  const inner = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const node = inner.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(node.offsetWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <motion.span
      className={[styles.autoWidth, className].filter(Boolean).join(" ")}
      initial={false}
      animate={width === null ? undefined : { width }}
      transition={reduced ? { duration: 0 } : smooth}
    >
      <span ref={inner} className={styles.autoWidthInner}>
        {children}
      </span>
    </motion.span>
  );
}

export const openSpring = { type: "spring", visualDuration: 0.34, bounce: 0 } as const;

function AutoHeight({ reduced, children }: { reduced: boolean; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");
  useEffect(() => {
    const node = inner.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setHeight(node.offsetHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <motion.div
      className={styles.autoHeight}
      initial={false}
      animate={{ height }}
      transition={reduced ? { duration: 0 } : smooth}
    >
      <div ref={inner}>{children}</div>
    </motion.div>
  );
}

export function Collapse({
  open,
  reduced,
  id,
  className,
  children,
}: {
  open: boolean;
  reduced: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const instant = { duration: 0 };
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="collapse"
          id={id}
          className={[styles.collapse, className].filter(Boolean).join(" ")}
          initial={{ height: 0, opacity: 0 }}
          animate={{
            height: "auto",
            opacity: 1,
            transition: reduced
              ? instant
              : { height: openSpring, opacity: { duration: 0.24, delay: 0.06, ease } },
          }}
          exit={{
            height: 0,
            opacity: 0,
            transition: reduced
              ? instant
              : { height: openSpring, opacity: { duration: 0.18, ease } },
          }}
        >
          <motion.div
            initial={reduced ? false : { y: 6 }}
            animate={{ y: 0, transition: reduced ? instant : openSpring }}
            exit={reduced ? undefined : { y: 6, transition: openSpring }}
          >
            <AutoHeight reduced={reduced}>{children}</AutoHeight>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

type Mark = (props: SVGProps<SVGSVGElement> & { title?: string }) => React.JSX.Element;
const connectorMarks: Record<BuiltinConnectorId, Mark> = {
  linear: LinearMark,
  slack: SlackColorMark,
  github: GithubMark,
  sentry: SentryMark,
  "google-calendar": GoogleCalendarMark,
  notion: NotionMark,
};

export function ConnectorMark({
  id,
  size = 14,
  sourceCatalog,
}: {
  id: ConnectorId;
  size?: number;
  sourceCatalog?: readonly RoutineSourceOption[];
}) {
  if (Object.hasOwn(connectorMarks, id)) {
    const Mark = connectorMarks[id as BuiltinConnectorId];
    return (
      <Mark
        width={size}
        height={size}
        title={resolveSourceLabel(id, sourceCatalog)}
        aria-hidden="true"
        className={styles.mark}
        data-brand={id}
      />
    );
  }
  return (
    <Database
      size={size}
      strokeWidth={1.75}
      aria-hidden="true"
      className={styles.mark}
    />
  );
}

export function DestinationMark({
  destination,
  size = 12,
}: {
  destination: string;
  size?: number;
}) {
  if (destination.startsWith("#") || destination === "Direct message") {
    return <ConnectorMark id="slack" size={size} />;
  }
  return <Send size={size} strokeWidth={1.75} aria-hidden="true" className={styles.mark} />;
}

export function ModelMark({
  id,
  size = 14,
  modelOptions,
}: {
  id: RoutineModelId;
  size?: number;
  modelOptions?: readonly RoutineModelOption[];
}) {
  const provider = resolveModelMeta(id, modelOptions).provider ?? "generic";
  const props = {
    width: size,
    height: size,
    "aria-hidden": true as const,
    className: styles.mark,
    "data-brand": provider,
  };
  if (provider === "anthropic") return <ClaudeMark {...props} />;
  if (provider === "google") return <GeminiColorMark {...props} />;
  if (provider === "openai") return <OpenaiMark {...props} />;
  return <Sparkles size={size} strokeWidth={1.75} aria-hidden="true" className={styles.mark} />;
}
