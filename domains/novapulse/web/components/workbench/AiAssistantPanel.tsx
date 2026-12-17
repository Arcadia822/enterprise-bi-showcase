import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AiMascot } from '@local-bi/ui-kit/arc/ai-mascot/ai-mascot.tsx';
import {
  AiChat,
  type AiChatHistoryItem,
  type AiChatMessage,
  type ChatModel,
  type ChatRespond,
  type ChatStreamEvent,
  type ChatSuggestion,
} from '@local-bi/ui-kit/arc/blocks/ai-chat/ai-chat.tsx';
import {
  ClaudeMark,
  PostgresqlMark,
} from '@local-bi/ui-kit/arc/blocks/ai-chat/ai-chat-marks.tsx';
import type { EffectivePermissionsResponse, Locale } from '@local-bi/contracts';
import { useWorkbench } from '../../context/workbench-context.tsx';
import type {
  BiDataset,
  DepartmentKey,
  RoleId,
  SpendCategoryKey,
} from '../../data/types.ts';
import {
  filterRecords,
  getAccountManagers,
  getDailyReportSnapshot,
  getMonthlySeries,
  getMtdReportSnapshot,
  getSpendMix,
  getTopRiskProjects,
} from '../../data/selectors.ts';
import { useI18n } from '../../i18n/context.tsx';
import {
  isBudgetReviewAllowedByDataSource,
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
} from '../../lib/permissions-scope.ts';
import styles from './AiAssistantPanel.module.css';

export function scopeAiDataset(
  dataset: BiDataset,
  effectivePermissions: EffectivePermissionsResponse | null | undefined,
  allowPeriodExpenseDetail = false,
): BiDataset {
  return {
    ...dataset,
    records: dataset.records.filter(
      (r) =>
        isRecordAllowedByDataSource(r, effectivePermissions) &&
        (!r.isPeriodExpense || allowPeriodExpenseDetail),
    ),
    projects: dataset.projects.filter((p) =>
      isProjectAllowedByDataSource(p, effectivePermissions),
    ),
    budgetReviews: dataset.budgetReviews.filter((r) =>
      isBudgetReviewAllowedByDataSource(r, effectivePermissions),
    ),
  };
}

export interface AiAnswerContext {
  role: RoleId;
  departmentScope: DepartmentKey | 'all';
  dataset: BiDataset;
  locale: Locale;
  effectivePermissions?: EffectivePermissionsResponse | null;
  allowPeriodExpenseDetail?: boolean;
  maskName: (value: string) => string;
  maskProject: (value: string) => string;
  maskContract: (value: string) => string;
  maskText: (value: string) => string;
  formatCurrency: (value: number, opts?: { decimals?: number }) => string;
  formatCompactCurrency: (value: number, opts?: { signed?: boolean }) => string;
  getDepartmentLabel: (key: DepartmentKey | 'all') => string;
  getCategoryLabel: (key: SpendCategoryKey) => string;
}

interface GeneratedAnswer {
  reasoning: string;
  toolName: string;
  toolSummary: string;
  toolInput: string[];
  markdown: string;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

export function buildAiGroundedAnswer(
  prompt: string,
  s: AiAnswerContext,
): GeneratedAnswer {
  const isZh = s.locale === 'zh';
  const lower = prompt.toLowerCase();
  const scopedDataset = scopeAiDataset(
    s.dataset,
    s.effectivePermissions,
    s.allowPeriodExpenseDetail ?? false,
  );
  const effectiveDept =
    s.role === 'dept_head' && s.departmentScope === 'all'
      ? (scopedDataset.departments[0]?.departmentKey ?? 'all')
      : s.departmentScope;
  const deptLabel = s.getDepartmentLabel(effectiveDept);

  if (
    lower.includes('期间费用') ||
    lower.includes('period expense') ||
    lower.includes('产研') ||
    lower.includes('剔除')
  ) {
    const periodRows = filterRecords(
      { departmentKey: effectiveDept, includePeriodExpense: true },
      { role: s.role, dataset: scopedDataset },
    ).filter((r) => r.isPeriodExpense);
    const total = periodRows.reduce((sum, r) => sum + r.amountCny, 0);
    const byCat = new Map<string, { sum: number; count: number }>();
    for (const r of periodRows) {
      const prev = byCat.get(r.categoryKey) ?? { sum: 0, count: 0 };
      prev.sum += r.amountCny;
      prev.count += 1;
      byCat.set(r.categoryKey, prev);
    }
    const breakdownLines = Array.from(byCat.entries())
      .sort((a, b) => b[1].sum - a[1].sum)
      .map(
        ([k, v]) =>
          `- **${s.getCategoryLabel(k as SpendCategoryKey) || k}**: ${v.count} ${isZh ? '笔' : 'rows'} · **${s.formatCurrency(v.sum, { decimals: 2 })}**`,
      )
      .join('\n');

    return {
      reasoning: isZh
        ? '按《期间费用判断》定稿双规则（人员大区 ∈ {产研大区, 产研集团} 时，RULE_OPPORTUNITY 商机有效/无效不豁免，或 RULE_CONTRACT 商机已完成且归档前审批、is_early_entry = false）检索本地明细库，聚合归入「产研期间费用归集」的记录。'
        : 'Scanning local ledger using the finalized Period Expense dual rules (deptRegion ∈ {产研大区, 产研集团}: RULE_OPPORTUNITY on valid/invalid opportunities without early-entry bypass, or RULE_CONTRACT on completed opportunities approved pre-archive with is_early_entry = false) routed to 产研期间费用归集.',
      toolName: isZh ? '核查期间费用归属' : 'Audited period expenses',
      toolSummary: `${periodRows.length} ${isZh ? '条 · 0.3ms' : 'rows · 0.3ms'}`,
      toolInput: [
        `filterRecords({ departmentKey: "${effectiveDept}", includePeriodExpense: true }).filter(isPeriodExpense)`,
      ],
      markdown: isZh
        ? `共识别 **${periodRows.length} 条**划归「产研期间费用归集」的期间费用，合计 **${s.formatCurrency(total, { decimals: 2 })}**，已按运营口径从「${deptLabel}」支出占用中自动剔除。\n\n**判定前置条件：** \`人员大区 ∈ {产研大区, 产研集团}\`\n\n**判定双规则（满足其一即路由至「产研期间费用归集」）：**\n1. **\`RULE_OPPORTUNITY\`（商机规则）**：\`商机状态 ∈ {有效, 无效}\`（不受 \`提前入场\` 豁免）\n2. **\`RULE_CONTRACT\`（合同规则）**：\`商机状态 = 已完成\`、存在 \`合同归档日期\`、\`审批完成时间 < 合同归档日期\` 且 \`is_early_entry = false\`（若 \`提前入场 = true\` 则豁免，仍归属业务部门项目交付成本）\n\n**剔除结构明细：**\n${breakdownLines}`
        : `Identified **${periodRows.length} rows** totaling **${s.formatCurrency(total, { decimals: 2 })}** routed to **产研期间费用归集** (R&D Period Expense Pool) and excluded from **${deptLabel}** operating spend.\n\n**Precondition:** \`人员大区 ∈ {产研大区, 产研集团}\`\n\n**Dual Attribution Rules (either routes to \`产研期间费用归集\`):**\n1. **\`RULE_OPPORTUNITY\`**: \`opportunityStatus ∈ {有效, 无效}\` (not bypassed by \`is_early_entry\`).\n2. **\`RULE_CONTRACT\`**: \`opportunityStatus = 已完成\`, \`contractArchivedDate\` present, \`approvedDate < contractArchivedDate\`, and \`is_early_entry = false\` (\`is_early_entry = true\` bypasses this rule so spend stays project-allocated under the business unit).\n\n**Breakdown:**\n${breakdownLines}`,
    };
  }

  if (
    lower.includes('日报') ||
    lower.includes('19:00') ||
    lower.includes('feishu') ||
    lower.includes('daily report')
  ) {
    const latestDay = scopedDataset.meta.latestBusinessDay;
    const targetMonth = scopedDataset.meta.currentMonth;
    const daily = getDailyReportSnapshot(latestDay, effectiveDept, s.role, scopedDataset);
    const mtd = getMtdReportSnapshot(effectiveDept, s.role, targetMonth, scopedDataset);
    const topInflow = daily.inflowRecords[0];
    return {
      reasoning: isZh
        ? `拉取 ${daily.date} 日报快照与 ${mtd.month} 月累数据，组装 19:00 飞书受控群标准推送摘要。`
        : `Aggregating ${daily.date} daily snapshot and ${mtd.month} MTD totals into the 19:00 Feishu executive summary.`,
      toolName: isZh ? '生成 19:00 日报快照' : 'Compiled 19:00 report snapshot',
      toolSummary: `${daily.txCount} ${isZh ? '笔当日流水' : 'daily txns'}`,
      toolInput: [
        `getDailyReportSnapshot("${daily.date}", "${effectiveDept}")`,
        `getMtdReportSnapshot("${effectiveDept}", "${mtd.month}")`,
      ],
      markdown: isZh
        ? `**【${deptLabel}】运营现金流日报（${daily.date} · 19:00 推送预览）**\n\n- **当日实际回款**：**${s.formatCompactCurrency(daily.inflowCny, { signed: true })}**（${daily.inflowRecords.length} 笔${topInflow ? `，主项为 ${s.maskProject(topInflow.projectName)} ${s.formatCompactCurrency(topInflow.amountCny)}` : ''}）\n- **当日支出占用**：**${s.formatCompactCurrency(-daily.outflowCny)}**（${daily.outflowRecords.length} 笔）\n- **当日运营净现金流**：**${s.formatCompactCurrency(daily.netCashflowCny, { signed: true })}**\n\n**${mtd.month} 月累计（MTD）与在途跟踪：**\n- 当月累计回款 **${s.formatCompactCurrency(mtd.totalCollectionCny)}**，累计支出 **${s.formatCompactCurrency(mtd.totalSpendCny)}**，月度净现金流 **${s.formatCompactCurrency(mtd.totalNetCny, { signed: true })}**。\n- 在途待收回款 **${s.formatCompactCurrency(mtd.totalInTransitCny)}**（${mtd.inTransitWatchlist.length} 笔），需结合验收与里程碑节点优先跟进催收。`
        : `**[${deptLabel}] Daily Cashflow Brief (${daily.date} · 19:00 Feishu Preview)**\n\n- **Daily Collection**: **${s.formatCompactCurrency(daily.inflowCny, { signed: true })}** (${daily.inflowRecords.length} txns${topInflow ? `, led by ${s.maskProject(topInflow.projectName)}` : ''})\n- **Daily Spend Occupancy**: **${s.formatCompactCurrency(-daily.outflowCny)}** (${daily.outflowRecords.length} txns)\n- **Daily Net Cashflow**: **${s.formatCompactCurrency(daily.netCashflowCny, { signed: true })}**\n\n**${mtd.month} MTD & In-Transit Watch:**\n- MTD Collection **${s.formatCompactCurrency(mtd.totalCollectionCny)}** vs Spend **${s.formatCompactCurrency(mtd.totalSpendCny)}** = **${s.formatCompactCurrency(mtd.totalNetCny, { signed: true })}** net.\n- In-Transit AR stands at **${s.formatCompactCurrency(mtd.totalInTransitCny)}** across ${mtd.inTransitWatchlist.length} open items.`,
    };
  }

  const matchedProjectFromPrompt = scopedDataset.projects.find(
    (p) =>
      (p.contractNo && lower.includes(p.contractNo.toLowerCase())) ||
      lower.includes(p.name.toLowerCase()) ||
      (p.client && lower.includes(p.client.toLowerCase())),
  );

  if (
    lower.includes('垫资') ||
    lower.includes('advance') ||
    Boolean(matchedProjectFromPrompt)
  ) {
    const isTopRanking =
      lower.includes('前 3') ||
      lower.includes('top 3') ||
      lower.includes('rank') ||
      lower.includes('列出');

    if (isTopRanking) {
      const top3 = getTopRiskProjects(3, scopedDataset);
      const topLines = top3
        .map(
          (p, idx) =>
            `${idx + 1}. **${s.maskProject(p.name)}**（\`${s.maskContract(p.contractNo)}\`）：垫资缺口 **${s.formatCompactCurrency(p.advanceGapCny)}** | 实收 ${s.formatCompactCurrency(p.actualCollectionCny)} / 支出 ${s.formatCompactCurrency(p.actualSpendCny)}${p.budgetBurnPct !== null ? `（预算消耗 ${p.budgetBurnPct.toFixed(1)}%）` : ''}`,
        )
        .join('\n');
      const topLinesEn = top3
        .map(
          (p, idx) =>
            `${idx + 1}. **${s.maskProject(p.name)}** (\`${s.maskContract(p.contractNo)}\`): Advance gap **${s.formatCompactCurrency(p.advanceGapCny)}** | Collected ${s.formatCompactCurrency(p.actualCollectionCny)} / Spend ${s.formatCompactCurrency(p.actualSpendCny)}${p.budgetBurnPct !== null ? ` (${p.budgetBurnPct.toFixed(1)}% burn)` : ''}`,
        )
        .join('\n');

      return {
        reasoning: isZh
          ? '按项目累计支出占用与累计实收差额排序，提取当前垫资缺口最大的前 3 个重点监控项目。'
          : 'Ranking projects by cumulative spend-minus-collection advance gap to surface the top 3 risk exposures.',
        toolName: isZh ? '排序高垫资风险项目' : 'Ranked top advance-funding risks',
        toolSummary: `${top3.length} ${isZh ? '个重点项目 · 0.2ms' : 'projects · 0.2ms'}`,
        toolInput: ['getTopRiskProjects(3)'],
        markdown: isZh
          ? `**当前垫资缺口 TOP 3 项目：**\n\n${topLines}\n\n建议优先核对上述项目在途回款节点与里程碑验收进度，控制后续采购占用节奏。`
          : `**Top 3 Advance-Funding Risk Projects:**\n\n${topLinesEn}\n\nPrioritize milestone acceptance and in-transit collection follow-ups before approving further spend.`,
      };
    }

    const contractMatch = prompt.match(/\b(2[456]\d{4,6}|[A-Z]{2,}-\d{2,})\b/i);
    const project =
      matchedProjectFromPrompt ??
      (contractMatch
        ? scopedDataset.projects.find(
            (p) => p.contractNo.toLowerCase() === contractMatch[1]!.toLowerCase(),
          )
        : undefined) ??
      getTopRiskProjects(1, scopedDataset)[0];

    if (project) {
      const highRisk =
        project.statusKey === 'terminated' ||
        project.advanceGapCny >= 300000 ||
        (project.budgetBurnPct !== null && project.budgetBurnPct > 100);
      const verdictZh = highRisk
        ? '高垫资风险（建议控支催收）'
        : project.advanceGapCny > 50000
          ? '中度垫资敞口（按节点放行）'
          : '现金流可控';
      const verdictEn = highRisk
        ? 'High Exposure (Tighten Spend & Collect AR)'
        : project.advanceGapCny > 50000
          ? 'Moderate Exposure (Milestone-Gated)'
          : 'Manageable';

      return {
        reasoning: isZh
          ? `读取合同 ${s.maskContract(project.contractNo)} 累计回款、支出占用、预算消耗率与在途待收回款，评估当前垫资敞口。`
          : `Inspecting cumulative collections, spend occupancy, budget burn, and in-transit AR for contract ${s.maskContract(project.contractNo)}.`,
        toolName: isZh ? '核查合同垫资敞口' : 'Checked contract advance exposure',
        toolSummary: `${s.maskContract(project.contractNo)}`,
        toolInput: [`dataset.projects.find(p => p.contractNo === "${s.maskContract(project.contractNo)}")`],
        markdown: isZh
          ? `**合同 \`${s.maskContract(project.contractNo)}\`（${s.maskProject(project.name)}）垫资状态：${verdictZh}**\n\n- **当前支出占用**：**${s.formatCompactCurrency(project.actualSpendCny)}** | **累计实收**：**${s.formatCompactCurrency(project.actualCollectionCny)}**\n- **当前垫资缺口**：**${s.formatCompactCurrency(project.advanceGapCny)}**${project.budgetBurnPct !== null ? `（预算消耗率 **${project.budgetBurnPct.toFixed(1)}%**）` : ''}\n- **在途待收回款**：**${s.formatCompactCurrency(project.inTransitCollectionCny)}**`
          : `**Contract \`${s.maskContract(project.contractNo)}\` (${s.maskProject(project.name)}) Status: ${verdictEn}**\n\n- **Current Spend**: **${s.formatCompactCurrency(project.actualSpendCny)}** | **Collected**: **${s.formatCompactCurrency(project.actualCollectionCny)}**\n- **Current Advance Gap**: **${s.formatCompactCurrency(project.advanceGapCny)}**${project.budgetBurnPct !== null ? ` (Budget burn **${project.budgetBurnPct.toFixed(1)}%**)` : ''}\n- **In-Transit AR**: **${s.formatCompactCurrency(project.inTransitCollectionCny)}**`,
      };
    }
  }

  if (
    lower.includes('在途') ||
    lower.includes('in-transit') ||
    lower.includes('高风险') ||
    lower.includes('high-risk') ||
    lower.includes('节点')
  ) {
    const arRows = filterRecords(
      { departmentKey: effectiveDept, direction: 'in_transit' },
      { role: s.role, dataset: scopedDataset },
    ).sort((a, b) => b.amountCny - a.amountCny);
    const totalAr = arRows.reduce((sum, r) => sum + r.amountCny, 0);
    const highRiskRows = arRows.filter(
      (r) => r.riskKey === 'high' || r.riskKey === 'watch' || r.commitFlag === 'Risk',
    );
    const highRiskSum = highRiskRows.reduce((sum, r) => sum + r.amountCny, 0);
    const topLines = arRows
      .slice(0, 5)
      .map(
        (r) =>
          `- **${r.date}** · ${s.maskProject(r.projectName)}（${r.contractNo ? s.maskContract(r.contractNo) : '-'}）：**${s.formatCompactCurrency(r.amountCny)}** [${r.commitFlag ?? 'Risk'}]`,
      )
      .join('\n');

    return {
      reasoning: isZh
        ? '扫描所有在途储备回款记录，按到期日与 Risk/Commit 标签汇总待收回款敞口。'
        : 'Querying all in-transit receivable rows by due date and Commit/Risk flags.',
      toolName: isZh ? '盘点在途回款风险节点' : 'Audited in-transit AR nodes',
      toolSummary: `${arRows.length} ${isZh ? '笔 · ' : 'items · '}${s.formatCompactCurrency(totalAr)}`,
      toolInput: [`filterRecords({ departmentKey: "${effectiveDept}", direction: "in_transit" })`],
      markdown: isZh
        ? `当前「${deptLabel}」共有 **${arRows.length} 笔**在途/储备回款，合计 **${s.formatCompactCurrency(totalAr)}**，其中标记为高风险/Risk 共 **${highRiskRows.length} 笔（${s.formatCompactCurrency(highRiskSum)}）**。\n\n**重点在途节点 TOP 5：**\n${topLines || '- 暂无在途记录'}\n\n建议优先推进验收与合同审批节点，降低回款滑坡风险。`
        : `**${deptLabel}** currently tracks **${arRows.length}** in-transit receivables totaling **${s.formatCompactCurrency(totalAr)}**, with **${highRiskRows.length} high-risk/Risk items (${s.formatCompactCurrency(highRiskSum)})**.\n\n**Top 5 In-Transit Nodes:**\n${topLines || '- None'}\n\nPrioritize acceptance sign-off and contract approvals to protect cash inflow.`,
    };
  }

  if (
    lower.includes('突增') ||
    lower.includes('dip') ||
    lower.includes('异常') ||
    lower.includes('波动') ||
    lower.includes('原因')
  ) {
    const series = getMonthlySeries(effectiveDept, s.role, 'ytd', scopedDataset);
    const sortedBySpend = [...series].sort((a, b) => b.spendCny - a.spendCny);
    const sortedByNetAsc = [...series].sort((a, b) => a.netCashflowCny - b.netCashflowCny);
    const peakMonth = sortedBySpend[0];
    const troughMonth = sortedByNetAsc[0];
    const latestMonth = series[series.length - 1];
    const topProjects = getTopRiskProjects(2, scopedDataset);
    const leadProject = topProjects[0];

    return {
      reasoning: isZh
        ? '对比全周期预聚合现金流月序，定位支出峰值月份、净流低谷与最新月份表现。'
        : 'Comparing pre-aggregated monthly cashflow series to isolate spend peaks, net troughs, and the latest month trend.',
      toolName: isZh ? '归因月度现金流异动' : 'Analyzed monthly cashflow dips',
      toolSummary: `${series.length} ${isZh ? '个月度周期' : 'months'}`,
      toolInput: [`getMonthlySeries("${effectiveDept}", "${s.role}", "ytd")`],
      markdown: isZh
        ? `**「${deptLabel}」月度现金流核心异动归因：**\n\n1. **支出峰值月（${peakMonth ? `${peakMonth.month} · 支出 ${s.formatCompactCurrency(peakMonth.spendCny)}` : '—'}）**：主要由项目采购与用工成本占用推动${leadProject ? `（重点监控项目：${s.maskProject(leadProject.name)}）` : ''}。\n2. **净现金流低谷月（${troughMonth ? `${troughMonth.month} · ${s.formatCompactCurrency(troughMonth.netCashflowCny, { signed: true })}` : '—'}）**：当月回款节奏偏慢叠加集中支付。\n3. **最新月度表现（${latestMonth ? `${latestMonth.month} · 回款 ${s.formatCompactCurrency(latestMonth.collectionCny)} / 净流 ${s.formatCompactCurrency(latestMonth.netCashflowCny, { signed: true })}` : '—'}）**。`
        : `**Monthly Cashflow Anomaly Attribution (${deptLabel}):**\n\n1. **Spend peak (${peakMonth ? `${peakMonth.month} · ${s.formatCompactCurrency(peakMonth.spendCny)}` : '—'})**: Driven by project procurement and workforce allocation${leadProject ? ` (notably ${s.maskProject(leadProject.name)})` : ''}.\n2. **Net cashflow trough (${troughMonth ? `${troughMonth.month} · ${s.formatCompactCurrency(troughMonth.netCashflowCny, { signed: true })}` : '—'})**: Collection timing paired with concentrated payouts.\n3. **Latest month (${latestMonth ? `${latestMonth.month} · Collected ${s.formatCompactCurrency(latestMonth.collectionCny)} / Net ${s.formatCompactCurrency(latestMonth.netCashflowCny, { signed: true })}` : '—'})**.`,
    };
  }

  if (
    lower.includes('透视') ||
    lower.includes('pivot') ||
    lower.includes('矩阵') ||
    lower.includes('三维度') ||
    lower.includes('peer dimension')
  ) {
    const latestDay = scopedDataset.meta.latestBusinessDay;
    const daily = getDailyReportSnapshot(latestDay, effectiveDept, s.role, scopedDataset);
    const topDepts = scopedDataset.departments.slice(0, 6);
    const deptLines = topDepts
      .map(
        (d) =>
          `- **${isZh ? d.nameZh : d.nameEn}**: ${isZh ? '累计净现金流' : 'YTD Net'} **${s.formatCompactCurrency(d.ytdNetCashflowCny, { signed: true })}**`,
      )
      .join('\n');
    return {
      reasoning: isZh
        ? `结合透视分析三维度（部门 / 人员 / 项目）与最新业务日 ${latestDay} 明细数据，汇总交叉分布。`
        : `Aggregating the 3 Pivot dimensions (Department / Person / Project) alongside ${latestDay} ledger rows.`,
      toolName: isZh ? '聚合三维度透视指标' : 'Aggregated 3-dimension pivot metrics',
      toolSummary: `${daily.txCount} ${isZh ? '条最新明细' : 'latest-day rows'}`,
      toolInput: [`getDailyReportSnapshot("${latestDay}", "${effectiveDept}")`],
      markdown: isZh
        ? `**透视分析三维度（部门 / 人员 / 项目）要点：**\n\n${deptLines || '- 暂无部门数据'}\n\n- **最新业务日（${latestDay}）明细下钻**：共 **${daily.txCount} 条**记录，在透视页点击任意单元格即可弹窗下钻原始流水。`
        : `**Pivot Analysis Across 3 Peer Dimensions (Dept / Person / Project):**\n\n${deptLines || '- No department data'}\n\n- **Latest Day (${latestDay}) Drilldown**: **${daily.txCount} rows**. Click any cell on the Pivot page to inspect underlying transactions.`,
    };
  }

  const series = getMonthlySeries(effectiveDept, s.role, 'ytd', scopedDataset);
  const totalIn = series.reduce((acc, p) => acc + p.collectionCny, 0);
  const totalOut = series.reduce((acc, p) => acc + p.spendCny, 0);
  const net = totalIn - totalOut;
  const mix = getSpendMix(effectiveDept, s.role, 'ytd', scopedDataset).slice(0, 3);
  const topRisk = getTopRiskProjects(3, scopedDataset);
  const ams = getAccountManagers(effectiveDept, scopedDataset);
  const mixSummary = mix
    .map((m) => `${s.getCategoryLabel(m.categoryKey)} (${m.sharePct.toFixed(1)}%)`)
    .join('、');

  return {
    reasoning: isZh
      ? `基于当前视角（${deptLabel} · YTD）聚合最新运营现金流、前三大支出项与高垫资项目。`
      : `Aggregating operating cashflow, top spend categories, and advance-funding risks for ${deptLabel} (YTD).`,
    toolName: isZh ? '查询本地 BI 聚合指标' : 'Queried local BI aggregates',
    toolSummary: `${series.length} ${isZh ? '期' : 'periods'}`,
    toolInput: [
      `getMonthlySeries("${effectiveDept}", "${s.role}", "ytd")`,
      `getSpendMix("${effectiveDept}")`,
    ],
    markdown: isZh
      ? `**「${deptLabel}」当前口径汇总（YTD）：**\n\n- **实际回款**：**${s.formatCompactCurrency(totalIn)}** | **支出占用**：**${s.formatCompactCurrency(totalOut)}** | **运营净现金流**：**${s.formatCompactCurrency(net, { signed: true })}**\n- **前三大支出占比**：${mixSummary || '暂无'}\n- **垫资缺口最高项目**：${topRisk.length > 0
          ? topRisk
              .map((p) => `${s.maskProject(p.name)}（${s.formatCompactCurrency(p.advanceGapCny)}）`)
              .join('；')
          : '暂无'}\n${ams.length > 0 ? `- **客户经理指标**：覆盖 ${ams.length} 位成员，签约额领先为 **${s.maskName(ams[0]?.name ?? '')}**。\n` : ''}\n你可以直接让我解释异常月份、审核期间费用规则、模拟合同垫资或生成 19:00 飞书日报。`
      : `**${deptLabel} Operating Summary (YTD):**\n\n- **Actual Collection**: **${s.formatCompactCurrency(totalIn)}** | **Spend Occupancy**: **${s.formatCompactCurrency(totalOut)}** | **Net Cashflow**: **${s.formatCompactCurrency(net, { signed: true })}**\n- **Top 3 Spend Drivers**: ${mixSummary || 'None'}\n- **Highest Advance-Funding Gaps**: ${topRisk.length > 0
          ? topRisk
              .map((p) => `${s.maskProject(p.name)} (${s.formatCompactCurrency(p.advanceGapCny)})`)
              .join('; ')
          : 'None'}\n${ams.length > 0 ? `- **Account Managers**: ${ams.length} active staff tracked.\n` : ''}\nAsk me to explain monthly dips, audit group period expenses, run an advance-funding simulation, or draft the 19:00 Feishu brief.`,
  };
}

export function AiAssistantPanel() {
  const {
    route,
    role,
    departmentScope,
    dataset,
    effectivePermissions,
    allowPeriodExpenseDetail,
    setAiOpen,
    aiStatus,
    setAiStatus,
    pendingAiPrompt,
    clearPendingAiPrompt,
    aiChartSessions,
    activeAiChartSessionId,
    aiChartSyncSeq,
    clearActiveChartAiChat,
  } = useWorkbench();
  const {
    locale,
    t,
    maskName,
    maskProject,
    maskContract,
    maskText,
    formatCurrency,
    formatCompactCurrency,
    getDepartmentLabel,
    getCategoryLabel,
  } = useI18n();

  const [chatSessionKey, setChatSessionKey] = useState(0);
  const [seedMessages, setSeedMessages] = useState<AiChatMessage[] | undefined>(
    undefined,
  );
  const [activeChatTitle, setActiveChatTitle] = useState<string | undefined>(
    undefined,
  );
  const idleTimerRef = useRef<number | null>(null);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearIdleTimer();
      setAiStatus('idle');
    };
  }, [clearIdleTimer, setAiStatus]);

  const stateRef = useRef({
    route,
    role,
    departmentScope,
    dataset,
    effectivePermissions,
    allowPeriodExpenseDetail,
    locale,
    maskName,
    maskProject,
    maskContract,
    maskText,
    formatCurrency,
    formatCompactCurrency,
    getDepartmentLabel,
    getCategoryLabel,
  });
  stateRef.current = {
    route,
    role,
    departmentScope,
    dataset,
    effectivePermissions,
    allowPeriodExpenseDetail,
    locale,
    maskName,
    maskProject,
    maskContract,
    maskText,
    formatCurrency,
    formatCompactCurrency,
    getDepartmentLabel,
    getCategoryLabel,
  };

  useEffect(() => {
    if (!pendingAiPrompt) return;
    clearActiveChartAiChat();
    setActiveChatTitle(undefined);
    setSeedMessages([{ role: 'user', content: pendingAiPrompt.text }]);
    setChatSessionKey((k) => k + 1);
    clearPendingAiPrompt();
  }, [pendingAiPrompt, clearPendingAiPrompt, clearActiveChartAiChat]);

  useEffect(() => {
    if (aiChartSyncSeq <= 0 || !activeAiChartSessionId) return;
    const session = aiChartSessions.find(
      (item) => item.id === activeAiChartSessionId,
    );
    if (!session) return;
    clearIdleTimer();
    setAiStatus('idle');
    setSeedMessages(
      session.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    );
    setActiveChatTitle(session.title);
    setChatSessionKey((k) => k + 1);
  }, [
    aiChartSyncSeq,
    activeAiChartSessionId,
    aiChartSessions,
    clearIdleTimer,
    setAiStatus,
  ]);

  const chartHistory = useMemo<AiChatHistoryItem[]>(
    () =>
      aiChartSessions
        .filter((s) => s.id !== activeAiChartSessionId)
        .map((s) => ({
          id: s.id,
          title: s.title,
          group: locale === 'zh' ? '图表分析' : 'Chart Analysis',
          messages: s.messages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        })),
    [aiChartSessions, activeAiChartSessionId, locale],
  );

  const models = useMemo<ChatModel[]>(
    () => [
      {
        id: 'cashflow-analyst',
        name: locale === 'zh' ? '运营现金流分析引擎' : 'Cashflow Analyst',
        mark: ClaudeMark,
        color: 'var(--tone-amber)',
      },
    ],
    [locale],
  );

  const suggestions = useMemo<ChatSuggestion[]>(() => {
    const raw = t.ai.suggestions[route] ?? t.ai.suggestions.overview;
    const icons: ChatSuggestion['icon'][] = ['activity', 'database', 'timer', 'search'];
    return raw.map((label, idx) => ({
      label,
      prompt: label,
      icon: icons[idx % icons.length],
    }));
  }, [route, t.ai.suggestions]);

  const buildGroundedAnswer = useCallback(
    (prompt: string): GeneratedAnswer => buildAiGroundedAnswer(prompt, stateRef.current),
    [],
  );

  const respond = useCallback<ChatRespond>(
    async function* (messages, { signal }): AsyncIterable<ChatStreamEvent> {
      clearIdleTimer();
      setAiStatus('thinking');

      try {
        const lastUser = [...messages].reverse().find((m) => m.role === 'user');
        const prompt = lastUser?.content ?? '';
        const answer = buildGroundedAnswer(prompt);

        yield { type: 'reasoning', delta: answer.reasoning };
        await sleep(160, signal);
        yield { type: 'reasoning-end', seconds: 1 };

        const toolId = `bi-tool-${Date.now()}`;
        yield {
          type: 'tool',
          tool: {
            id: toolId,
            name: answer.toolName,
            activeName: stateRef.current.locale === 'zh' ? '正在检索本地明细库' : 'Querying local BI store',
            status: 'running',
            icon: 'database',
            mark: PostgresqlMark,
            input: answer.toolInput,
          },
        };
        await sleep(180, signal);
        yield {
          type: 'tool',
          tool: {
            id: toolId,
            name: answer.toolName,
            status: 'done',
            summary: stateRef.current.maskText(answer.toolSummary),
            icon: 'database',
            mark: PostgresqlMark,
            input: answer.toolInput,
          },
        };

        setAiStatus('writing');
        const text = stateRef.current.maskText(answer.markdown);
        const chunkSize = 26;
        for (let i = 0; i < text.length; i += chunkSize) {
          yield { type: 'text', delta: text.slice(i, i + chunkSize) };
          await sleep(18, signal);
        }

        if (!signal.aborted) {
          setAiStatus('done');
          idleTimerRef.current = window.setTimeout(() => {
            idleTimerRef.current = null;
            setAiStatus('idle');
          }, 2400);
        }
      } catch (err) {
        if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          setAiStatus('idle');
        } else {
          setAiStatus('error');
          idleTimerRef.current = window.setTimeout(() => {
            idleTimerRef.current = null;
            setAiStatus('idle');
          }, 2400);
        }
        throw err;
      } finally {
        if (signal.aborted) {
          setAiStatus('idle');
        }
      }
    },
    [buildGroundedAnswer, clearIdleTimer, setAiStatus],
  );

  return (
    <div className={styles.panel}>
      <div className={styles.topBar}>
        <span className={styles.mascotSlot}>
          <AiMascot
            size={22}
            status={aiStatus}
            tone="ink"
            followPointer="page"
            companion={false}
            decorative
          />
        </span>
        <div className={styles.topActions}>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={locale === 'zh' ? '关闭 AI 助手面板' : 'Close AI assistant'}
            onClick={() => setAiOpen(false)}
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className={styles.chatContainer}>
        <AiChat
          key={`${chatSessionKey}-${locale}`}
          className={styles.chatRoot}
          locale={locale}
          models={models}
          defaultModel="cashflow-analyst"
          respond={respond}
          initialMessages={seedMessages}
          title={activeChatTitle}
          history={chartHistory}
          suggestions={suggestions}
          greeting={
            locale === 'zh'
              ? `当前位于「${t.nav[route]}」，想分析哪项现金流指标？`
              : `Viewing ${t.nav[route]}. What would you like to analyze?`
          }
          placeholder={locale === 'zh' ? '输入经营或现金流问题…' : 'Ask about cashflow…'}
          autoPlay={false}
          onNewChat={() => {
            clearIdleTimer();
            setAiStatus('idle');
            clearActiveChartAiChat();
            setActiveChatTitle(undefined);
            setSeedMessages(undefined);
          }}
        />
      </div>
    </div>
  );
}
