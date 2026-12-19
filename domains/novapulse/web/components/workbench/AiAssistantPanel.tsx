import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import type { EffectivePermissionsResponse, Locale } from '@local-bi/contracts';
import { useWorkbench } from '../../context/workbench-context.tsx';
import type {
  BiDataset,
  DepartmentKey,
  DirectoryUserItem,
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
  isPageAllowed,
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
} from '../../lib/permissions-scope.ts';
import {
  SHOWCASE_MCP_TOOLS,
  executeShowcaseMcpTool,
  getOpenAiToolDefinitions,
  type ShowcaseMcpToolResult,
} from '../../showcase/mcp-tool-runner.ts';
import { SHOWCASE_PERSONAS } from '../../showcase/sandbox-store.ts';
import styles from './AiAssistantPanel.module.css';

export const BYOK_SESSION_STORAGE_KEY = 'novapulse_ai_byok_session_v1';

export interface ByokSessionConfig {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly model: string;
}

export function readByokSessionConfig(): ByokSessionConfig {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) {
      return { apiKey: '', baseUrl: '', model: '' };
    }
    const raw = window.sessionStorage.getItem(BYOK_SESSION_STORAGE_KEY);
    if (!raw) return { apiKey: '', baseUrl: '', model: '' };
    const parsed = JSON.parse(raw) as Partial<ByokSessionConfig>;
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : '',
      model: typeof parsed.model === 'string' ? parsed.model.trim() : '',
    };
  } catch {
    return { apiKey: '', baseUrl: '', model: '' };
  }
}

export function writeByokSessionConfig(cfg: ByokSessionConfig): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (!cfg.apiKey.trim() && !cfg.baseUrl.trim() && !cfg.model.trim()) {
      window.sessionStorage.removeItem(BYOK_SESSION_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(
      BYOK_SESSION_STORAGE_KEY,
      JSON.stringify({
        apiKey: cfg.apiKey.trim(),
        baseUrl: cfg.baseUrl.trim(),
        model: cfg.model.trim(),
      }),
    );
  } catch {
    // ignore storage errors
  }
}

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
  directoryUsers?: readonly DirectoryUserItem[];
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
  mcpToolKey: string;
  mcpArgs: Record<string, unknown>;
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

function selectLocalMcpCallForPrompt(
  prompt: string,
  deptScope: DepartmentKey | 'all',
  effectivePermissions?: EffectivePermissionsResponse | null,
): { readonly tool: string; readonly args: Record<string, unknown> } {
  const lower = prompt.toLowerCase();
  if (
    lower.includes('权限') ||
    lower.includes('permission') ||
    lower.includes('rls') ||
    lower.includes('能看') ||
    lower.includes('行级') ||
    lower.includes('数据隔离') ||
    lower.includes('隔离规则') ||
    lower.includes('组织树') ||
    lower.includes('向下继承') ||
    lower.includes('演示身份') ||
    lower.includes('row-level') ||
    lower.includes('page access') ||
    lower.includes('org-tree') ||
    lower.includes('personas') ||
    lower.includes('isolation')
  ) {
    return { tool: 'bi_get_active_permissions', args: {} };
  }
  if (
    lower.includes('全球') ||
    lower.includes('海外') ||
    lower.includes('项目区域') ||
    lower.includes('国家') ||
    lower.includes('城市') ||
    lower.includes('办公') ||
    lower.includes('hub') ||
    lower.includes('office') ||
    lower.includes('region') ||
    lower.includes('global')
  ) {
    const allowedPeriod =
      !effectivePermissions || effectivePermissions.isAdmin || isPageAllowed('overview', effectivePermissions)
        ? 'year'
        : isPageAllowed('overview-month', effectivePermissions)
          ? 'month'
          : 'today';
    return { tool: 'bi_query_global_offices', args: { period: allowedPeriod } };
  }
  if (lower.includes('用工') || lower.includes('人力') || lower.includes('人员') || lower.includes('员工') || lower.includes('labor') || lower.includes('people')) {
    return {
      tool: 'bi_query_people_cost',
      args: { ...(deptScope !== 'all' ? { department: deptScope } : {}), limit: 15 },
    };
  }
  if (lower.includes('期间费用') || lower.includes('period expense')) {
    return {
      tool: 'bi_query_expenses',
      args: { includePeriodExpense: true, limit: 20 },
    };
  }
  if (lower.includes('支出') || lower.includes('费用') || lower.includes('expense') || lower.includes('spend')) {
    return {
      tool: 'bi_query_expenses',
      args: { ...(deptScope !== 'all' ? { department: deptScope } : {}), limit: 15 },
    };
  }
  if (lower.includes('预算') || lower.includes('budget')) {
    return {
      tool: 'bi_query_budget_reviews',
      args: { ...(deptScope !== 'all' ? { department: deptScope } : {}), limit: 15 },
    };
  }
  if (lower.includes('在途') || lower.includes('应收') || lower.includes('in-transit') || lower.includes('回款')) {
    return {
      tool: 'bi_query_collections',
      args: {
        ...(deptScope !== 'all' ? { department: deptScope } : {}),
        direction: lower.includes('在途') || lower.includes('in-transit') ? 'in_transit' : 'all',
        limit: 15,
      },
    };
  }
  if (lower.includes('项目') || lower.includes('垫资') || lower.includes('project') || lower.includes('advance') || lower.includes('合同')) {
    return {
      tool: 'bi_query_projects',
      args: {
        ...(deptScope !== 'all' ? { department: deptScope } : {}),
        riskOnly: lower.includes('垫资') || lower.includes('风险') || lower.includes('risk'),
        limit: 10,
      },
    };
  }
  if (lower.includes('今日') || lower.includes('日报') || lower.includes('today')) {
    return {
      tool: 'bi_get_dashboard_summary',
      args: { period: 'today', ...(deptScope !== 'all' ? { department: deptScope } : {}) },
    };
  }
  if (lower.includes('本月') || lower.includes('月度') || lower.includes('month')) {
    return {
      tool: 'bi_get_dashboard_summary',
      args: { period: 'month', ...(deptScope !== 'all' ? { department: deptScope } : {}) },
    };
  }
  return {
    tool: 'bi_get_dashboard_summary',
    args: { period: 'year', ...(deptScope !== 'all' ? { department: deptScope } : {}) },
  };
}

export function buildAiGroundedAnswer(
  prompt: string,
  s: AiAnswerContext,
): GeneratedAnswer {
  const isZh = s.locale === 'zh';
  const plan = selectLocalMcpCallForPrompt(prompt, s.departmentScope, s.effectivePermissions);

  // Execute the real V3-permission-enforced in-browser MCP tool!
  if (s.effectivePermissions) {
    const mcpResult = executeShowcaseMcpTool(plan.tool, plan.args, {
      dataset: s.dataset,
      effectivePermissions: s.effectivePermissions,
      role: s.role,
      locale: s.locale,
      allowPeriodExpenseDetail: s.allowPeriodExpenseDetail,
      directoryUsers: s.directoryUsers,
      getDepartmentLabel: s.getDepartmentLabel,
    });

    const spec = SHOWCASE_MCP_TOOLS.find((t) => t.name === plan.tool);
    const toolDisplay = spec ? (isZh ? spec.labelZh : spec.labelEn) : plan.tool;

    if (!mcpResult.authorized) {
      return {
        reasoning: isZh
          ? `在浏览器 MCP Tool Runner 中执行 \`${plan.tool}\`，实时校验当前身份的 V3 权限策略。`
          : `Executing \`${plan.tool}\` inside the in-browser MCP Tool Runner under live V3 permissions.`,
        toolName: `${toolDisplay} (${isZh ? '权限拦截' : 'Blocked'})`,
        mcpToolKey: plan.tool,
        mcpArgs: plan.args,
        toolSummary: mcpResult.deniedReason ?? 'PERMISSION_DENIED',
        toolInput: [`${plan.tool}(${JSON.stringify(plan.args)})`],
        markdown: isZh
          ? `**V3 权限策略已拦截该查询（\`${mcpResult.deniedReason ?? 'PERMISSION_DENIED'}\`）**\n\n- **当前范围**：${mcpResult.scopeNote}\n- **调用工具**：\`${plan.tool}\`\n- **原因**：当前切换的角色未获授权读取对应数据源或页面。你可以在左下角切换演示身份（如超级管理员或财务分析师），或前往「权限管理」实时修改 V3 规则后重新提问。`
          : `**Blocked by V3 Permission Policy (\`${mcpResult.deniedReason ?? 'PERMISSION_DENIED'}\`)**\n\n- **Active Scope**: ${mcpResult.scopeNote}\n- **MCP Tool**: \`${plan.tool}\`\n- **Reason**: The active persona is not authorized to read this data source or page. Switch personas in the bottom-left sidebar or edit V3 rules live in Permissions to test immediate enforcement.`,
      };
    }

    if (plan.tool === 'bi_get_active_permissions') {
      const data = mcpResult.data as {
        userId: string;
        isAdmin: boolean;
        allowedPages: string[];
        dataSources: Record<string, { allowed: boolean; mode: string }>;
      };
      const promptLower = prompt.toLowerCase();
      const isPersonaComparison =
        promptLower.includes('演示身份') ||
        promptLower.includes('行级') ||
        promptLower.includes('row-level') ||
        promptLower.includes('page access') ||
        promptLower.includes('personas') ||
        promptLower.includes('isolation');
      const isInheritanceExplain =
        promptLower.includes('组织树') ||
        promptLower.includes('向下继承') ||
        promptLower.includes('隔离规则') ||
        promptLower.includes('org-tree') ||
        promptLower.includes('inheritance') ||
        promptLower.includes('exclusions');

      const dsLines = Object.entries(data.dataSources)
        .map(
          ([k, v]) =>
            `- \`${k}\`: **${v.allowed ? (isZh ? `允许 (${v.mode})` : `Allowed (${v.mode})`) : (isZh ? '拒绝 (denied)' : 'Denied')}**`,
        )
        .join('\n');

      if (isPersonaComparison) {
        const personaLines = SHOWCASE_PERSONAS.map((p, idx) => {
          const activeTag = p.userId === data.userId ? (isZh ? '（当前）' : ' (Active)') : '';
          return isZh
            ? `${idx + 1}. **${p.badgeZh} · ${p.nameZh}**${activeTag}（${p.deptLabelZh}）：${p.descZh}`
            : `${idx + 1}. **${p.badgeEn} · ${p.nameEn}**${activeTag} (${p.deptLabelEn}): ${p.descEn}`;
        }).join('\n');
        return {
          reasoning: isZh
            ? '调用 `bi_get_active_permissions` 结合 5 个全球演示身份的 V3 策略，对比页面访问范围与行级数据隔离差异。'
            : 'Calling `bi_get_active_permissions` alongside the 5 global personas to compare page access and V3 row-level isolation.',
          toolName: toolDisplay,
          mcpToolKey: plan.tool,
          mcpArgs: plan.args,
          toolSummary: mcpResult.scopeNote,
          toolInput: [`bi_get_active_permissions()`],
          markdown: isZh
            ? `**全球演示身份页面权限与 V3 行级隔离对比**\n\n- **当前生效身份**：\`${data.userId}\`（${mcpResult.scopeNote}）\n\n**5 大演示身份隔离边界：**\n${personaLines}\n\n**当前身份数据源策略：**\n${dsLines}`
            : `**Global Persona Page Access & V3 Row-Level Isolation**\n\n- **Active Identity**: \`${data.userId}\` (${mcpResult.scopeNote})\n\n**5 Built-In Global Personas:**\n${personaLines}\n\n**Active Data Source Policies:**\n${dsLines}`,
        };
      }

      if (isInheritanceExplain) {
        const periodPolicy = data.dataSources.period_expenses;
        const periodStatus = periodPolicy?.allowed
          ? isZh
            ? `允许 (${periodPolicy.mode})`
            : `Allowed (${periodPolicy.mode})`
          : isZh
            ? '拒绝 (denied)'
            : 'Denied';
        return {
          reasoning: isZh
            ? '调用 `bi_get_active_permissions` 核验当前身份的组织树继承与研发期间费用隔离策略。'
            : 'Calling `bi_get_active_permissions` to inspect org-tree downward inheritance and R&D period expense isolation.',
          toolName: toolDisplay,
          mcpToolKey: plan.tool,
          mcpArgs: plan.args,
          toolSummary: mcpResult.scopeNote,
          toolInput: [`bi_get_active_permissions()`],
          markdown: isZh
            ? `**V3 组织树向下继承与研发期间费用隔离规则**\n\n- **组织树向下继承（\`org_self_and_descendants\`）**：授权至任一全球一级业务部（如亚太大区交付部、东南亚与中东方案部、欧洲企业与政务部、美洲行业部）时，RLS 条件自动向下覆盖其所有二级交付/方案子团队，且严格隔离其他大区及同级部门数据。\n- **研发期间费用隔离（\`period_expenses\`）**：划归「研发期间费用归集」的产研工时等期间费用默认从各业务部经营净现金流与常规台账中剔除，仅当当前角色的 \`period_expenses\` 数据源获授权时才开放明细核查。\n- **当前身份（\`${data.userId}\`）状态**：范围 **${mcpResult.scopeNote}** | \`period_expenses\`：**${periodStatus}**`
            : `**V3 Org-Tree Inheritance & R&D Period Expense Isolation**\n\n- **Downward Org-Tree Inheritance (\`org_self_and_descendants\`)**: Granting a global L1 department (APAC Delivery, SEA & MEA Solutions, Europe Enterprise & Public, Americas Industry) automatically covers all descendant L2 sub-teams while strictly blocking sibling departments.\n- **R&D Period Expense Exclusion (\`period_expenses\`)**: R&D period pool entries are excluded from business-unit operating cashflow by default and are only exposed when the active persona is granted \`period_expenses\` access.\n- **Active Identity (\`${data.userId}\`)**: Scope **${mcpResult.scopeNote}** | \`period_expenses\`: **${periodStatus}**`,
        };
      }

      return {
        reasoning: isZh
          ? '调用 `bi_get_active_permissions` 实时读取当前会话的 V3 有效权限快照。'
          : 'Calling `bi_get_active_permissions` to inspect live V3 effective permissions.',
        toolName: toolDisplay,
        mcpToolKey: plan.tool,
        mcpArgs: plan.args,
        toolSummary: mcpResult.scopeNote,
        toolInput: [`bi_get_active_permissions()`],
        markdown: isZh
          ? `**当前 V3 有效权限快照（\`${data.userId}\`）**\n\n- **权限范围**：${mcpResult.scopeNote}\n- **可见页面**：${data.allowedPages.join(', ')}\n\n**数据源 V3 RLS 策略：**\n${dsLines}`
          : `**Active V3 Permissions Snapshot (\`${data.userId}\`)**\n\n- **Scope**: ${mcpResult.scopeNote}\n- **Allowed Pages**: ${data.allowedPages.join(', ')}\n\n**Data Source V3 Policies:**\n${dsLines}`,
      };
    }

    if (plan.tool === 'bi_query_global_offices') {
      const data = mcpResult.data as {
        hubCount: number;
        hubs: Array<{
          city: string;
          country: string;
          region: string;
          collectionCny: number | null;
          spendCny: number | null;
          projectCount: number;
          headcount: number;
        }>;
      };
      const lines = data.hubs
        .slice(0, 6)
        .map(
          (h, idx) =>
            `${idx + 1}. **${h.city}**（${h.country} · ${h.region}）：${
              h.collectionCny !== null
                ? `${isZh ? '收入' : 'Revenue'} **${s.formatCompactCurrency(h.collectionCny)}**`
                : isZh
                  ? '收入已按 V3 策略隐藏'
                  : 'Revenue redacted'
            }${
              h.spendCny !== null
                ? ` | ${isZh ? '支出' : 'Spend'} **${s.formatCompactCurrency(h.spendCny)}**`
                : ''
            } | ${h.projectCount} ${isZh ? '个项目' : 'projects'}`,
        )
        .join('\n');
      return {
        reasoning: isZh
          ? '调用 `bi_query_global_offices` 聚合当前 V3 权限范围内的全球项目区域收入与支出指标。'
          : 'Calling `bi_query_global_offices` across V3-authorized global project regions.',
        toolName: toolDisplay,
        mcpToolKey: plan.tool,
        mcpArgs: plan.args,
        toolSummary: `${data.hubCount} ${isZh ? '个项目城市' : 'project cities'}`,
        toolInput: [`${plan.tool}(${JSON.stringify(plan.args)})`],
        markdown: isZh
          ? `**全球项目区域收支分布（${mcpResult.scopeNote}）**\n\n共覆盖 **${data.hubCount} 个活跃项目城市**：\n${lines || '- 暂无授权区域数据'}`
          : `**Global Project Revenue & Spend (${mcpResult.scopeNote})**\n\nCovering **${data.hubCount} active project cities**:\n${lines || '- No authorized region data'}`,
      };
    }

    if (plan.tool === 'bi_query_people_cost') {
      const data = mcpResult.data as {
        totalMatched: number;
        laborCostRedacted: boolean;
        people: Array<{
          name: string;
          department: string;
          primaryRole: string;
          laborCostCny: number | null;
          totalCostCny: number | null;
          ownedProjectCount: number;
        }>;
      };
      const lines = data.people
        .slice(0, 6)
        .map(
          (p) =>
            `- **${s.maskName(p.name)}**（${p.department} · \`${p.primaryRole}\`）：${
              p.laborCostCny !== null
                ? `${isZh ? '用工成本' : 'Labor'} **${s.formatCompactCurrency(p.laborCostCny)}**`
                : isZh
                  ? '用工成本已按 V3 策略隐藏'
                  : 'Labor cost redacted by V3 policy'
            } | ${p.ownedProjectCount} ${isZh ? '项主责项目' : 'projects'}`,
        )
        .join('\n');
      return {
        reasoning: isZh
          ? '调用 `bi_query_people_cost` 检索授权范围内人员角色与成本数据，自动校验 `labor_cost` 脱敏策略。'
          : 'Calling `bi_query_people_cost` under live `labor_cost` V3 permissions.',
        toolName: toolDisplay,
        mcpToolKey: plan.tool,
        mcpArgs: plan.args,
        toolSummary: `${data.totalMatched} ${isZh ? '人' : 'people'}`,
        toolInput: [`${plan.tool}(${JSON.stringify(plan.args)})`],
        markdown: isZh
          ? `**授权人员与成本明细（${mcpResult.scopeNote}）**\n\n共匹配 **${data.totalMatched} 位成员**${data.laborCostRedacted ? '（`labor_cost` 字段已按 V3 策略脱敏隐藏）' : ''}：\n${lines || '- 暂无记录'}`
          : `**Authorized People & Cost (${mcpResult.scopeNote})**\n\nMatched **${data.totalMatched} staff**${data.laborCostRedacted ? ' (`labor_cost` redacted by V3 policy)' : ''}:\n${lines || '- None'}`,
      };
    }

    if (plan.tool === 'bi_query_expenses') {
      const data = mcpResult.data as {
        totalMatched: number;
        totalAmountCny: number;
        laborCostExcluded: boolean;
        periodExpenseExcluded: boolean;
        rows: Array<{
          date: string;
          department: string;
          categoryKey: string;
          subCategory: string;
          city: string | null;
          amountCny: number;
          isPeriodExpense: boolean;
        }>;
      };
      const lines = data.rows
        .slice(0, 6)
        .map(
          (r) =>
            `- **${r.date}** · ${r.department} · ${r.subCategory || r.categoryKey}${r.isPeriodExpense ? (isZh ? '（期间费用）' : ' (Period)') : ''}：**${s.formatCompactCurrency(r.amountCny)}**`,
        )
        .join('\n');
      return {
        reasoning: isZh
          ? '调用 `bi_query_expenses` 检索当前 V3 权限允许的支出与成本明细。'
          : 'Calling `bi_query_expenses` under live expenses/labor_cost/period_expenses V3 policies.',
        toolName: toolDisplay,
        mcpToolKey: plan.tool,
        mcpArgs: plan.args,
        toolSummary: `${data.totalMatched} ${isZh ? '笔' : 'items'} · ${s.formatCompactCurrency(data.totalAmountCny)}`,
        toolInput: [`${plan.tool}(${JSON.stringify(plan.args)})`],
        markdown: isZh
          ? `**授权支出明细汇总（${mcpResult.scopeNote}）**\n\n共匹配 **${data.totalMatched} 笔**，合计 **${s.formatCompactCurrency(data.totalAmountCny)}**${data.laborCostExcluded ? '（已按 V3 策略剔除未授权的用工成本明细）' : ''}：\n${lines || '- 暂无授权支出记录'}`
          : `**Authorized Operating Expenses (${mcpResult.scopeNote})**\n\nMatched **${data.totalMatched} records** totaling **${s.formatCompactCurrency(data.totalAmountCny)}**${data.laborCostExcluded ? ' (labor cost rows excluded by V3 policy)' : ''}:\n${lines || '- No authorized expense records'}`,
      };
    }

    if (plan.tool === 'bi_query_budget_reviews') {
      const data = mcpResult.data as {
        totalMatched: number;
        reviews: Array<{
          contractNo: string;
          reviewedDate: string;
          projectName: string;
          department: string;
          status: string;
          approvedBudgetCny: number;
        }>;
      };
      const totalBudgetCny = data.reviews.reduce((sum, r) => sum + r.approvedBudgetCny, 0);
      const lines = data.reviews
        .slice(0, 6)
        .map(
          (r) =>
            `- **${r.reviewedDate}** · ${s.maskProject(r.projectName)}（${r.department} · ${r.status}）：审批预算 **${s.formatCompactCurrency(r.approvedBudgetCny)}**`,
        )
        .join('\n');
      return {
        reasoning: isZh
          ? '调用 `bi_query_budget_reviews` 检索当前 V3 权限允许的项目预算评审台账。'
          : 'Calling `bi_query_budget_reviews` under live budget_reviews V3 permissions.',
        toolName: toolDisplay,
        mcpToolKey: plan.tool,
        mcpArgs: plan.args,
        toolSummary: `${data.totalMatched} ${isZh ? '项' : 'reviews'}`,
        toolInput: [`${plan.tool}(${JSON.stringify(plan.args)})`],
        markdown: isZh
          ? `**授权预算评审台账（${mcpResult.scopeNote}）**\n\n共匹配 **${data.totalMatched} 项评审**，前 ${data.reviews.length} 项预算合计 **${s.formatCompactCurrency(totalBudgetCny)}**：\n${lines || '- 暂无授权预算评审记录'}`
          : `**Authorized Budget Reviews (${mcpResult.scopeNote})**\n\nMatched **${data.totalMatched} reviews** (shown subtotal **${s.formatCompactCurrency(totalBudgetCny)}**):\n${lines || '- No authorized budget reviews'}`,
      };
    }

    if (plan.tool === 'bi_query_collections') {
      const data = mcpResult.data as {
        totalMatched: number;
        totalAmountCny: number;
        rows: Array<{
          date: string;
          direction: string;
          projectName: string;
          city: string | null;
          department: string;
          amountCny: number;
        }>;
      };
      const isInTransitOnly = plan.args.direction === 'in_transit';
      const lines = data.rows
        .slice(0, 6)
        .map(
          (r) =>
            `- **${r.date}** · ${s.maskProject(r.projectName)}${r.city ? `（${r.city}）` : ''} [${r.direction === 'in_transit' ? (isZh ? '在途' : 'In-Transit') : (isZh ? '实收' : 'Collected')}]：**${s.formatCompactCurrency(r.amountCny)}**`,
        )
        .join('\n');
      return {
        reasoning: isZh
          ? '调用 `bi_query_collections` 检索当前 V3 权限允许的回款与在途应收台账。'
          : 'Calling `bi_query_collections` under live collections V3 permissions.',
        toolName: toolDisplay,
        mcpToolKey: plan.tool,
        mcpArgs: plan.args,
        toolSummary: `${data.totalMatched} ${isZh ? '笔' : 'items'} · ${s.formatCompactCurrency(data.totalAmountCny)}`,
        toolInput: [`${plan.tool}(${JSON.stringify(plan.args)})`],
        markdown: isZh
          ? `**${isInTransitOnly ? '授权在途应收汇总' : '授权回款与应收台账'}（${mcpResult.scopeNote}）**\n\n共匹配 **${data.totalMatched} 笔**，合计 **${s.formatCompactCurrency(data.totalAmountCny)}**：\n${lines || '- 暂无授权回款记录'}`
          : `**${isInTransitOnly ? 'Authorized In-Transit AR' : 'Authorized Collections & AR'} (${mcpResult.scopeNote})**\n\nMatched **${data.totalMatched} items** totaling **${s.formatCompactCurrency(data.totalAmountCny)}**:\n${lines || '- No authorized collection records'}`,
      };
    }
  }

  // Fallback structured summary for general BI questions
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
  const lower = prompt.toLowerCase();

  if (lower.includes('日报') || lower.includes('今日') || lower.includes('today') || lower.includes('daily')) {
    const latestDay = scopedDataset.meta.latestBusinessDay;
    const targetMonth = scopedDataset.meta.currentMonth;
    const daily = getDailyReportSnapshot(latestDay, effectiveDept, s.role, scopedDataset);
    const mtd = getMtdReportSnapshot(effectiveDept, s.role, targetMonth, scopedDataset);
    return {
      reasoning: isZh
        ? `调用 \`bi_get_dashboard_summary\` 拉取 ${daily.date} 当日实时快照与 ${mtd.month} 月累指标。`
        : `Calling \`bi_get_dashboard_summary\` for ${daily.date} live daily snapshot and ${mtd.month} MTD totals.`,
      toolName: isZh ? '获取经营驾驶舱汇总' : 'Get Dashboard Summary',
      mcpToolKey: 'bi_get_dashboard_summary',
      mcpArgs: { period: 'today', department: effectiveDept },
      toolSummary: `${daily.date} · ${daily.txCount} ${isZh ? '笔' : 'txns'}`,
      toolInput: [`bi_get_dashboard_summary({ period: "today", department: "${effectiveDept}" })`],
      markdown: isZh
        ? `**【${deptLabel}】实时经营日报（${daily.date}）**\n\n- **当日实际回款**：**${s.formatCompactCurrency(daily.inflowCny, { signed: true })}**（${daily.inflowRecords.length} 笔）\n- **当日支出占用**：**${s.formatCompactCurrency(-daily.outflowCny)}**（${daily.outflowRecords.length} 笔）\n- **当日净现金流**：**${s.formatCompactCurrency(daily.netCashflowCny, { signed: true })}**\n- **${mtd.month} 月累（MTD）**：回款 **${s.formatCompactCurrency(mtd.totalCollectionCny)}** | 支出 **${s.formatCompactCurrency(mtd.totalSpendCny)}** | 在途应收 **${s.formatCompactCurrency(mtd.totalInTransitCny)}**`
        : `**[${deptLabel}] Live Daily Brief (${daily.date})**\n\n- **Today Collection**: **${s.formatCompactCurrency(daily.inflowCny, { signed: true })}** (${daily.inflowRecords.length} txns)\n- **Today Spend**: **${s.formatCompactCurrency(-daily.outflowCny)}** (${daily.outflowRecords.length} txns)\n- **Today Net**: **${s.formatCompactCurrency(daily.netCashflowCny, { signed: true })}**\n- **${mtd.month} MTD**: Collected **${s.formatCompactCurrency(mtd.totalCollectionCny)}** | Spend **${s.formatCompactCurrency(mtd.totalSpendCny)}** | In-Transit **${s.formatCompactCurrency(mtd.totalInTransitCny)}**`,
    };
  }

  if (lower.includes('垫资') || lower.includes('项目') || lower.includes('advance') || lower.includes('project')) {
    const top3 = getTopRiskProjects(3, scopedDataset);
    const lines = top3
      .map(
        (p, idx) =>
          `${idx + 1}. **${s.maskProject(p.name)}**（\`${s.maskContract(p.contractNo)}\` · ${p.city ?? ''}）：垫资缺口 **${s.formatCompactCurrency(p.advanceGapCny)}** | 实收 ${s.formatCompactCurrency(p.actualCollectionCny)}`,
      )
      .join('\n');
    return {
      reasoning: isZh
        ? '调用 `bi_query_projects` 在当前 V3 授权范围内按垫资缺口排序重点项目。'
        : 'Calling `bi_query_projects` within active V3 scope ranked by advance gap.',
      toolName: isZh ? '检索项目与合同台账' : 'Query Projects & Contracts',
      mcpToolKey: 'bi_query_projects',
      mcpArgs: { riskOnly: true, limit: 3 },
      toolSummary: `${top3.length} ${isZh ? '个重点项目' : 'projects'}`,
      toolInput: [`bi_query_projects({ riskOnly: true, limit: 3 })`],
      markdown: isZh
        ? `**当前授权范围内重点垫资风险项目 TOP ${top3.length}：**\n\n${lines || '- 暂无授权项目'}`
        : `**Top ${top3.length} Advance-Funding Risk Projects (Authorized Scope):**\n\n${lines || '- None'}`,
    };
  }

  if (lower.includes('在途') || lower.includes('in-transit') || lower.includes('高风险')) {
    const arRows = filterRecords(
      { departmentKey: effectiveDept, direction: 'in_transit' },
      { role: s.role, dataset: scopedDataset },
    ).sort((a, b) => b.amountCny - a.amountCny);
    const totalAr = arRows.reduce((sum, r) => sum + r.amountCny, 0);
    const topLines = arRows
      .slice(0, 5)
      .map(
        (r) =>
          `- **${r.date}** · ${s.maskProject(r.projectName)}（${r.city ?? ''}）：**${s.formatCompactCurrency(r.amountCny)}**`,
      )
      .join('\n');
    return {
      reasoning: isZh
        ? '调用 `bi_query_collections` 盘点当前 V3 授权范围内的在途待收回款。'
        : 'Calling `bi_query_collections` for V3-authorized in-transit receivables.',
      toolName: isZh ? '检索回款与在途应收' : 'Query Collections & AR',
      mcpToolKey: 'bi_query_collections',
      mcpArgs: { direction: 'in_transit', limit: 5 },
      toolSummary: `${arRows.length} ${isZh ? '笔' : 'items'}`,
      toolInput: [`bi_query_collections({ direction: "in_transit", limit: 5 })`],
      markdown: isZh
        ? `**「${deptLabel}」在途应收汇总：** 共 **${arRows.length} 笔**，合计 **${s.formatCompactCurrency(totalAr)}**。\n\n${topLines || '- 暂无在途记录'}`
        : `**${deptLabel} In-Transit AR:** **${arRows.length} items** totaling **${s.formatCompactCurrency(totalAr)}**.\n\n${topLines || '- None'}`,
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
      ? `调用 \`bi_get_dashboard_summary\` 汇总「${deptLabel}」在当前 V3 权限下的年度经营指标。`
      : `Calling \`bi_get_dashboard_summary\` for ${deptLabel} YTD operating metrics under active V3 scope.`,
    toolName: isZh ? '获取经营驾驶舱汇总' : 'Get Dashboard Summary',
    mcpToolKey: 'bi_get_dashboard_summary',
    mcpArgs: { period: 'year', department: effectiveDept },
    toolSummary: `${series.length} ${isZh ? '期' : 'months'}`,
    toolInput: [`bi_get_dashboard_summary({ period: "year", department: "${effectiveDept}" })`],
    markdown: isZh
      ? `**「${deptLabel}」经营概览（${scopedDataset.meta.latestBusinessDay || '实时'}）：**\n\n- **实际回款**：**${s.formatCompactCurrency(totalIn)}** | **支出占用**：**${s.formatCompactCurrency(totalOut)}** | **运营净现金流**：**${s.formatCompactCurrency(net, { signed: true })}**\n- **前三大支出结构**：${mixSummary || '受当前权限限制未开放支出明细'}\n- **重点垫资项目**：${topRisk.length > 0 ? topRisk.map((p) => `${s.maskProject(p.name)}（${s.formatCompactCurrency(p.advanceGapCny)}）`).join('；') : '暂无'}\n${ams.length > 0 ? `- **授权客户经理**：${ams.length} 位，领先为 **${s.maskName(ams[0]?.name ?? '')}**。\n` : ''}\n你可以直接询问全球项目区域收支、项目垫资风险、用工成本或切换左下角角色验证实时权限隔离。`
      : `**${deptLabel} Operating Summary (as of ${scopedDataset.meta.latestBusinessDay || 'Today'}):**\n\n- **Actual Collection**: **${s.formatCompactCurrency(totalIn)}** | **Spend**: **${s.formatCompactCurrency(totalOut)}** | **Net Cashflow**: **${s.formatCompactCurrency(net, { signed: true })}**\n- **Top Spend Drivers**: ${mixSummary || 'Expenses restricted by active V3 policy'}\n- **Top Advance-Funding Projects**: ${topRisk.length > 0 ? topRisk.map((p) => `${s.maskProject(p.name)} (${s.formatCompactCurrency(p.advanceGapCny)})`).join('; ') : 'None'}\n\nAsk about global project region revenue & spend, project risks, people costs, or switch personas to test real-time V3 permission scoping.`,
  };
}

interface ProxyChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_call_id?: string;
  name?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

interface ProxyChatResponse {
  ok: boolean;
  code?: string;
  needsByok?: boolean;
  message?: ProxyChatMessage;
  model?: string;
  source?: 'server' | 'byok';
}

export function AiAssistantPanel() {
  const {
    route,
    role,
    departmentScope,
    dataset,
    directoryUsers,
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
  const [seedMessages, setSeedMessages] = useState<AiChatMessage[] | undefined>(undefined);
  const [activeChatTitle, setActiveChatTitle] = useState<string | undefined>(undefined);
  const [byokOpen, setByokOpen] = useState(false);
  const [byokConfig, setByokConfig] = useState<ByokSessionConfig>(() => readByokSessionConfig());
  const idleTimerRef = useRef<number | null>(null);
  const sessionIdRef = useRef<string>(`np_ai_${Math.random().toString(36).slice(2, 10)}`);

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
    directoryUsers,
    effectivePermissions,
    allowPeriodExpenseDetail,
    byokConfig,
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
    directoryUsers,
    effectivePermissions,
    allowPeriodExpenseDetail,
    byokConfig,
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
    const session = aiChartSessions.find((item) => item.id === activeAiChartSessionId);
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
  }, [aiChartSyncSeq, activeAiChartSessionId, aiChartSessions, clearIdleTimer, setAiStatus]);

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
        id: 'novapulse-mcp-agent',
        name: locale === 'zh' ? 'NovaPulse 经营助手' : 'NovaPulse AI Assistant',
        mark: ClaudeMark,
        color: 'var(--tone-sky)',
      },
    ],
    [locale],
  );

  const suggestions = useMemo<ChatSuggestion[]>(() => {
    const routePrompts = t.ai.suggestions[route];
    const raw = routePrompts && routePrompts.length > 0 ? routePrompts : t.ai.suggestions.overview;
    const icons: ChatSuggestion['icon'][] = ['activity', 'database', 'timer', 'search'];
    return raw.map((label, idx) => ({
      label,
      prompt: label,
      icon: icons[idx % icons.length],
    }));
  }, [route, t.ai.suggestions]);

  const respond = useCallback<ChatRespond>(
    async function* (messages, { signal }): AsyncIterable<ChatStreamEvent> {
      clearIdleTimer();
      setAiStatus('thinking');

      const snap = stateRef.current;
      const isZh = snap.locale === 'zh';

      const buildSystemPrompt = (): string => {
        const eff = snap.effectivePermissions;
        const today = snap.dataset.meta.latestBusinessDay || new Date().toISOString().slice(0, 10);
        return [
          `You are the NovaPulse BI Executive AI Assistant.`,
          `Today's live business date is ${today}. Respond in ${isZh ? 'Chinese (简体中文)' : 'English'}.`,
          `Active persona userId: ${eff.userId || 'unknown'} (isAdmin=${eff.isAdmin}).`,
          `Always call the provided BI MCP tools to ground numbers and NEVER fabricate data.`,
          `If a tool returns authorized=false or redacted fields due to V3 permissions, clearly explain the V3 permission restriction to the user.`,
          `Keep answers concise, scannable, and formatted with Markdown bullet points.`,
        ].join(' ');
      };

      const callProxy = async (
        conversation: ProxyChatMessage[],
      ): Promise<{ ok: true; data: ProxyChatResponse } | { ok: false; fallbackLocal: boolean; errorMsg?: string }> => {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'x-showcase-session': sessionIdRef.current,
        };
        if (snap.byokConfig.apiKey) {
          headers['x-byok-api-key'] = snap.byokConfig.apiKey;
          if (snap.byokConfig.baseUrl) headers['x-byok-base-url'] = snap.byokConfig.baseUrl;
          if (snap.byokConfig.model) headers['x-byok-model'] = snap.byokConfig.model;
        }
        try {
          const res = await fetch('/api/ai/chat', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              messages: conversation,
              tools: getOpenAiToolDefinitions(),
              temperature: 0.2,
            }),
            signal,
          });
          if (res.status === 404 || res.status === 503) {
            return { ok: false, fallbackLocal: true };
          }
          const json = (await res.json().catch(() => null)) as ProxyChatResponse | null;
          if (!res.ok || !json?.ok) {
            if (json?.needsByok || json?.code === 'AI_NOT_CONFIGURED') {
              return { ok: false, fallbackLocal: true };
            }
            return {
              ok: false,
              fallbackLocal: true,
              errorMsg: (json as { message?: string } | null)?.message,
            };
          }
          return { ok: true, data: json };
        } catch (err) {
          if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
            throw err;
          }
          return { ok: false, fallbackLocal: true };
        }
      };

      try {
        const conversation: ProxyChatMessage[] = [
          { role: 'system', content: buildSystemPrompt() },
          ...messages.slice(-10).map((m) => ({
            role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
            content: m.content,
          })),
        ];

        let finalContent: string | null = null;
        let usedRemoteLlm = false;

        // Try live Vercel proxy / BYOK agentic MCP tool-calling loop (up to 4 rounds)
        for (let round = 0; round < 4; round += 1) {
          const proxyRes = await callProxy(conversation);
          if (!proxyRes.ok) {
            break;
          }
          usedRemoteLlm = true;
          const msg = proxyRes.data.message;
          if (!msg) break;

          const toolCalls = msg.tool_calls;
          if (Array.isArray(toolCalls) && toolCalls.length > 0) {
            conversation.push({
              role: 'assistant',
              content: msg.content ?? null,
              tool_calls: toolCalls,
            });

            for (const tc of toolCalls) {
              const fnName = tc.function?.name ?? 'unknown';
              let parsedArgs: Record<string, unknown> = {};
              try {
                parsedArgs = tc.function?.arguments ? (JSON.parse(tc.function.arguments) as Record<string, unknown>) : {};
              } catch {
                parsedArgs = {};
              }

              const toolSpec = SHOWCASE_MCP_TOOLS.find((t) => t.name === fnName);
              const displayLabel = toolSpec ? (isZh ? toolSpec.labelZh : toolSpec.labelEn) : fnName;
              const chipId = tc.id || `mcp-${Date.now()}-${round}`;

              yield {
                type: 'tool',
                tool: {
                  id: chipId,
                  name: displayLabel,
                  activeName: isZh ? `正在执行 MCP: ${fnName}` : `Running MCP: ${fnName}`,
                  status: 'running',
                  icon: 'database',
                  mark: PostgresqlMark,
                  input: [`${fnName}(${JSON.stringify(parsedArgs)})`],
                },
              };

              // Execute strictly under LIVE current persona's V3 permissions!
              const currentSnap = stateRef.current;
              const toolRes: ShowcaseMcpToolResult = executeShowcaseMcpTool(fnName, parsedArgs, {
                dataset: currentSnap.dataset,
                effectivePermissions: currentSnap.effectivePermissions,
                role: currentSnap.role,
                locale: currentSnap.locale,
                allowPeriodExpenseDetail: currentSnap.allowPeriodExpenseDetail,
                directoryUsers: currentSnap.directoryUsers,
                getDepartmentLabel: currentSnap.getDepartmentLabel,
              });

              yield {
                type: 'tool',
                tool: {
                  id: chipId,
                  name: toolRes.authorized
                    ? displayLabel
                    : `${displayLabel} (${isZh ? 'V3 拦截' : 'V3 Denied'})`,
                  status: toolRes.authorized ? 'done' : 'error',
                  summary: toolRes.authorized
                    ? `${toolRes.rowCount} ${isZh ? '条 · ' : 'rows · '}${toolRes.scopeNote}`
                    : (toolRes.deniedReason ?? 'PERMISSION_DENIED'),
                  icon: 'database',
                  mark: PostgresqlMark,
                  input: [`${fnName}(${JSON.stringify(parsedArgs)})`],
                },
              };

              conversation.push({
                role: 'tool',
                tool_call_id: tc.id,
                name: fnName,
                content: JSON.stringify(toolRes),
              });
            }
            continue;
          }

          finalContent = msg.content ?? '';
          break;
        }

        if (usedRemoteLlm && finalContent) {
          setAiStatus('writing');
          const text = stateRef.current.maskText(finalContent);
          const chunkSize = 32;
          for (let i = 0; i < text.length; i += chunkSize) {
            yield { type: 'text', delta: text.slice(i, i + chunkSize) };
            await sleep(14, signal);
          }
        } else {
          // Seamless In-Browser V3-Enforced MCP Tool Runner fallback when server AI env & BYOK are unset
          const lastUser = [...messages].reverse().find((m) => m.role === 'user');
          const prompt = lastUser?.content ?? '';
          const answer = buildAiGroundedAnswer(prompt, stateRef.current);

          yield { type: 'reasoning', delta: answer.reasoning };
          await sleep(120, signal);
          yield { type: 'reasoning-end', seconds: 1 };

          const toolId = `bi-mcp-${Date.now()}`;
          yield {
            type: 'tool',
            tool: {
              id: toolId,
              name: answer.toolName,
              activeName: isZh
                ? `正在执行浏览器 MCP 工具 (${answer.mcpToolKey})`
                : `Running in-browser MCP (${answer.mcpToolKey})`,
              status: 'running',
              icon: 'database',
              mark: PostgresqlMark,
              input: answer.toolInput,
            },
          };
          await sleep(120, signal);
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
          const chunkSize = 28;
          for (let i = 0; i < text.length; i += chunkSize) {
            yield { type: 'text', delta: text.slice(i, i + chunkSize) };
            await sleep(14, signal);
          }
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
    [clearIdleTimer, setAiStatus],
  );

  const hasByok = Boolean(byokConfig.apiKey);

  return (
    <div className={styles.panel}>
      <div className={styles.topBar}>
        <div className={styles.topLeft}>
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
          <span className={styles.topTitle} data-testid="ai-panel-title">
            {locale === 'zh' ? 'AI 经营助手' : 'AI Assistant'}
          </span>
        </div>

        <div className={styles.topActions}>
          <Popover open={byokOpen} onOpenChange={setByokOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={styles.iconBtn}
                data-active={hasByok ? 'true' : undefined}
                data-testid="ai-byok-trigger"
                aria-label={locale === 'zh' ? '配置会话级 BYOK API Key' : 'Configure session BYOK API key'}
                title={locale === 'zh' ? 'BYOK 会话密钥设置（仅存 sessionStorage）' : 'Session BYOK Key (sessionStorage only)'}
              >
                <KeyRound size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent side="bottom" align="end" sideOffset={8} className={styles.byokPopover}>
              <div className={styles.byokHeader}>
                <span className={styles.byokTitle}>
                  {locale === 'zh' ? 'BYOK 模型配置（仅当前标签页有效）' : 'Session BYOK Settings'}
                </span>
                <span className={styles.byokHint}>sessionStorage</span>
              </div>
              <p className={styles.byokNote}>
                {locale === 'zh'
                  ? '仅保存在浏览器 sessionStorage，关闭标签页自动清除，绝不写入 localStorage 或 Git。未配置时自动使用内置数据分析引擎。'
                  : 'Stored strictly in browser sessionStorage (cleared when tab closes, never written to localStorage). Uses the built-in analytics engine when unconfigured.'}
              </p>
              <label className={styles.byokField}>
                <span>API Key</span>
                <input
                  type="password"
                  autoComplete="off"
                  placeholder="sk-..."
                  value={byokConfig.apiKey}
                  onChange={(e) => {
                    const next = { ...byokConfig, apiKey: e.target.value };
                    setByokConfig(next);
                    writeByokSessionConfig(next);
                  }}
                />
              </label>
              <label className={styles.byokField}>
                <span>{locale === 'zh' ? '接口地址 (可选 HTTPS)' : 'Base URL (optional HTTPS)'}</span>
                <input
                  type="url"
                  autoComplete="off"
                  placeholder="https://api.deepseek.com/v1"
                  value={byokConfig.baseUrl}
                  onChange={(e) => {
                    const next = { ...byokConfig, baseUrl: e.target.value };
                    setByokConfig(next);
                    writeByokSessionConfig(next);
                  }}
                />
              </label>
              <label className={styles.byokField}>
                <span>{locale === 'zh' ? '模型名称 (可选)' : 'Model (optional)'}</span>
                <input
                  type="text"
                  autoComplete="off"
                  placeholder="deepseek-chat"
                  value={byokConfig.model}
                  onChange={(e) => {
                    const next = { ...byokConfig, model: e.target.value };
                    setByokConfig(next);
                    writeByokSessionConfig(next);
                  }}
                />
              </label>
              {hasByok && (
                <button
                  type="button"
                  className={styles.byokClearBtn}
                  onClick={() => {
                    const cleared = { apiKey: '', baseUrl: '', model: '' };
                    setByokConfig(cleared);
                    writeByokSessionConfig(cleared);
                  }}
                >
                  {locale === 'zh' ? '清除会话密钥' : 'Clear session key'}
                </button>
              )}
            </PopoverContent>
          </Popover>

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
          defaultModel="novapulse-mcp-agent"
          respond={respond}
          initialMessages={seedMessages}
          title={activeChatTitle}
          history={chartHistory}
          suggestions={suggestions}
          greeting={
            locale === 'zh'
              ? `当前位于「${t.nav[route]}」，想了解哪项经营指标或明细？`
              : `You're on ${t.nav[route]}. What would you like to explore?`
          }
          placeholder={locale === 'zh' ? '输入经营指标、项目区域或明细问题…' : 'Ask about KPIs, project regions, or details…'}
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
