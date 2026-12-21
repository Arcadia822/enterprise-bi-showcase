import type { Locale, ReportRoutineRecord, ReportRunRecord } from '@local-bi/contracts';

function escapeHtmlAttr(raw: string | number | null | undefined): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeHtml(raw: string | number | null | undefined): string {
  return escapeHtmlAttr(raw);
}

export function getReportRunPdfTitle(
  routine: Pick<ReportRoutineRecord, 'name'>,
  run: Pick<ReportRunRecord, 'startedAt'>,
  locale: Locale,
): string {
  const datePart = run.startedAt.slice(0, 10) || 'report';
  return locale === 'zh'
    ? `${routine.name}-${datePart}`
    : `${routine.name.replace(/\s+/g, '-')}-${datePart}`;
}

function toneClass(tone?: 'positive' | 'danger' | 'warning' | 'neutral'): string {
  if (tone === 'positive') return 'pdf-pos';
  if (tone === 'danger') return 'pdf-neg';
  if (tone === 'warning') return 'pdf-warn';
  return '';
}

function renderMarkdownBlocksHtml(markdown: string): string {
  const lines = markdown
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';

  const out: string[] = [];
  let listItems: string[] = [];
  const flushList = () => {
    if (listItems.length > 0) {
      out.push(`<ul class="pdf-narrative">${listItems.join('')}</ul>`);
      listItems = [];
    }
  };

  lines.forEach((raw, idx) => {
    if (raw.startsWith('- ') || raw.startsWith('• ') || raw.startsWith('* ')) {
      listItems.push(`<li>${escapeHtml(raw.slice(2).trim())}</li>`);
      return;
    }
    flushList();
    if (idx === 0) {
      out.push(`<p class="pdf-analysis-lead">${escapeHtml(raw.replace(/^#+\s*/, ''))}</p>`);
    } else {
      out.push(`<p class="pdf-analysis-p">${escapeHtml(raw)}</p>`);
    }
  });
  flushList();
  return out.join('');
}

export function buildReportRunPdfHtml(
  routine: Pick<ReportRoutineRecord, 'id' | 'name' | 'instruction' | 'sources' | 'destination' | 'model'>,
  run: ReportRunRecord,
  locale: Locale,
  options?: { readonly aiEnabled?: boolean },
): string {
  const aiEnabled = options?.aiEnabled ?? true;
  const isZh = locale === 'zh';
  const txt = (zh: string, en: string) => (isZh ? zh : en);
  const lang = isZh ? 'zh-CN' : 'en-US';
  const docTitle = getReportRunPdfTitle(routine, run, locale);

  const aiBadge =
    aiEnabled && run.aiMode === 'llm'
      ? txt(`AI 合成 (${run.model ?? routine.model})`, `AI Synthesis (${run.model ?? routine.model})`)
      : aiEnabled
        ? txt('结构化快照诊断（未启用 LLM）', 'Structured Snapshot Diagnostic (No LLM)')
        : txt('结构化数据快照', 'Structured Data Snapshot');

  const statusBadge =
    run.status === 'success'
      ? txt('执行成功', 'Succeeded')
      : run.status === 'failed'
        ? txt('执行失败', 'Failed')
        : txt('已跳过', 'Skipped');

  const triggerBadge =
    run.trigger === 'schedule' ? txt('定时触发', 'Scheduled') : txt('手动运行', 'Manual Run');

  const snapshot = run.snapshot;
  const kpiCardsHtml =
    snapshot && snapshot.metrics.length > 0
      ? `<section class="pdf-section">
          <h2>${escapeHtml(txt('固定业务数据快照', 'Fixed Business Data Snapshot'))}</h2>
          <div class="pdf-kpi-grid">
            ${snapshot.metrics
              .map(
                (kpi) => `
              <div class="pdf-kpi-card">
                <div class="pdf-kpi-label">${escapeHtml(isZh ? kpi.label.zh : kpi.label.en)}</div>
                <div class="pdf-kpi-value ${toneClass(kpi.tone)}">${escapeHtml(kpi.formattedValue)}</div>
                ${kpi.detail ? `<div class="pdf-kpi-detail">${escapeHtml(kpi.detail)}</div>` : ''}
              </div>`,
              )
              .join('')}
          </div>
        </section>`
      : '';

  const sectionsHtml =
    snapshot && snapshot.sections.length > 0
      ? snapshot.sections
          .map(
            (section) => `
        <section class="pdf-section">
          <h2>${escapeHtml(isZh ? section.title.zh : section.title.en)}</h2>
          <table class="pdf-table">
            <thead>
              <tr>
                ${section.columns
                  .map(
                    (col) =>
                      `<th class="${col.align === 'right' ? 'num' : ''}">${escapeHtml(
                        isZh ? col.label.zh : col.label.en,
                      )}</th>`,
                  )
                  .join('')}
              </tr>
            </thead>
            <tbody>
              ${section.rows
                .map(
                  (row) => `
                <tr>
                  ${section.columns
                    .map(
                      (col) =>
                        `<td class="${col.align === 'right' ? 'num' : ''}">${escapeHtml(
                          row[col.key] ?? '—',
                        )}</td>`,
                    )
                    .join('')}
                </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </section>`,
          )
          .join('')
      : '';

  const analysisHtml = run.analysis
    ? `<section class="pdf-section">
        <h2>${escapeHtml(
          aiEnabled && run.aiMode === 'llm'
            ? txt('AI 深度分析结论', 'AI Analysis')
            : txt('结构化诊断摘要', 'Structured Diagnostic Summary'),
        )}</h2>
        ${renderMarkdownBlocksHtml(run.analysis.markdown)}
        ${
          aiEnabled && run.analysis.fallbackNotice
            ? `<div class="pdf-notice">${escapeHtml(
                isZh ? run.analysis.fallbackNotice.zh : run.analysis.fallbackNotice.en,
              )}</div>`
            : ''
        }
      </section>`
    : run.error
      ? `<section class="pdf-section">
          <h2>${escapeHtml(txt('执行错误', 'Execution Error'))}</h2>
          <div class="pdf-error">${escapeHtml(run.error)}</div>
        </section>`
      : '';

  const notesHtml =
    snapshot?.notes && snapshot.notes.length > 0
      ? `<footer class="pdf-footer">
          <h2>${escapeHtml(txt('口径与审计说明', 'Basis & Audit Notes'))}</h2>
          <ul>${snapshot.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>
        </footer>`
      : '';

  const metaParts = [
    `${txt('运行时间', 'Executed')} ${run.startedAt.replace('T', ' ').slice(0, 19)} UTC`,
    `${txt('耗时', 'Duration')} ${run.durationMs} ms`,
    snapshot ? `${txt('数据版本', 'Release')} ${snapshot.dataVersion}` : '',
    snapshot ? (isZh ? snapshot.scopeSummary.zh : snapshot.scopeSummary.en) : '',
  ].filter(Boolean);

  return `<!DOCTYPE html>
<html lang="${escapeHtmlAttr(lang)}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtmlAttr(docTitle)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 14mm 14mm 16mm;
    }

    *, *::before, *::after { box-sizing: border-box; }

    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #18181b;
      font-family: "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Source Han Sans SC", "Microsoft YaHei", "Inter", system-ui, -apple-system, sans-serif;
      font-size: 12px;
      line-height: 1.55;
      -webkit-font-smoothing: antialiased;
    }

    .pdf-page {
      max-width: 960px;
      margin: 0 auto;
      padding: 16px 20px;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }

    .pdf-header {
      padding-bottom: 12px;
      border-bottom: 1.5px solid #e4e4e7;
    }

    .pdf-badges {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin-bottom: 8px;
    }

    .pdf-badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 500;
      border: 1px solid #e4e4e7;
      background: #f4f4f5;
      color: #3f3f46;
    }

    .pdf-badge-primary {
      background: #f5f3ff;
      border-color: #ddd6fe;
      color: #6d28d9;
    }

    .pdf-title {
      margin: 0 0 4px;
      font-size: 18px;
      font-weight: 600;
      color: #09090b;
    }

    .pdf-meta {
      margin: 0;
      font-size: 11px;
      color: #71717a;
      font-variant-numeric: tabular-nums;
    }

    .pdf-instruction {
      margin: 8px 0 0;
      padding: 8px 10px;
      border-radius: 6px;
      background: #fafafa;
      border: 1px solid #f4f4f5;
      color: #52525b;
      font-size: 11px;
    }

    .pdf-section {
      display: flex;
      flex-direction: column;
      gap: 8px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .pdf-section h2, .pdf-footer h2 {
      margin: 0;
      font-size: 12px;
      font-weight: 600;
      color: #3f3f46;
    }

    .pdf-kpi-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }

    .pdf-kpi-card {
      padding: 10px;
      border: 1px solid #e4e4e7;
      border-radius: 8px;
      background: #fafafa;
      break-inside: avoid;
    }

    .pdf-kpi-label { font-size: 10.5px; color: #71717a; margin-bottom: 4px; }
    .pdf-kpi-value { font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; color: #09090b; }
    .pdf-kpi-detail { margin-top: 3px; font-size: 10px; color: #52525b; }
    .pdf-pos { color: #15803d; }
    .pdf-neg { color: #b91c1c; }
    .pdf-warn { color: #b45309; }

    .pdf-table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #e4e4e7;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }

    .pdf-table th {
      text-align: left;
      padding: 6px 8px;
      font-weight: 500;
      color: #52525b;
      background: #f4f4f5;
      border-bottom: 1px solid #e4e4e7;
    }

    .pdf-table td {
      padding: 6px 8px;
      border-bottom: 1px solid #f4f4f5;
      color: #18181b;
    }

    .pdf-table tr:last-child td { border-bottom: 0; }
    .pdf-table .num { text-align: right; }

    .pdf-analysis-lead { margin: 0; font-size: 12.5px; font-weight: 600; color: #09090b; }
    .pdf-analysis-p { margin: 0; font-size: 11.5px; color: #27272a; }

    .pdf-narrative {
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .pdf-narrative li {
      padding: 7px 10px;
      border-left: 2px solid #a1a1aa;
      background: #fafafa;
      font-size: 11.5px;
      color: #18181b;
    }

    .pdf-notice {
      padding: 8px 10px;
      border: 1px solid #e4e4e7;
      border-radius: 6px;
      background: #fafafa;
      color: #52525b;
      font-size: 10.5px;
    }

    .pdf-error {
      padding: 10px;
      border: 1px solid #fecaca;
      border-radius: 6px;
      background: #fef2f2;
      color: #991b1b;
      font-size: 11px;
    }

    .pdf-footer {
      padding-top: 10px;
      border-top: 1px solid #e4e4e7;
    }

    .pdf-footer ul {
      margin: 6px 0 0;
      padding-left: 16px;
      font-size: 10.5px;
      color: #52525b;
    }

    @media print {
      html, body { background: #ffffff !important; }
      * {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .pdf-page { padding: 0; }
    }
  </style>
</head>
<body>
  <main class="pdf-page" data-run-id="${escapeHtmlAttr(run.runId)}" data-routine-id="${escapeHtmlAttr(routine.id)}">
    <header class="pdf-header">
      <div class="pdf-badges">
        <span class="pdf-badge pdf-badge-primary">${escapeHtml(aiBadge)}</span>
        <span class="pdf-badge">${escapeHtml(statusBadge)}</span>
        <span class="pdf-badge">${escapeHtml(triggerBadge)}</span>
      </div>
      <h1 class="pdf-title">${escapeHtml(run.analysis?.title ?? routine.name)}</h1>
      <p class="pdf-meta">${escapeHtml(metaParts.join(' · '))}</p>
      <p class="pdf-instruction">${escapeHtml(routine.instruction)}</p>
    </header>

    ${kpiCardsHtml}
    ${analysisHtml}
    ${sectionsHtml}
    ${notesHtml}
  </main>
</body>
</html>`;
}

let activePdfPrintCleanup: (() => void) | null = null;

export function downloadReportRunPdf(
  routine: Pick<ReportRoutineRecord, 'id' | 'name' | 'instruction' | 'sources' | 'destination' | 'model'>,
  run: ReportRunRecord,
  locale: Locale,
  options?: { readonly aiEnabled?: boolean },
): HTMLIFrameElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (activePdfPrintCleanup) {
    activePdfPrintCleanup();
  }
  const html = buildReportRunPdfHtml(routine, run, locale, options);
  const docTitle = getReportRunPdfTitle(routine, run, locale);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('data-testid', 'report-run-pdf-frame');
  frame.setAttribute('data-run-id', run.runId);
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.style.visibility = 'hidden';

  const prevTitle = document.title;
  let titleRestored = false;
  let afterPrintTimer: number | null = null;
  let fallbackTimer: number | null = null;
  const restoreTitle = () => {
    if (titleRestored) return;
    titleRestored = true;
    document.title = prevTitle;
  };

  const removeFrame = () => {
    if (afterPrintTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(afterPrintTimer);
      afterPrintTimer = null;
    }
    if (fallbackTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    restoreTitle();
    if (frame.parentNode) {
      frame.remove();
    }
    if (activePdfPrintCleanup === removeFrame) {
      activePdfPrintCleanup = null;
    }
  };
  activePdfPrintCleanup = removeFrame;

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      const win = frame.contentWindow;
      if (win && typeof win.print === 'function') {
        document.title = docTitle;
        win.onafterprint = () => {
          restoreTitle();
          afterPrintTimer = window.setTimeout(removeFrame, 500);
        };
        win.focus?.();
        win.print();
      }
    } finally {
      if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
        fallbackTimer = window.setTimeout(removeFrame, 60_000);
      }
    }
  };

  frame.onload = triggerPrint;
  frame.srcdoc = html;
  document.body.appendChild(frame);
  return frame;
}
