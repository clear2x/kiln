// src/shared/types.ts
// 主进程与渲染进程共享的数据模型。

export type Repo = {
  /** 仓库根路径（.git 所在目录） */
  path: string;
  /** 显示名（取 basename） */
  name: string;
  /** 登记时间戳 (ms) */
  addedAt: number;
};

export type Worktree = {
  /** worktree 检出路径 */
  path: string;
  /** 当前分支名 */
  branch: string;
  /** HEAD commit 短 hash */
  head: string;
  /** 是否主 worktree（仓库主工作目录） */
  isMain: boolean;
  /** 路径在文件系统上是否存在（外部删除时为 false） */
  exists: boolean;
};

/** git status --porcelain 的一行，XY 两字符状态码 */
export type FileStatus = {
  path: string;
  /** 暂存区状态字符 */
  x: string;
  /** 工作区状态字符 */
  y: string;
};

/** 文件树的一个条目（目录或文件） */
export type DirEntry = {
  name: string;
  /** 绝对路径 */
  path: string;
  isDir: boolean;
};

/** 技能作用域：全局（用户级）/ 项目级 / worktree 级 */
export type SkillScope = 'global' | 'project' | 'worktree';

/** 一个 Skill（对照 Claude Code / Codex / OpenCode 的 SKILL.md） */
export type Skill = {
  /** 技能名（目录名 / frontmatter name） */
  name: string;
  /** 一句话描述（frontmatter description，截断） */
  description: string;
  /** 所在作用域 */
  scope: SkillScope;
  /** SKILL.md 绝对路径 */
  path: string;
  /**
   * 是否由「插件」管理（来自 ~/.zcode/.../plugins/... 这类引擎插件目录）。
   * 插件技能不受 .claude/settings.local.json 的 skillOverrides 影响，
   * 只能用引擎的 /plugin 命令管理，因此 Kiln 视图里只能做「视图层」展示。
   */
  plugin?: boolean;
};

/** 一个技能在某上下文下的「有效」解析结果（合并三级 override 后）。 */
export type ResolvedSkill = Skill & {
  /** 是否最终生效（全局启用 且 未被项目/worktree 禁用） */
  enabled: boolean;
  /** 被哪一级禁用（null=未禁用） */
  disabledBy: SkillScope | null;
};

/** 创建 worktree 的入参 */
export type AddWorktreeInput = {
  repoPath: string;
  /** 新分支名 */
  branch: string;
  /** base ref，默认取默认分支 */
  baseRef?: string;
};

/** agent 命令配置（阶段一只存不用） */
export type AgentConfig = {
  command: string;
  args: string[];
};

/** 应用设置 */
export type Settings = {
  agent: AgentConfig;
};

export const DEFAULT_SETTINGS: Settings = {
  agent: { command: 'claude', args: [] },
};

/** 持久化的全部应用状态 */
export type PersistedState = {
  repos: Repo[];
  settings: Settings;
  /** 用户自定义的 worktree 显示名：worktree path → label（用于会话重命名） */
  labels?: Record<string, string>;
  /** 每个 worktree 的 markdown 笔记：worktree path → note */
  notes?: Record<string, string>;
  /** backchannel 消息流（全局） */
  chat?: ChatMessage[];
  /** 用户自定义的 Playbook（可编排工作流） */
  playbooks?: CustomPlaybook[];
  /** 用户自定义的 Toolkit 工具命令 */
  customTools?: CustomTool[];
  /** 每个 worktree 的 Watchdog 规则：path → rule */
  watchdogs?: Record<string, WatchdogRule>;
  /** 1-Click Dev Servers */
  devServers?: DevServer[];
  /** subagent 父子关系：子 worktree path → 父 worktree path（树形嵌套） */
  subagents?: Record<string, string>;
  /** Boxes 分组：worktree path → box 名 */
  boxes?: Record<string, string>;
  /** Boxes 排序/折叠状态等（预留） */
  boxOrder?: string[];
  /** 用户级（全局）禁用的 skill 名集合 */
  disabledGlobalSkills?: string[];
};

/** Watchdog 规则：会话进入 needsAttention 时，自动执行的回应。 */
export type WatchdogRule = {
  /** 启用 */
  enabled: boolean;
  /** 自动发送给 agent 的回应（如 "yes, proceed" / "use option A"） */
  response: string;
  /** 触发后等待多久再回应（ms），避免误触 */
  delayMs: number;
  /** 触发次数上限（防止死循环） */
  maxTriggers: number;
};

/** 1-Click Dev Server：保存启动脚本，一键跑 + 内嵌打开 localhost 页面。 */
export type DevServer = {
  id: string;
  name: string;
  /** 启动命令（在 worktree 里执行，如 "npm run dev"） */
  command: string;
  /** 监听端口（用于内嵌预览） */
  port: number;
  /** 关联的 worktree（cwd） */
  worktreePath?: string;
};

export const DEFAULT_PERSISTED_STATE: PersistedState = {
  repos: [],
  settings: DEFAULT_SETTINGS,
};

/** IPC 调用的错误形状 */
export type IpcError = {
  message: string;
  stderr?: string;
};

/** 启动一个 agent 会话的入参 */
export type StartSessionInput = {
  /** worktree 检出路径（agent 的工作目录） */
  worktreePath: string;
  /** 显示名（通常是分支名） */
  label: string;
  /** agent 命令；不传则用全局设置里的配置 */
  command?: string;
  args?: string[];
  /** 自主模式：子 agent 跑在隔离 worktree，追加 --dangerously-skip-permissions（claude）
   * 或 --full-auto（codex），跳过所有权限确认 → 不再卡在 yes/no 提示。
   * 业界标准做法（Claude Code Auto mode 的前身）。风险由独立 git worktree 隔离缓解。 */
  autonomous?: boolean;
};

/** agent 会话句柄 */
export type SessionHandle = {
  /** 唯一 id */
  id: string;
  /** 关联的 worktree 路径 */
  worktreePath: string;
  /** 显示名 */
  label: string;
  /** agent 命令 */
  command: string;
  /** 启动参数 */
  args: string[];
};

/** 进程退出事件 */
export type SessionExit = {
  id: string;
  exitCode: number;
  signal?: number;
  /** 会话显示名（用于通知） */
  label?: string;
  /** worktree 路径（用于鲁棒性：识别哪个 agent 退出了） */
  worktreePath?: string;
};

/** 会话运行状态 */
export type SessionStatus = 'running' | 'exited' | 'starting';

/**
 * 细粒度 agent 状态（对照真实 Kiln 的 8 态模型，从 featureData bundle 还原）。
 * 由渲染端从 agent 输出流 + 进程状态推导。
 */
export type AgentState =
  | 'generating' // 正在生成输出（持续有新输出）
  | 'thinking' // 思考中（spinner/plan 类文本）
  | 'needsAttention' // 需要关注（报错/卡住/需要决策）
  | 'userInput' // 等待用户输入（提示符 idle）
  | 'idle' // 空闲（久无输出）
  | 'ready' // 就绪（刚启动）
  | 'finished' // 完成（正常退出）
  | 'ended'; // 结束（异常退出）

/** agent 状态的展示元信息（标签 + 颜色 + 图标名），与真实 Kiln 对齐。 */
export type AgentStateMeta = {
  label: string;
  /** tailwind 文字色类 */
  text: string;
  /** tailwind 背景色类（用于 badge/进度条） */
  bg: string;
  /** lucide 图标名（渲染端映射） */
  icon: string;
};

export const AGENT_STATE_META: Record<AgentState, AgentStateMeta> = {
  generating: { label: '生成中', text: 'text-accent', bg: 'bg-accent', icon: 'Zap' },
  thinking: { label: '思考中', text: 'text-warn', bg: 'bg-warn', icon: 'Brain' },
  needsAttention: { label: '需要关注', text: 'text-err', bg: 'bg-err', icon: 'AlertCircle' },
  userInput: { label: '等待输入', text: 'text-ink-dim', bg: 'bg-ink-faint', icon: 'PauseCircle' },
  idle: { label: '空闲', text: 'text-ink-faint', bg: 'bg-ink-faint', icon: 'Pause' },
  ready: { label: '就绪', text: 'text-ok', bg: 'bg-ok', icon: 'Circle' },
  finished: { label: '已完成', text: 'text-ok', bg: 'bg-ok', icon: 'CheckCircle2' },
  ended: { label: '已结束', text: 'text-err', bg: 'bg-err', icon: 'XCircle' },
};

/** agent 可用性检测结果 */
export type AgentCheck = {
  /** 命令是否在 PATH 中可解析 */
  available: boolean;
  /** 检测到的绝对路径（可用时） */
  path?: string;
  /** 给用户的引导提示（不可用时） */
  hint?: string;
  /** 已知 agent 类型（用于针对性文案/链接） */
  kind?: 'claude' | 'codex' | 'opencode' | 'unknown';
};

// ===== Diff =====
export type DiffFileStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export type DiffFile = {
  path: string;
  status: DiffFileStatus;
  additions: number;
  deletions: number;
};

export type DiffStat = {
  files: DiffFile[];
  totalAdditions: number;
  totalDeletions: number;
};

export type BranchAhead = { ahead: number; behind: number; upstream?: string };

// ===== PR =====
export type PrInfo = {
  number: number;
  title: string;
  state: string;
  url: string;
  isDraft: boolean;
};

export type CreatePrInput = {
  worktreePath: string;
  branch: string;
  baseBranch: string;
  title: string;
  body: string;
  draft?: boolean;
};

export type CreatePrResult =
  | { ok: true; url: string }
  | { ok: false; error: string; hint?: string };

// ===== Activity（渲染端解析，类型与主进程 activity.ts 对齐） =====
export type ActivityKind =
  | 'read'
  | 'edit'
  | 'create'
  | 'command'
  | 'search'
  | 'thinking'
  | 'commit'
  | 'test';

export type Activity = {
  kind: ActivityKind;
  target?: string;
};

// ===== Toolkit =====
/** 内置快捷动作定义 */
export type ToolkitAction = {
  id: string;
  label: string;
  /** 命令（在 worktree 里执行） */
  command: string;
  args: string[];
};

/** 执行 toolkit 动作的入参 */
export type RunToolkitInput = {
  worktreePath: string;
  command: string;
  args: string[];
};

/** 执行结果 */
export type ToolkitResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

/** 可复用工作流模板（Playbook）：选一个即按它建 worktree 并预置 agent 任务。 */
export type Playbook = {
  id: string;
  label: string;
  desc: string;
  /** 分支前缀 */
  prefix: string;
  /** 启动后写给 agent 的初始 prompt */
  prompt: string;
  /** lucide 图标名（渲染端映射） */
  icon: string;
};

/** Playbook 的一步：bash 命令 或 agent prompt。对照真实 Kiln 的 bash/Claude 步骤。 */
export type PlaybookStepKind = 'bash' | 'agent';
export type PlaybookStep = {
  id: string;
  kind: PlaybookStepKind;
  /** bash: 命令；agent: prompt */
  text: string;
};

/** 用户自定义的 Toolkit 工具命令（持久化、可添加/删除）。 */
export type CustomTool = {
  id: string;
  label: string;
  icon: string;
  command: string;
  args: string[];
};

/** 可编辑、可运行的自定义 Playbook（含步骤序列 + 循环）。 */
export type CustomPlaybook = {
  id: string;
  name: string;
  steps: PlaybookStep[];
  /** 整个序列重复次数（fan-out/loop） */
  loops: number;
  /** 目标 worktree（运行在哪个 worktree） */
  worktreePath?: string;
};

/** 内置 Playbook 集 */
export const BUILTIN_PLAYBOOKS: Playbook[] = [
  {
    id: 'bugfix',
    label: '修复 Bug',
    desc: '复现、定位、修复，并添加回归测试',
    prefix: 'fix-',
    prompt:
      'Find and fix a bug in this repo. Reproduce it, identify the root cause, write the fix, and add a regression test that would have caught it.',
    icon: 'Bug',
  },
  {
    id: 'feature',
    label: '交付功能',
    desc: '端到端实现并配测试',
    prefix: 'feat-',
    prompt:
      'Implement a small, self-contained feature end-to-end: write the code, cover it with tests, and update docs if needed.',
    icon: 'Sparkles',
  },
  {
    id: 'tests',
    label: '补充测试',
    desc: '提升测试覆盖不足的代码',
    prefix: 'test-',
    prompt:
      'Find the least-tested part of this codebase and add meaningful tests for it. Run the suite and make sure everything passes.',
    icon: 'FlaskConical',
  },
  {
    id: 'refactor',
    label: '重构',
    desc: '在不变行为的前提下改进结构',
    prefix: 'refactor-',
    prompt:
      'Refactor an area of this codebase for clarity or performance without changing behavior. Keep tests green.',
    icon: 'GitBranch',
  },
  {
    id: 'review',
    label: '代码审查',
    desc: '审查 Bug、安全与风格',
    prefix: 'review-',
    prompt:
      'Review this codebase for bugs, security issues, and style problems. List findings as a short report with file:line references.',
    icon: 'Eye',
  },
  {
    id: 'docs',
    label: '编写文档',
    desc: '为未文档化的部分补文档',
    prefix: 'docs-',
    prompt:
      'Improve documentation: fill in missing README sections, document public APIs, and add inline comments where the code is non-obvious.',
    icon: 'FileText',
  },
];

// ===== Backchannel / Chat =====
/** 一条 backchannel 消息（用户与 agent、或 agent 间的通讯记录） */
export type ChatMessage = {
  id: string;
  /** 'user' | 'agent' | 'system' */
  from: string;
  /** 发送者显示名（如分支名 / "You"） */
  name: string;
  text: string;
  ts: number;
};

/** agent 间消息（编排可视化用） */
export type AgentMessage = {
  id: string;
  /** 消息类型 */
  kind: 'report_done' | 'report_progress' | 'request_decision' | 'patrol' | 'completion';
  /** 发送者 worktree path */
  fromPath: string;
  /** 发送者显示名 */
  fromName: string;
  /** 接收者 worktree path（通常是 lead） */
  toPath?: string;
  /** 消息内容 */
  text: string;
  ts: number;
};

// ===== Multi-agent Rendezvous =====
/** Floor-control 模式：决定"下一个谁发言" */
export type RendezvousMode = 'manual' | 'round-robin' | 'orchestrator';

/** 一个参与 agent（worktree） */
export type RendezvousParticipant = {
  /** worktree path */
  path: string;
  /** 显示名（分支/label） */
  name: string;
};

/** Rendezvous 房间的一次发言记录 */
export type RendezvousTurn = {
  id: string;
  /** 发言者 path（'user' 表示用户注入） */
  from: string;
  name: string;
  /** 这一轮收到的 prompt */
  prompt: string;
  /** agent 输出摘要（节选） */
  reply?: string;
  ts: number;
};

/** Rendezvous 房间状态 */
export type RendezvousRoom = {
  topic: string;
  mode: RendezvousMode;
  participants: RendezvousParticipant[];
  /** 当前持有 floor 的 participant path（null=空闲） */
  floor: string | null;
  turns: RendezvousTurn[];
  /** 是否正在等待当前发言者输出 */
  waiting: boolean;
  startedAt: number;
};
