// src/shared/ipc-channels.ts
// 集中定义所有 IPC 通道名，主进程与 preload 共用，避免拼写漂移。

export const GitChannels = {
  OPEN_REPO: 'git:openRepo',
  LIST_WORKTREES: 'git:listWorktrees',
  ADD_WORKTREE: 'git:addWorktree',
  REMOVE_WORKTREE: 'git:removeWorktree',
  FORCE_REMOVE_WORKTREE: 'git:forceRemoveWorktree',
  PRUNE_WORKTREES: 'git:pruneWorktrees',
  STATUS: 'git:status',
  DEFAULT_BRANCH: 'git:defaultBranch',
  MERGE_BRANCH: 'git:mergeBranch',
} as const;

export const StoreChannels = {
  GET_STATE: 'store:getState',
  ADD_REPO: 'store:addRepo',
  REMOVE_REPO: 'store:removeRepo',
  SET_AGENT_CONFIG: 'store:setAgentConfig',
  SET_LABEL: 'store:setLabel',
  REMOVE_LABEL: 'store:removeLabel',
  SET_NOTE: 'store:setNote',
  REMOVE_NOTE: 'store:removeNote',
  ADD_CHAT: 'store:addChat',
  CLEAR_CHAT: 'store:clearChat',
  SAVE_PLAYBOOK: 'store:savePlaybook',
  DELETE_PLAYBOOK: 'store:deletePlaybook',
  SAVE_CUSTOM_TOOL: 'store:saveCustomTool',
  DELETE_CUSTOM_TOOL: 'store:deleteCustomTool',
  SET_WATCHDOG: 'store:setWatchdog',
  REMOVE_WATCHDOG: 'store:removeWatchdog',
  SAVE_DEV_SERVER: 'store:saveDevServer',
  DELETE_DEV_SERVER: 'store:deleteDevServer',
  SET_SUBAGENT: 'store:setSubagent',
  REMOVE_SUBAGENT: 'store:removeSubagent',
  SET_BOX: 'store:setBox',
  REMOVE_BOX: 'store:removeBox',
} as const;

export const DialogChannels = {
  PICK_FOLDER: 'dialog:pickFolder',
} as const;

export const FsChannels = {
  LIST_DIR: 'fs:listDir',
  READ_FILE: 'fs:readFile',
  CREATE_PROJECT: 'fs:createProject',
} as const;

export const SkillChannels = {
  LIST: 'skills:list',
  SET_ENABLED: 'skills:setEnabled',
} as const;

export const SessionChannels = {
  START: 'session:start',
  STOP: 'session:stop',
  RESTART: 'session:restart',
  INPUT: 'session:input',
  RESIZE: 'session:resize',
  GET_HISTORY: 'session:getHistory',
  /** 按 worktree 路径获取会话输出历史（/fork 时提取父 agent 上下文） */
  GET_HISTORY_BY_WORKTREE: 'session:getHistoryByWorktree',
  /** 读取 repo 的编排 pipeline.json（重启恢复用） */
  LOAD_PIPELINE: 'kiln:loadPipeline',
  /** 按 worktree 路径向其活跃 agent 会话投递输入（编排用） */
  SEND_TO_WORKTREE: 'session:sendToWorktree',
  /** 按 worktree 路径停止会话（End Session：杀进程、保留 worktree） */
  STOP_BY_WORKTREE: 'session:stopByWorktree',
  /** 检查某 worktree 是否有活跃会话（纯探测，不写数据） */
  HAS_WORKTREE: 'session:hasWorktree',
  /** 检测 agent 命令是否可用（command -v） */
  CHECK_AGENT: 'session:checkAgent',
  /** 主→渲染：PTY 输出数据流（事件，非 invoke） */
  DATA: 'session:data',
  /** 主→渲染：进程退出事件 */
  EXIT: 'session:exit',
} as const;

export const DiffChannels = {
  STAT: 'diff:stat',
  TEXT: 'diff:text',
  AHEAD: 'diff:ahead',
} as const;

export const PrChannels = {
  CREATE: 'pr:create',
  VIEW: 'pr:view',
  RECENT_COMMITS: 'pr:recentCommits',
} as const;

export const ToolkitChannels = {
  RUN: 'toolkit:run',
  BUILTIN: 'toolkit:builtin',
} as const;

/** MCP 派生：主进程监听 MCP 信号文件后，转发到渲染进程触发 spawnSubagents。 */
export const KilnChannels = {
  /** 主→渲染：AI 通过 MCP 请求派生子 agent（事件，非 invoke）。payload: { parentPath, tasks } */
  SPAWN_REQUEST: 'kiln:spawnRequest',
  /** 确保 worktree 有工具引导（CLAUDE.md/AGENTS.md 引导 AI 用 spawn_subagents）。 */
  ENSURE_TOOL_GUIDE: 'kiln:ensureToolGuide',
  /** 子 agent report_done（开发+自测完成）。payload: ReportDoneInput + worktreePath */
  REPORT_DONE: 'kiln:reportDone',
  /** 子 agent report_progress（进度汇报）。payload: { worktreePath, note } */
  REPORT_PROGRESS: 'kiln:reportProgress',
  /** 子 agent request_decision（需要 lead 决策）。payload: { worktreePath, question } */
  REQUEST_DECISION: 'kiln:requestDecision',
} as const;
