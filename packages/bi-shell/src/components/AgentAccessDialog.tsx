import { Database, MessageSquareText, ShieldCheck } from 'lucide-react';
import type { Locale } from '@local-bi/contracts';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { CopyButton } from '@local-bi/ui-kit/arc/copy-button/copy-button.tsx';
import { Dialog, DialogContent } from '@local-bi/ui-kit/arc/dialog/dialog.tsx';
import styles from './AgentAccessDialog.module.css';

export function resolveAgentOrigin(explicitOrigin?: string): string {
  const candidate =
    explicitOrigin?.trim() ||
    (typeof window !== 'undefined' &&
    window.location?.origin &&
    window.location.origin !== 'null'
      ? window.location.origin
      : '');
  if (candidate) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      return 'https://app.example.com';
    }
  }
  return 'https://app.example.com';
}

export function buildAgentAccessPrompt(origin: string, locale: Locale): string {
  const normalized = resolveAgentOrigin(origin);
  const guideUrl = `${normalized}/agent-guide/mcp.md`;
  return locale === 'zh'
    ? `请阅读 ${guideUrl} ，按文档步骤帮我完成连接与授权，之后即可通过它帮我查询和分析数据。`
    : `Please read ${guideUrl} and follow the steps to connect and authorize access so you can help me query and analyze data.`;
}

export interface AgentAccessDialogValueItem {
  readonly title: string;
  readonly desc: string;
}

export interface AgentAccessDialogCopy {
  readonly title: string;
  readonly heroTitle: string;
  readonly heroLead: string;
  readonly values: readonly AgentAccessDialogValueItem[];
  readonly promptInstruction: string;
  readonly copyPrompt: string;
  readonly copied: string;
}

const AGENT_VALUE_ICONS = [MessageSquareText, Database, ShieldCheck] as const;

function buildDefaultCopy(locale: Locale, brandName: string): AgentAccessDialogCopy {
  if (locale === 'zh') {
    return {
      title: `通过 AI 助手接入 ${brandName}`,
      heroTitle: `让你的 AI 助手直接读懂 ${brandName} 工作台数据`,
      heroLead: '通过标准 MCP 协议安全接入当前工作台，无需手工导出，随时提问与分析。',
      values: [
        {
          title: '自然语言直接查询',
          desc: '用日常语言发起数据检索、汇总对比与明细核查，实时获取结构化结果。',
        },
        {
          title: '与工作台同源口径',
          desc: '直接复用服务端受控接口与指标定义，保持口径完全一致。',
        },
        {
          title: '本人权限与可控授权',
          desc: '默认仅授予只读权限（mcp:read），所有设备会话均可随时在设置中吊销。',
        },
      ],
      promptInstruction: '复制下面这句话发给你的 Agent 即可自动接入',
      copyPrompt: '复制接入提示词',
      copied: '已复制',
    };
  }
  return {
    title: `Connect your Agent to ${brandName}`,
    heroTitle: `Let your AI assistant work with ${brandName} directly`,
    heroLead: 'Connect securely over standard MCP with your own session permissions—no manual exports.',
    values: [
      {
        title: 'Ask in plain language',
        desc: 'Query metrics, compare segments, and inspect details directly from your AI assistant.',
      },
      {
        title: 'Consistent workspace semantics',
        desc: 'Backed by the same controlled server endpoints and domain definitions as the web UI.',
      },
      {
        title: 'Your permissions, revocable anytime',
        desc: 'Defaults to read-only (mcp:read) with instant device revocation from Account settings.',
      },
    ],
    promptInstruction: 'Copy and send this sentence to your Agent to connect automatically',
    copyPrompt: 'Copy prompt',
    copied: 'Copied',
  };
}

export interface AgentAccessDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (next: boolean) => void;
  readonly locale: Locale;
  readonly origin?: string;
  readonly brandName?: string;
  readonly supportsWriteScope?: boolean;
  readonly copy?: AgentAccessDialogCopy;
}

export function AgentAccessDialog({
  open,
  onOpenChange,
  locale,
  origin,
  brandName = 'Workspace',
  supportsWriteScope = true,
  copy,
}: AgentAccessDialogProps) {
  const resolvedCopy = copy ?? buildDefaultCopy(locale, brandName);
  const promptText = buildAgentAccessPrompt(resolveAgentOrigin(origin), locale);
  const isZh = locale === 'zh';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={resolvedCopy.title} className={styles.agentDialog}>
        <div className={styles.agentDialogBody}>
          <div className={styles.agentHero}>
            <h3 className={styles.agentHeroTitle}>{resolvedCopy.heroTitle}</h3>
            <p className={styles.agentHeroLead}>{resolvedCopy.heroLead}</p>
          </div>

          <ul className={styles.agentValueList} data-testid="agent-value-list">
            {resolvedCopy.values.map((item, idx) => {
              const Icon = AGENT_VALUE_ICONS[idx % AGENT_VALUE_ICONS.length]!;
              return (
                <li
                  key={item.title}
                  className={styles.agentValueItem}
                  data-testid="agent-value-item"
                >
                  <span className={styles.agentValueIcon} aria-hidden="true">
                    <Icon size={15} strokeWidth={1.75} />
                  </span>
                  <div className={styles.agentValueCopy}>
                    <p className={styles.agentValueTitle}>{item.title}</p>
                    <p className={styles.agentValueDesc}>{item.desc}</p>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className={styles.agentConnectSection}>
            <p className={styles.agentReminder}>{resolvedCopy.promptInstruction}</p>
            <div className={styles.agentPromptBox} data-agent-prompt="">
              <div className={styles.agentPromptCopyWrap}>
                <CopyButton
                  iconOnly
                  variant="plain"
                  value={promptText}
                  label={resolvedCopy.copyPrompt}
                  copiedLabel={resolvedCopy.copied}
                  className={styles.agentPromptCopyBtn}
                  data-testid="agent-prompt-copy-btn"
                />
              </div>
              <p className={styles.agentPromptText}>{promptText}</p>
            </div>

            <div className={styles.scopeNotes} data-testid="agent-scope-notes">
              <div className={styles.scopeNotesHeader}>
                <Badge size="sm" tone="info">
                  mcp:read
                </Badge>
                {supportsWriteScope && (
                  <Badge size="sm" tone="warning">
                    mcp:write (--allow-write)
                  </Badge>
                )}
              </div>
              <p className={styles.scopeNoteLine}>
                {isZh ? (
                  <>
                    默认授权范围为只读 <span className={styles.inlineCode}>mcp:read</span>。
                    {supportsWriteScope ? (
                      <>
                        如需受控写入能力，需在客户端显式开启{' '}
                        <span className={styles.inlineCode}>--allow-write</span> 并在设备授权页单独确认{' '}
                        <span className={styles.inlineCode}>mcp:write</span> 权限。
                      </>
                    ) : null}
                  </>
                ) : (
                  <>
                    Default authorization scope is read-only{' '}
                    <span className={styles.inlineCode}>mcp:read</span>.
                    {supportsWriteScope ? (
                      <>
                        {' '}
                        Controlled write tools are opt-in via{' '}
                        <span className={styles.inlineCode}>--allow-write</span> and require
                        explicit <span className={styles.inlineCode}>mcp:write</span> approval on
                        the device verification page.
                      </>
                    ) : null}
                  </>
                )}
              </p>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
