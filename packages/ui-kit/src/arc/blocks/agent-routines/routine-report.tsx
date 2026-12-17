"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import styles from "./agent-routines.module.css";

type Line = { kind: "title" | "item" | "text"; chunks: string[] };

function chunkReport(report: string): Line[] {
  let seed = 7;
  const random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  return report
    .split("\n")
    .filter((line) => line.trim())
    .map((raw, index) => {
      const kind: Line["kind"] =
        index === 0 ? "title" : raw.startsWith("- ") || raw.startsWith("• ") ? "item" : "text";
      const text = kind === "item" ? raw.slice(2) : raw;
      const chunks: string[] = [];
      let start = 0;
      while (start < text.length) {
        const target = start + 15 + Math.floor(random() * 26);
        if (target >= text.length) {
          chunks.push(text.slice(start));
          break;
        }
        const space = text.indexOf(" ", target);
        const end = space === -1 || space - target > 24 ? target : space + 1;
        chunks.push(text.slice(start, end));
        start = end;
      }
      return { kind, chunks };
    });
}

const tokenPattern = /(\b[A-Z]{2,5}-\d{2,5}\b|#\d{3,5}\b|#[a-z][\w-]*)/g;
function decorate(text: string): ReactNode {
  const parts = text.split(tokenPattern);
  if (parts.length === 1) return text;
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className={styles.reportToken}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function useChunkClock(total: number, streaming: boolean, streamKey: number) {
  const [shown, setShown] = useState(streaming ? 0 : total);
  const [lastKey, setLastKey] = useState(streamKey);
  if (lastKey !== streamKey) {
    setLastKey(streamKey);
    setShown(streaming ? 0 : total);
  }
  useEffect(() => {
    if (!streaming) return;
    let frame = 0;
    let started = 0;
    let count = 0;
    const tick = (time: number) => {
      if (!started) started = time;
      const due = Math.min(total, Math.floor((time - started) / 32) + 1);
      if (due !== count) {
        count = due;
        setShown(due);
      }
      if (count < total) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [streaming, streamKey, total]);
  return streaming ? shown : total;
}

export interface RoutineReportProps {
  report: string;
  streaming?: boolean;
  streamKey?: number;
  onDone?: () => void;
}

export function RoutineReport({
  report,
  streaming = false,
  streamKey = 0,
  onDone,
}: RoutineReportProps) {
  const lines = useMemo(() => chunkReport(report), [report]);
  const total = useMemo(() => lines.reduce((sum, line) => sum + line.chunks.length, 0), [lines]);
  const shown = useChunkClock(total, streaming, streamKey);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (streaming && shown >= total) done.current?.();
  }, [streaming, shown, total]);

  let offset = 0;
  const blocks: ReactNode[] = [];
  let items: ReactNode[] = [];
  let listStart = -1;
  const flush = () => {
    if (items.length) {
      blocks.push(
        <ul key={`list-${listStart}`} className={styles.reportList}>
          {items}
        </ul>,
      );
      items = [];
    }
  };
  lines.forEach((line, index) => {
    const first = offset;
    offset += line.chunks.length;
    if (first >= shown) return;
    const visible = line.chunks.slice(0, shown - first);
    const content = streaming
      ? visible.map((chunk, chunkIndex) => (
          <span key={first + chunkIndex} className={styles.chunk}>
            {decorate(chunk)}
          </span>
        ))
      : decorate(line.chunks.join(""));
    if (line.kind === "item") {
      if (!items.length) listStart = index;
      items.push(<li key={index}>{content}</li>);
      return;
    }
    flush();
    blocks.push(
      line.kind === "title" ? (
        <p key={index} className={styles.reportTitle}>
          {content}
        </p>
      ) : (
        <p key={index} className={styles.reportText}>
          {content}
        </p>
      ),
    );
  });
  flush();

  return (
    <div
      className={styles.report}
      data-testid="routine-report"
      aria-busy={streaming && shown < total ? true : undefined}
    >
      {blocks}
    </div>
  );
}
