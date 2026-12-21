export type RoutineFrequency = "hourly" | "daily" | "weekdays" | "weekly";
export type AgentRoutinesLocale = "zh" | "en";

export interface RoutineSchedule {
  frequency: RoutineFrequency;
  time: string;
  day?: number;
}

export type BuiltinConnectorId =
  | "linear"
  | "slack"
  | "github"
  | "sentry"
  | "google-calendar"
  | "notion";
export type ConnectorId = BuiltinConnectorId | (string & {});

export type BuiltinRoutineModelId =
  | "claude-opus-5-5"
  | "claude-sonnet-5-5"
  | "claude-haiku-5-5"
  | "gpt-6-luna"
  | "gemini-3-8-flash"
  | "auto";
export type RoutineModelId = BuiltinRoutineModelId | (string & {});

export type RunStatus = "success" | "failed" | "skipped";

export interface RoutineRun {
  id: string;
  status: RunStatus;
  at: number | string | Date;
  durationMs?: number;
  summary: string;
  report?: string;
  aiMode?: "llm" | "structured_fallback";
  model?: string | null;
  error?: string | null;
}

export interface Routine {
  id: string;
  name: string;
  instruction: string;
  schedule: RoutineSchedule;
  sources: ConnectorId[];
  destination: string;
  model: RoutineModelId;
  enabled: boolean;
  history: RoutineRun[];
  report?: string;
  steps?: string[];
  accent?: 1 | 2 | 3 | 4;
}

export interface RoutineSourceOption {
  id: string;
  name: string;
  keywords?: readonly string[];
}

export interface RoutineModelOption {
  id: string;
  name: string;
  short: string;
  provider?: "anthropic" | "openai" | "google" | "generic";
}

export interface RoutineDestinationOption {
  id: string;
  label: string;
}

export interface AgentRoutinesLabels {
  title: string;
  subtitleActive: (enabled: number, total: number) => string;
  subtitleEmpty: string;
  newRoutine: string;
  runNow: string;
  stop: string;
  running: string;
  starting: string;
  paused: string;
  nextRunSoon: string;
  nextRunIn: (countdown: string) => string;
  lastRun: (timeText: string) => string;
  noRunsYet: string;
  latestRun: string;
  historicalRun: string;
  backToLatest: string;
  stepOf: (current: number, total: number) => string;
  instructions: string;
  schedule: string;
  edit: string;
  saveChanges: string;
  deleteRoutine: string;
  cancel: string;
  addRoutine: string;
  composerLabel: string;
  composerPlaceholder: string;
  composerNameLabel: string;
  composerNamePlaceholder: string;
  composerRunsWord: string;
  composerReadsWord: string;
  composerPostsWord: string;
  composerModelWord: string;
  chooseSources: string;
  whenLabel: string;
  sourcesLabel: string;
  destinationLabel: string;
  modelLabel: string;
  frequencyLabel: string;
  dayLabel: string;
  timeLabel: string;
  minuteLabel: string;
  cronLabel: string;
  parsingNote: string;
  noSourcesNote: string;
  parsedNote: string;
  idleNotePrefix: string;
  useExample: string;
  emptyTitle: string;
  emptyText: string;
  emptyRunNote: string;
  failedTitle: string;
  failedStepTitle: (step: string) => string;
  failedRetryHint: string;
  postedToPrefix: string;
  nothingPosted: string;
  directMessageSent: string;
  statusLabels: Record<RunStatus, string>;
  frequencyLabels: Record<RoutineFrequency, string>;
  dayNames: readonly string[];
  dayShort: readonly string[];
  monthShort: readonly string[];
  todayWord: string;
  yesterdayWord: string;
  defaultSteps: (destination: string) => string[];
  sentenceExamples: readonly string[];
}

export const DEFAULT_LABELS_EN: AgentRoutinesLabels = {
  title: "Routines",
  subtitleActive: (enabled, total) => `${enabled} of ${total} on schedule`,
  subtitleEmpty: "Agents that run on a schedule",
  newRoutine: "New routine",
  runNow: "Run now",
  stop: "Stop",
  running: "Running",
  starting: "Starting",
  paused: "Paused",
  nextRunSoon: "Next run soon",
  nextRunIn: (countdown) => `Next run in ${countdown}`,
  lastRun: (timeText) => `Last run ${timeText}`,
  noRunsYet: "No runs yet",
  latestRun: "Latest run",
  historicalRun: "Historical run",
  backToLatest: "Latest",
  stepOf: (current, total) => `Step ${current} of ${total}`,
  instructions: "Instructions",
  schedule: "Schedule",
  edit: "Edit",
  saveChanges: "Save changes",
  deleteRoutine: "Delete",
  cancel: "Cancel",
  addRoutine: "Add routine",
  composerLabel: "Describe the routine in a sentence",
  composerPlaceholder: "Every Friday at 16:00, summarize key metrics to workspace",
  composerNameLabel: "Routine name",
  composerNamePlaceholder: "Weekly executive digest",
  composerRunsWord: "Runs",
  composerReadsWord: "reads",
  composerPostsWord: "delivers to",
  composerModelWord: "with",
  chooseSources: "Choose sources",
  whenLabel: "When",
  sourcesLabel: "Sources",
  destinationLabel: "Destination",
  modelLabel: "Model",
  frequencyLabel: "Frequency",
  dayLabel: "Day",
  timeLabel: "Time",
  minuteLabel: "Minute past the hour",
  cronLabel: "Cron",
  parsingNote: "Reading your sentence",
  noSourcesNote: "Pick at least one source to read from.",
  parsedNote: "Parsed locally. Click any chip to refine before saving.",
  idleNotePrefix: "Describe when it runs, what data it reads, and where it delivers.",
  useExample: "Use example",
  emptyTitle: "No routines yet",
  emptyText: "A routine runs an analytical agent on a schedule and archives each snapshot and summary.",
  emptyRunNote: "No runs yet. Click Run now to capture a fresh snapshot and report.",
  failedTitle: "The last run failed",
  failedStepTitle: (step) => `Failed while ${step.charAt(0).toLowerCase()}${step.slice(1)}`,
  failedRetryHint: "Run it again after resolving the issue.",
  postedToPrefix: "Delivered to",
  nothingPosted: "Nothing delivered",
  directMessageSent: "Sent as a direct message",
  statusLabels: { success: "Succeeded", failed: "Failed", skipped: "Skipped" },
  frequencyLabels: { hourly: "Hourly", daily: "Daily", weekdays: "Weekdays", weekly: "Weekly" },
  dayNames: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  dayShort: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  monthShort: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  todayWord: "Today",
  yesterdayWord: "Yesterday",
  defaultSteps: (destination) => [
    "Capturing data snapshot",
    "Applying access scope",
    "Synthesizing report",
    `Archiving to ${destination}`,
  ],
  sentenceExamples: [
    "Every Friday at 16:00, summarize weekly metrics to workspace",
    "Weekdays at 09:00, generate morning executive briefing",
  ],
};

export const DEFAULT_LABELS_ZH: AgentRoutinesLabels = {
  title: "定时报告任务",
  subtitleActive: (enabled, total) => `${enabled} / ${total} 项任务已启用定时调度`,
  subtitleEmpty: "按计划自动采集快照并生成分析报告",
  newRoutine: "新建任务",
  runNow: "立即运行",
  stop: "停止",
  running: "运行中",
  starting: "正在启动",
  paused: "已暂停",
  nextRunSoon: "即将运行",
  nextRunIn: (countdown) => `下次运行 ${countdown}`,
  lastRun: (timeText) => `上次运行 ${timeText}`,
  noRunsYet: "暂无运行记录",
  latestRun: "最近一次运行",
  historicalRun: "历史运行记录",
  backToLatest: "返回最新",
  stepOf: (current, total) => `第 ${current} / ${total} 步`,
  instructions: "分析指令",
  schedule: "调度计划",
  edit: "编辑配置",
  saveChanges: "保存修改",
  deleteRoutine: "删除任务",
  cancel: "取消",
  addRoutine: "创建任务",
  composerLabel: "用一句话描述报告任务目标",
  composerPlaceholder: "例如：每个工作日 09:00 汇总最新业务快照并生成经营分析报告",
  composerNameLabel: "任务名称",
  composerNamePlaceholder: "输入报告任务名称",
  composerRunsWord: "计划",
  composerReadsWord: "读取",
  composerPostsWord: "归档至",
  composerModelWord: "模型",
  chooseSources: "选择数据源",
  whenLabel: "选择时间",
  sourcesLabel: "数据源",
  destinationLabel: "输出目标",
  modelLabel: "分析模型",
  frequencyLabel: "频率",
  dayLabel: "星期",
  timeLabel: "时间",
  minuteLabel: "整点分钟",
  cronLabel: "Cron 表达式",
  parsingNote: "正在解析任务描述",
  noSourcesNote: "请至少选择一个数据源。",
  parsedNote: "已解析配置，可点击下方标签微调后创建。",
  idleNotePrefix: "描述运行频率、关注的数据源与分析重点。",
  useExample: "填入示例",
  emptyTitle: "暂无报告任务",
  emptyText: "创建一个定时任务，按计划采集实时数据快照并沉淀历史报告。",
  emptyRunNote: "尚未执行过运行，点击「立即运行」立即采集实时快照并生成报告。",
  failedTitle: "上次运行失败",
  failedStepTitle: (step) => `在「${step}」阶段执行失败`,
  failedRetryHint: "排查原因后可重新点击立即运行。",
  postedToPrefix: "已归档至",
  nothingPosted: "本次无输出",
  directMessageSent: "已发送私信通知",
  statusLabels: { success: "成功", failed: "失败", skipped: "已跳过" },
  frequencyLabels: { hourly: "每小时", daily: "每天", weekdays: "工作日", weekly: "每周" },
  dayNames: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"],
  dayShort: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"],
  monthShort: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
  todayWord: "今天",
  yesterdayWord: "昨天",
  defaultSteps: (destination) => [
    "读取授权湖仓快照",
    "校验行级权限范围",
    "生成结构化与 AI 分析",
    `归档至 ${destination}`,
  ],
  sentenceExamples: [
    "每个工作日 09:00 汇总最新核心经营指标与异常波动",
    "每周五 16:00 生成部门对比与项目进度周报",
  ],
};

export function resolveLabels(
  locale: AgentRoutinesLocale = "en",
  overrides?: Partial<AgentRoutinesLabels>,
  options?: { aiEnabled?: boolean },
): AgentRoutinesLabels {
  const base = locale === "zh" ? DEFAULT_LABELS_ZH : DEFAULT_LABELS_EN;
  const noAiPatch: Partial<AgentRoutinesLabels> =
    options?.aiEnabled === false
      ? locale === "zh"
        ? {
            defaultSteps: (destination) => [
              "读取授权湖仓快照",
              "校验行级权限范围",
              "生成结构化分析摘要",
              `归档至 ${destination}`,
            ],
          }
        : {
            subtitleEmpty: "Scheduled report routines",
            emptyText:
              "A routine runs on a schedule and archives each structured snapshot and summary.",
          }
      : {};
  return { ...base, ...noAiPatch, ...overrides };
}

export function accentOf(routine: Pick<Routine, "id" | "accent">): 1 | 2 | 3 | 4 {
  if (routine.accent) return routine.accent;
  let hash = 0;
  for (const char of routine.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return ((hash % 4) + 1) as 1 | 2 | 3 | 4;
}

export interface RoutineRunResult {
  run: RoutineRun;
  report?: string;
}

export const connectors: Record<BuiltinConnectorId, { name: string }> = {
  linear: { name: "Linear" },
  slack: { name: "Slack" },
  github: { name: "GitHub" },
  sentry: { name: "Sentry" },
  "google-calendar": { name: "Google Calendar" },
  notion: { name: "Notion" },
};
export const connectorOrder: BuiltinConnectorId[] = [
  "linear",
  "github",
  "sentry",
  "google-calendar",
  "notion",
  "slack",
];

export const models: Record<
  BuiltinRoutineModelId,
  { name: string; short: string; provider: "anthropic" | "openai" | "google" | "generic" }
> = {
  auto: { name: "Auto (Server Default)", short: "Auto", provider: "generic" },
  "claude-opus-5-5": { name: "Claude Opus 5.5", short: "Opus 5.5", provider: "anthropic" },
  "claude-sonnet-5-5": { name: "Claude Sonnet 5.5", short: "Sonnet 5.5", provider: "anthropic" },
  "claude-haiku-5-5": { name: "Claude Haiku 5.5", short: "Haiku 5.5", provider: "anthropic" },
  "gpt-6-luna": { name: "GPT-6 Luna", short: "GPT-6 Luna", provider: "openai" },
  "gemini-3-8-flash": { name: "Gemini 3.8 Flash", short: "Gemini 3.8 Flash", provider: "google" },
};
export const modelOrder: BuiltinRoutineModelId[] = [
  "auto",
  "claude-sonnet-5-5",
  "claude-opus-5-5",
  "claude-haiku-5-5",
  "gpt-6-luna",
  "gemini-3-8-flash",
];

export const destinationOptions = [
  "#triage",
  "#eng",
  "#incidents",
  "#product",
  "#releases",
  "Direct message",
];

export function resolveSourceLabel(
  id: string,
  sourceCatalog?: readonly RoutineSourceOption[],
): string {
  const custom = sourceCatalog?.find((item) => item.id === id);
  if (custom) return custom.name;
  if (Object.hasOwn(connectors, id)) {
    return connectors[id as BuiltinConnectorId].name;
  }
  return id;
}

export function resolveModelMeta(
  id: string,
  modelOptions?: readonly RoutineModelOption[],
): RoutineModelOption {
  const custom = modelOptions?.find((item) => item.id === id);
  if (custom) return custom;
  if (Object.hasOwn(models, id)) {
    const builtIn = models[id as BuiltinRoutineModelId];
    return { id, name: builtIn.name, short: builtIn.short, provider: builtIn.provider };
  }
  const lower = id.toLowerCase();
  const provider = lower.includes("claude")
    ? "anthropic"
    : lower.includes("gemini")
      ? "google"
      : lower.includes("gpt") || lower.includes("o1") || lower.includes("o3")
        ? "openai"
        : "generic";
  return { id, name: id, short: id, provider };
}

export function resolveDestinationLabel(
  destination: string,
  destinationCatalog?: readonly RoutineDestinationOption[],
): string {
  const custom = destinationCatalog?.find((item) => item.id === destination);
  return custom ? custom.label : destination;
}

export function splitTime(time: string) {
  const [h = "9", m = "0"] = time.split(":");
  const hours = Math.min(23, Math.max(0, Number.parseInt(h, 10) || 0));
  const minutes = Math.min(59, Math.max(0, Number.parseInt(m, 10) || 0));
  return { hours, minutes };
}
const pad = (value: number) => String(value).padStart(2, "0");
export const clockText = (hours: number, minutes: number) => `${hours}:${pad(minutes)}`;
export const timeValue = (hours: number, minutes: number) => `${pad(hours)}:${pad(minutes)}`;

export function describeSchedule(
  schedule: RoutineSchedule,
  locale: AgentRoutinesLocale = "en",
  labels?: AgentRoutinesLabels,
) {
  const l = labels ?? resolveLabels(locale);
  const { hours, minutes } = splitTime(schedule.time);
  const clock = timeValue(hours, minutes);
  if (locale === "zh") {
    switch (schedule.frequency) {
      case "hourly":
        return `每小时 :${pad(minutes)}`;
      case "daily":
        return `每天 ${clock}`;
      case "weekdays":
        return `工作日 ${clock}`;
      case "weekly":
        return `每${l.dayNames[schedule.day ?? 1] ?? "周一"} ${clock}`;
    }
  }
  switch (schedule.frequency) {
    case "hourly":
      return `Every hour at :${pad(minutes)}`;
    case "daily":
      return `Daily at ${clockText(hours, minutes)}`;
    case "weekdays":
      return `Weekdays at ${clockText(hours, minutes)}`;
    case "weekly":
      return `${l.dayNames[schedule.day ?? 1] ?? "Monday"}s at ${clockText(hours, minutes)}`;
  }
}

export function cronFor(schedule: RoutineSchedule) {
  const { hours, minutes } = splitTime(schedule.time);
  switch (schedule.frequency) {
    case "hourly":
      return `${minutes} * * * *`;
    case "daily":
      return `${minutes} ${hours} * * *`;
    case "weekdays":
      return `${minutes} ${hours} * * 1-5`;
    case "weekly":
      return `${minutes} ${hours} * * ${schedule.day ?? 1}`;
  }
}

function matches(schedule: RoutineSchedule, date: Date) {
  const day = date.getDay();
  if (schedule.frequency === "weekdays") return day >= 1 && day <= 5;
  if (schedule.frequency === "weekly") return day === (schedule.day ?? 1);
  return true;
}

export function nextRunAfter(schedule: RoutineSchedule, from: number) {
  const { hours, minutes } = splitTime(schedule.time);
  const start = new Date(from);
  if (schedule.frequency === "hourly") {
    const next = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate(),
      start.getHours(),
      minutes,
      0,
      0,
    );
    if (next.getTime() <= from) next.setHours(next.getHours() + 1);
    return next.getTime();
  }
  for (let offset = 0; offset < 9; offset += 1) {
    const candidate = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() + offset,
      hours,
      minutes,
      0,
      0,
    );
    if (candidate.getTime() > from && matches(schedule, candidate)) return candidate.getTime();
  }
  return from + 86_400_000;
}

export function countdownText(ms: number, locale: AgentRoutinesLocale = "en") {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (locale === "zh") {
    if (days > 0) return `${days} 天 ${hours} 小时`;
    if (hours > 0) return `${hours} 小时 ${minutes} 分`;
    if (minutes > 0) return `${minutes} 分 ${pad(seconds)} 秒`;
    return `${seconds} 秒`;
  }
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min ${pad(seconds)} s`;
  return `${seconds} s`;
}

export const toTime = (value: number | string | Date) =>
  value instanceof Date
    ? value.getTime()
    : typeof value === "number"
      ? value
      : new Date(value).getTime();

export function runTimeText(
  at: number | string | Date,
  now: number,
  locale: AgentRoutinesLocale = "en",
  labels?: AgentRoutinesLabels,
) {
  const l = labels ?? resolveLabels(locale);
  const date = new Date(toTime(at));
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const time = timeValue(date.getHours(), date.getMinutes());
  if (date.getTime() >= startOfToday) return `${l.todayWord} ${time}`;
  if (date.getTime() >= startOfToday - 86_400_000) return `${l.yesterdayWord} ${time}`;
  if (locale === "zh") {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
  }
  return `${l.dayShort[date.getDay()]} ${date.getDate()} ${l.monthShort[date.getMonth()]}, ${time}`;
}

export function durationText(ms?: number, locale: AgentRoutinesLocale = "en") {
  if (ms == null) return "";
  if (ms < 1000) return locale === "zh" ? `${Math.max(1, Math.round(ms))} ms` : `${Math.max(1, Math.round(ms))} ms`;
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (locale === "zh") {
    return seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${pad(seconds % 60)} 秒` : `${seconds} 秒`;
  }
  return seconds >= 60 ? `${Math.floor(seconds / 60)} min ${pad(seconds % 60)} s` : `${seconds} s`;
}

export const statusLabel: Record<RunStatus, string> = DEFAULT_LABELS_EN.statusLabels;

export interface ParsedRoutine {
  name: string;
  schedule: RoutineSchedule;
  sources: ConnectorId[];
  destination: string;
  found: {
    name: string | null;
    schedule: string | null;
    sources: string | null;
    destination: string | null;
  };
}

const defaultSourceWords: [BuiltinConnectorId, RegExp][] = [
  ["github", /\b(github|pull requests?|prs?|commits?|repos?|releases?|merged)\b/i],
  ["linear", /\b(linear|issues?|tickets?|backlog|bugs?|sprint|cycle)\b/i],
  ["sentry", /\b(sentry|errors?|crash(?:es)?|exceptions?|incidents?|spikes?)\b/i],
  ["google-calendar", /\b(calendar|meetings?|events?|agenda|schedule for the day)\b/i],
  ["notion", /\b(notion|docs?|wiki|notes|specs?)\b/i],
];

const enDayNames = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const zhDayChars: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

function readTime(sentence: string): { hours: number; minutes: number; words: string } | null {
  const clock = sentence.match(/(?:at\s+)?(\d{1,2})[:：.](\d{2})\s*(am|pm)?/i);
  if (clock) {
    let hours = Number(clock[1]);
    const meridiem = clock[3]?.toLowerCase();
    if (meridiem === "pm" && hours < 12) hours += 12;
    if (meridiem === "am" && hours === 12) hours = 0;
    if (hours <= 23) return { hours, minutes: Math.min(59, Number(clock[2])), words: clock[0].trim() };
  }
  const zhHour = sentence.match(/(上午|早上|下午|晚上)?(\d{1,2})点(?:(\d{1,2})分?)?/);
  if (zhHour) {
    let hours = Number(zhHour[2]);
    if ((zhHour[1] === "下午" || zhHour[1] === "晚上") && hours < 12) hours += 12;
    const minutes = zhHour[3] ? Math.min(59, Number(zhHour[3])) : 0;
    if (hours <= 23) return { hours, minutes, words: zhHour[0] };
  }
  const short = sentence.match(/\b(?:at\s+)?(\d{1,2})\s*(am|pm)\b/i);
  if (short) {
    let hours = Number(short[1]) % 12;
    if (short[2].toLowerCase() === "pm") hours += 12;
    return { hours, minutes: 0, words: short[0].trim() };
  }
  const word = sentence.match(/\b(noon|midnight|morning|evening|end of (?:the )?day)\b/i);
  if (word) {
    const key = word[1].toLowerCase();
    const hours =
      key === "noon" ? 12 : key === "midnight" ? 0 : key === "morning" ? 9 : key === "evening" ? 18 : 17;
    return { hours, minutes: 0, words: word[0] };
  }
  return null;
}

function nameFrom(sentence: string, locale: AgentRoutinesLocale): string | null {
  const cleaned = sentence
    .replace(/^[^,，]*\b(every|each|daily|hourly|weekdays?|on \w+days?)\b[^,，]*[,，]\s*/i, "")
    .replace(/^(?:每小时|每天|每日|每个?工作日|每周[一二三四五六日天]?)\s*(?:\d{1,2}[:：]\d{2}|\d{1,2}点\d{0,2}分?)?[,，\s]*/i, "")
    .replace(/\b(every|each)\s+(hour|day|morning|evening|weekday|workday|week|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/gi, "")
    .replace(/\b(hourly|daily|nightly|on weekdays)\b/gi, "")
    .replace(/\bat\s+(\d{1,2}([:.]\d{2})?\s*(am|pm)?|noon|midnight)\b/gi, "")
    .replace(/[,.，。]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  if (locale === "zh" || /[\u4e00-\u9fff]/.test(cleaned)) {
    return cleaned.slice(0, 24);
  }
  const words = cleaned.split(" ").filter(Boolean).slice(0, 5);
  if (!words.length) return null;
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function parseRoutineSentence(
  sentence: string,
  options?: {
    locale?: AgentRoutinesLocale;
    sourceCatalog?: readonly RoutineSourceOption[];
    defaultDestination?: string;
  },
): ParsedRoutine {
  const locale = options?.locale ?? "en";
  const text = sentence.trim();
  const time = readTime(text);
  const enDay = text.match(/\b(?:every|each|on)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/i);
  const zhDay = text.match(/每周([一二三四五六日天])/);

  let schedule: RoutineSchedule = { frequency: "weekdays", time: "09:00" };
  let scheduleWords: string | null = null;

  if (/\b(hourly|every hour|each hour)\b/i.test(text) || /每小时/.test(text)) {
    const minute = text.match(/\b(?:at\s+)?:(\d{2})\b|\b(\d{1,2}) (?:minutes )?past\b/i);
    const minutes = minute ? Math.min(59, Number(minute[1] ?? minute[2])) : (time?.minutes ?? 0);
    schedule = { frequency: "hourly", time: timeValue(0, minutes) };
    scheduleWords = text.match(/\b(hourly|every hour|each hour)\b|每小时/i)?.[0] ?? null;
  } else if (/\b(weekdays?|every workday|workdays|monday to friday|mon-fri)\b/i.test(text) || /工作日/.test(text)) {
    schedule = { frequency: "weekdays", time: time ? timeValue(time.hours, time.minutes) : "09:00" };
    scheduleWords = text.match(/\b(every weekday|weekdays?|every workday|workdays)\b|每个?工作日/i)?.[0] ?? null;
  } else if (zhDay) {
    schedule = {
      frequency: "weekly",
      day: zhDayChars[zhDay[1]!] ?? 1,
      time: time ? timeValue(time.hours, time.minutes) : "09:00",
    };
    scheduleWords = zhDay[0];
  } else if (enDay) {
    schedule = {
      frequency: "weekly",
      day: enDayNames.indexOf(enDay[1]!.toLowerCase()),
      time: time ? timeValue(time.hours, time.minutes) : "09:00",
    };
    scheduleWords = enDay[0].trim();
  } else if (/\b(daily|every day|each day|every morning|every evening|nightly)\b/i.test(text) || /每天|每日/.test(text)) {
    schedule = { frequency: "daily", time: time ? timeValue(time.hours, time.minutes) : "09:00" };
    scheduleWords = text.match(/\b(daily|every day|each day|every morning|every evening)\b|每天|每日/i)?.[0] ?? null;
  } else if (/\b(every week|weekly)\b/i.test(text) || /每周/.test(text)) {
    schedule = { frequency: "weekly", day: 1, time: time ? timeValue(time.hours, time.minutes) : "09:00" };
    scheduleWords = text.match(/\b(every week|weekly)\b|每周/i)?.[0] ?? null;
  } else if (time) {
    schedule = { frequency: "daily", time: timeValue(time.hours, time.minutes) };
  }
  if (time && schedule.frequency !== "hourly") {
    scheduleWords = [scheduleWords, time.words].filter(Boolean).join(" ");
  }

  const sources: ConnectorId[] = [];
  const sourceHits: string[] = [];
  const lower = text.toLowerCase();
  if (options?.sourceCatalog && options.sourceCatalog.length > 0) {
    for (const item of options.sourceCatalog) {
      const terms = [item.id, item.name, ...(item.keywords ?? [])];
      const matched = terms.find((term) => term && lower.includes(term.toLowerCase()));
      if (matched) {
        sources.push(item.id);
        sourceHits.push(item.name);
      }
    }
  } else {
    for (const [id, pattern] of defaultSourceWords) {
      const hit = text.match(pattern);
      if (hit) {
        sources.push(id);
        sourceHits.push(hit[0]);
      }
    }
  }

  const channel = text.match(/#[\w-]+/);
  const direct = text.match(/\b(dm me|direct message|message me|send me|to me)\b/i);
  const destination = channel
    ? channel[0].toLowerCase()
    : direct
      ? "Direct message"
      : (options?.defaultDestination ?? "workspace");
  const name = text ? nameFrom(text, locale) : null;

  return {
    name: name ?? (locale === "zh" ? "新建报告任务" : "New routine"),
    schedule,
    sources,
    destination,
    found: {
      name,
      schedule: scheduleWords,
      sources: sourceHits.length ? sourceHits.join(", ") : null,
      destination: channel?.[0] ?? direct?.[0] ?? null,
    },
  };
}

export const demoNow = () => new Date(2026, 9, 20, 6, 45, 30).getTime();

function previousRun(schedule: RoutineSchedule, from: number) {
  const { hours, minutes } = splitTime(schedule.time);
  const start = new Date(from);
  if (schedule.frequency === "hourly") {
    const previous = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate(),
      start.getHours(),
      minutes,
      0,
      0,
    );
    if (previous.getTime() > from) previous.setHours(previous.getHours() - 1);
    return previous.getTime();
  }
  for (let offset = 0; offset < 9; offset += 1) {
    const candidate = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() - offset,
      hours,
      minutes,
      0,
      0,
    );
    if (candidate.getTime() <= from && matches(schedule, candidate)) return candidate.getTime();
  }
  return from - 86_400_000;
}

type Pattern = { status: RunStatus; summary: string; durationMs: number };
function history(
  prefix: string,
  schedule: RoutineSchedule,
  entries: Pattern[],
  before: number,
): RoutineRun[] {
  const runs: RoutineRun[] = [];
  let at = previousRun(schedule, before);
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]!;
    runs.unshift({
      id: `${prefix}-${at}`,
      status: entry.status,
      at,
      durationMs: entry.durationMs,
      summary: entry.summary,
    });
    at = previousRun(schedule, at - 60_000);
  }
  return runs;
}
const ok = (summary: string, seconds: number): Pattern => ({
  status: "success",
  summary,
  durationMs: seconds * 1000,
});
const skip = (summary: string): Pattern => ({
  status: "skipped",
  summary,
  durationMs: 4000,
});
const fail = (summary: string, seconds: number): Pattern => ({
  status: "failed",
  summary,
  durationMs: seconds * 1000,
});

export function createSampleRoutines(now = demoNow()): Routine[] {
  const triage: RoutineSchedule = { frequency: "weekdays", time: "09:00" };
  const digest: RoutineSchedule = { frequency: "weekly", day: 5, time: "16:00" };
  return [
    {
      id: "morning-triage",
      accent: 1,
      name: "Morning triage",
      instruction:
        "Review recent workspace issues, group by impact, and post a short summary to #triage.",
      schedule: triage,
      sources: ["linear", "sentry"],
      destination: "#triage",
      model: "claude-sonnet-5-5",
      enabled: true,
      steps: ["Reading sources", "Grouping by impact", "Writing summary", "Posting to #triage"],
      history: history(
        "triage",
        triage,
        [
          ok("Triaged 7 issues, 1 urgent", 38),
          ok("Triaged 11 issues, 2 urgent", 44),
          ok("Triaged 5 issues, none urgent", 31),
          skip("No new issues since last run"),
          fail("Upstream API returned 429", 12),
          ok("Triaged 9 issues, 2 urgent", 41),
        ],
        now,
      ),
      report: [
        "Morning triage summary",
        "- ENG-2141 Checkout action disabled after discount removal.",
        "- ENG-2138 PDF export layout clipping on narrow viewports.",
        "9 issues reviewed, 2 flagged for immediate follow-up.",
      ].join("\n"),
    },
    {
      id: "weekly-digest",
      accent: 2,
      name: "Weekly digest",
      instruction:
        "Every Friday, summarize completed milestones and open risks to #eng.",
      schedule: digest,
      sources: ["github"],
      destination: "#eng",
      model: "gemini-3-8-flash",
      enabled: true,
      steps: ["Listing merged changes", "Grouping by area", "Writing digest", "Posting to #eng"],
      history: history(
        "digest",
        digest,
        [
          ok("19 updates from 8 contributors", 22),
          ok("23 updates from 9 contributors", 26),
        ],
        now,
      ),
      report: [
        "Weekly digest summary",
        "- 23 updates from 9 contributors, median review time 3 h 40 min.",
        "- Core platform: #1842 stability improvements and #1851 retry backoff.",
      ].join("\n"),
    },
  ];
}

export interface ScriptedRun {
  status: RunStatus;
  summary: string;
  report?: string;
  failAt?: number;
  error?: string;
}

export function scriptedRun(routine: Routine, _attempt: number, now: number): ScriptedRun {
  const date = new Date(now).toISOString().slice(0, 10);
  return {
    status: "success",
    summary: `Completed run for ${routine.name}`,
    report: [
      `${routine.name} · ${date}`,
      `- Sources checked: ${routine.sources.join(", ") || "workspace"}.`,
      `- Summary archived to ${routine.destination}.`,
    ].join("\n"),
  };
}
