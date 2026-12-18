"use client";

import { useLayoutEffect, useRef, useState, type HTMLAttributes } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArcImage } from "../lib/arc-provider";
import { motionTokens } from "../lib/motion-tokens";
import styles from "./avatar.module.css";
export interface AvatarProps extends HTMLAttributes<HTMLSpanElement> { name: string; src?: string; size?: "sm" | "md" | "lg" | "xl"; status?: "online" | "offline"; masked?: boolean }
function deriveMonogramInitials(cleanName: string): string {
  if (!cleanName) return '?';
  const parts = cleanName.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return parts.slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('');
  }
  // For single-token CJK names (e.g. "林致远"), show the last 2 characters as a clean monogram;
  // for single-token Latin names, show the first 2 uppercase letters.
  if (/[\u4e00-\u9fff]/.test(cleanName)) {
    return cleanName.length >= 2 ? cleanName.slice(-2) : cleanName;
  }
  return cleanName.slice(0, 2).toUpperCase();
}
export function Avatar({ name, src, size = "md", status, masked = false, className, ...props }: AvatarProps) {
  const hasSentinel = /[\u2060\u2061]/.test(name);
  const isMasked = masked || hasSentinel;
  const cleanName = name.replace(/[\u2060\u2061]/g, "").trim();
  const initials = isMasked ? "•" : deriveMonogramInitials(cleanName);
  const reduceMotion = !!useReducedMotion();
  const image = useRef<HTMLImageElement>(null);
  const [failedSrc, setFailedSrc] = useState<string>();
  // A photo that is already decoded shows at once. One that is still loading waits, then fades in from a soft blur.
  useLayoutEffect(() => { const node = image.current; if (node && !node.complete) node.dataset.loading = ""; }, [src]);
  const showImage = !isMasked && src && failedSrc !== src;
  const ariaLabel = isMasked ? `•${status ? `, ${status}` : ""}` : `${cleanName}${status ? `, ${status}` : ""}`;
  return <span {...props} className={[styles.avatar, styles[size], className].filter(Boolean).join(" ")} role="img" aria-label={ariaLabel}>
    {showImage ? <ArcImage key={src} ref={image} src={src} alt="" fill sizes={size === "xl" ? "88px" : size === "lg" ? "48px" : size === "md" ? "36px" : "28px"} referrerPolicy="no-referrer" onLoad={event => { delete event.currentTarget.dataset.loading; }} onError={() => setFailedSrc(src)} /> : <span className={src ? styles.fallback : undefined} aria-hidden="true">{initials}</span>}
    <AnimatePresence initial={false}>{status && <motion.i key={status} className={[styles.status, styles[status]].join(" ")} aria-hidden="true" initial={{ opacity: 0, scale: .6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: .6, transition: { duration: reduceMotion ? 0 : motionTokens.duration.fast } }} transition={reduceMotion ? { duration: 0 } : motionTokens.spring.snappy} />}</AnimatePresence>
  </span>;
}
