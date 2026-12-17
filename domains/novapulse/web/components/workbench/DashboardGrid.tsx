import type { CSSProperties, ReactNode } from 'react';
import styles from './DashboardGrid.module.css';

export type GridSpan = 12 | 9 | 8 | 7 | 6 | 5 | 4 | 3;

export interface DashboardGridProps {
  children: ReactNode;
  className?: string;
}

export interface GridPanelProps {
  span?: GridSpan;
  as?: 'section' | 'article' | 'div';
  surface?: 'card' | 'plain';
  className?: string;
  children: ReactNode;
}

export function DashboardGrid({ children, className }: DashboardGridProps) {
  return (
    <div className={className ? `${styles.grid} ${className}` : styles.grid}>
      {children}
    </div>
  );
}

export function GridPanel({
  span = 12,
  as: Tag = 'section',
  surface = 'card',
  className,
  children,
}: GridPanelProps) {
  const inlineStyle = { '--grid-span': String(span) } as CSSProperties;
  return (
    <Tag
      className={className ? `${styles.panel} ${className}` : styles.panel}
      data-span={span}
      data-surface={surface}
      style={inlineStyle}
    >
      {children}
    </Tag>
  );
}
