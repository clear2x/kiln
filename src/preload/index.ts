// src/preload/index.ts
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  GitChannels,
  StoreChannels,
  DialogChannels,
  SessionChannels,
  DiffChannels,
  PrChannels,
  ToolkitChannels,
  FsChannels,
  SkillChannels,
  KilnChannels,
} from '../shared/ipc-channels';
import type {
  PersistedState,
  AgentConfig,
  AddWorktreeInput,
  StartSessionInput,
  SessionHandle,
  SessionExit,
  AgentCheck,
  DiffStat,
  BranchAhead,
  PrInfo,
  CreatePrInput,
  CreatePrResult,
  ToolkitAction,
  RunToolkitInput,
  ToolkitResult,
  DirEntry,
} from '../shared/types';

const api = {
  store: {
    getState: (): Promise<PersistedState> => ipcRenderer.invoke(StoreChannels.GET_STATE),
    addRepo: (path: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.ADD_REPO, path),
    removeRepo: (path: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.REMOVE_REPO, path),
    setAgentConfig: (config: AgentConfig): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.SET_AGENT_CONFIG, config),
    setLabel: (worktreePath: string, label: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.SET_LABEL, { worktreePath, label }),
    removeLabel: (worktreePath: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.REMOVE_LABEL, worktreePath),
    setNote: (worktreePath: string, note: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.SET_NOTE, { worktreePath, note }),
    removeNote: (worktreePath: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.REMOVE_NOTE, worktreePath),
    addChat: (msg: { id: string; from: string; name: string; text: string; ts: number }): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.ADD_CHAT, msg),
    clearChat: (): Promise<PersistedState> => ipcRenderer.invoke(StoreChannels.CLEAR_CHAT),
    savePlaybook: (pb: import('../shared/types').CustomPlaybook): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.SAVE_PLAYBOOK, pb),
    deletePlaybook: (id: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.DELETE_PLAYBOOK, id),
    saveCustomTool: (tool: import('../shared/types').CustomTool): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.SAVE_CUSTOM_TOOL, tool),
    deleteCustomTool: (id: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.DELETE_CUSTOM_TOOL, id),
    setWatchdog: (worktreePath: string, rule: import('../shared/types').WatchdogRule): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.SET_WATCHDOG, { worktreePath, rule }),
    removeWatchdog: (worktreePath: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.REMOVE_WATCHDOG, worktreePath),
    saveDevServer: (ds: import('../shared/types').DevServer): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.SAVE_DEV_SERVER, ds),
    deleteDevServer: (id: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.DELETE_DEV_SERVER, id),
    setSubagent: (childPath: string, parentPath: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.SET_SUBAGENT, { childPath, parentPath }),
    removeSubagent: (childPath: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.REMOVE_SUBAGENT, childPath),
    setBox: (worktreePath: string, box: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.SET_BOX, { worktreePath, box }),
    removeBox: (worktreePath: string): Promise<PersistedState> =>
      ipcRenderer.invoke(StoreChannels.REMOVE_BOX, worktreePath),
  },
  git: {
    openRepo: (path: string) => ipcRenderer.invoke(GitChannels.OPEN_REPO, path),
    listWorktrees: (repoPath: string) => ipcRenderer.invoke(GitChannels.LIST_WORKTREES, repoPath),
    addWorktree: (input: AddWorktreeInput) => ipcRenderer.invoke(GitChannels.ADD_WORKTREE, input),
    removeWorktree: (input: { repoPath: string; path: string; force?: boolean }) =>
      ipcRenderer.invoke(GitChannels.REMOVE_WORKTREE, input),
    forceRemoveWorktree: (input: { repoPath: string; path: string }): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(GitChannels.FORCE_REMOVE_WORKTREE, input),
    pruneWorktrees: (repoPath: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(GitChannels.PRUNE_WORKTREES, repoPath),
    status: (worktreePath: string) => ipcRenderer.invoke(GitChannels.STATUS, worktreePath),
    defaultBranch: (repoPath: string) => ipcRenderer.invoke(GitChannels.DEFAULT_BRANCH, repoPath),
    mergeBranch: (input: { repoPath: string; branch: string; noFf?: boolean; message?: string }) =>
      ipcRenderer.invoke(GitChannels.MERGE_BRANCH, input),
  },
  dialog: {
    pickFolder: (): Promise<string | null> => ipcRenderer.invoke(DialogChannels.PICK_FOLDER),
  },
  fs: {
    listDir: (dirPath: string): Promise<DirEntry[]> =>
      ipcRenderer.invoke(FsChannels.LIST_DIR, dirPath),
    readFile: (filePath: string): Promise<string> =>
      ipcRenderer.invoke(FsChannels.READ_FILE, filePath),
    createProject: (): Promise<string | null> =>
      ipcRenderer.invoke(FsChannels.CREATE_PROJECT),
  },
  dev: {
    run: (payload: { id: string; command: string; cwd: string }): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('dev:run', payload),
    stop: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('dev:stop', id),
    open: (port: number): Promise<{ ok: boolean }> => ipcRenderer.invoke('dev:open', port),
    onOutput: (cb: (payload: { id: string; data: string }) => void): (() => void) => {
      const listener = (_e: IpcRendererEvent, payload: { id: string; data: string }) => cb(payload);
      ipcRenderer.on('dev:output', listener);
      return () => ipcRenderer.removeListener('dev:output', listener);
    },
  },
  voice: {
    status: (): Promise<{ available: boolean; engine: string; binary: string | null; model: string | null; ffmpeg: boolean; hint?: string }> =>
      ipcRenderer.invoke('voice:status'),
    transcribe: (wavPath: string): Promise<{ ok: boolean; text?: string; error?: string }> =>
      ipcRenderer.invoke('voice:transcribe', { wavPath }),
    transcribeBlob: (base64: string, mime: string): Promise<{ ok: boolean; text?: string; error?: string }> =>
      ipcRenderer.invoke('voice:transcribeBlob', { base64, mime }),
  },
  skills: {
    list: (payload: { repoPath?: string; worktreePath?: string }): Promise<import('../shared/types').ResolvedSkill[]> =>
      ipcRenderer.invoke(SkillChannels.LIST, payload),
    setEnabled: (payload: { name: string; scope: import('../shared/types').SkillScope; enabled: boolean; repoPath?: string; worktreePath?: string }): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(SkillChannels.SET_ENABLED, payload),
  },
  kiln: {
    /** 监听 MCP 派生请求（主→渲染事件）：AI 通过 MCP 工具请求派生子 agent。 */
    onSpawnRequest: (handler: (payload: { parentPath: string; tasks: string[] }) => void): (() => void) => {
      const listener = (_e: unknown, payload: { parentPath: string; tasks: string[] }): void => handler(payload);
      ipcRenderer.on(KilnChannels.SPAWN_REQUEST, listener);
      return () => ipcRenderer.off(KilnChannels.SPAWN_REQUEST, listener);
    },
    /** 监听子 agent report_done（开发+自测完成，触发 lead review）。 */
    onReportDone: (handler: (payload: any) => void): (() => void) => {
      const listener = (_e: unknown, payload: any): void => handler(payload);
      ipcRenderer.on(KilnChannels.REPORT_DONE, listener);
      return () => ipcRenderer.off(KilnChannels.REPORT_DONE, listener);
    },
    /** 监听子 agent report_progress（进度汇报）。 */
    onReportProgress: (handler: (payload: any) => void): (() => void) => {
      const listener = (_e: unknown, payload: any): void => handler(payload);
      ipcRenderer.on(KilnChannels.REPORT_PROGRESS, listener);
      return () => ipcRenderer.off(KilnChannels.REPORT_PROGRESS, listener);
    },
    /** 监听子 agent request_decision（需要 lead 决策）。 */
    onRequestDecision: (handler: (payload: any) => void): (() => void) => {
      const listener = (_e: unknown, payload: any): void => handler(payload);
      ipcRenderer.on(KilnChannels.REQUEST_DECISION, listener);
      return () => ipcRenderer.off(KilnChannels.REQUEST_DECISION, listener);
    },
    /** lead 回复子 agent 的决策请求。 */
    replyDecision: (worktreePath: string, ts: string, reply: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('kiln:replyDecision', { worktreePath, ts, reply }),
    /** 读取 repo 的编排 pipeline.json（重启恢复）。 */
    loadPipeline: (repoPath: string): Promise<any> =>
      ipcRenderer.invoke('kiln:loadPipeline', repoPath),
    /** 确保 worktree 有工具引导（CLAUDE.md/AGENTS.md 引导 AI 用 spawn_subagents）。 */
    ensureToolGuide: (worktreePath: string): Promise<{ ok: true }> =>
      ipcRenderer.invoke(KilnChannels.ENSURE_TOOL_GUIDE, worktreePath),
  },
  diff: {
    stat: (worktreePath: string, baseRef?: string): Promise<DiffStat> =>
      ipcRenderer.invoke(DiffChannels.STAT, { worktreePath, baseRef }),
    text: (worktreePath: string, opts?: { file?: string; baseRef?: string }): Promise<string> =>
      ipcRenderer.invoke(DiffChannels.TEXT, { worktreePath, ...opts }),
    ahead: (worktreePath: string): Promise<BranchAhead> =>
      ipcRenderer.invoke(DiffChannels.AHEAD, worktreePath),
  },
  pr: {
    create: (input: CreatePrInput): Promise<CreatePrResult> =>
      ipcRenderer.invoke(PrChannels.CREATE, input),
    view: (worktreePath: string): Promise<PrInfo | null> =>
      ipcRenderer.invoke(PrChannels.VIEW, worktreePath),
    recentCommits: (worktreePath: string): Promise<string[]> =>
      ipcRenderer.invoke(PrChannels.RECENT_COMMITS, worktreePath),
  },
  toolkit: {
    builtin: (): Promise<ToolkitAction[]> => ipcRenderer.invoke(ToolkitChannels.BUILTIN),
    run: (input: RunToolkitInput): Promise<ToolkitResult> =>
      ipcRenderer.invoke(ToolkitChannels.RUN, input),
  },
  session: {
    start: (input: StartSessionInput): Promise<SessionHandle> =>
      ipcRenderer.invoke(SessionChannels.START, input),
    stop: (id: string) => ipcRenderer.invoke(SessionChannels.STOP, id),
    restart: (id: string): Promise<SessionHandle> => ipcRenderer.invoke(SessionChannels.RESTART, id),
    input: (id: string, data: string) =>
      ipcRenderer.invoke(SessionChannels.INPUT, { id, data }),
    /** 按 worktree 路径向其活跃 agent 会话投递输入（编排用）。返回是否投递成功。 */
    sendToWorktree: (worktreePath: string, data: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(SessionChannels.SEND_TO_WORKTREE, { worktreePath, data }),
    /** 按 worktree 路径停止会话（End Session：杀进程、保留 worktree）。 */
    stopByWorktree: (worktreePath: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(SessionChannels.STOP_BY_WORKTREE, worktreePath),
    /** 检查某 worktree 是否有活跃会话（纯探测，不写数据）。 */
    hasWorktree: (worktreePath: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(SessionChannels.HAS_WORKTREE, worktreePath),
    resize: (id: string, cols: number, rows: number) =>
      ipcRenderer.invoke(SessionChannels.RESIZE, { id, cols, rows }),
    getHistory: (id: string): Promise<string> =>
      ipcRenderer.invoke(SessionChannels.GET_HISTORY, id),
    /** 按 worktree 路径获取会话输出历史（/fork 时提取父 agent 上下文）。 */
    getHistoryByWorktree: (worktreePath: string): Promise<string> =>
      ipcRenderer.invoke(SessionChannels.GET_HISTORY_BY_WORKTREE, worktreePath),
    /** 检测配置的 agent 命令是否可用（command -v）。 */
    checkAgent: (command?: string): Promise<AgentCheck> =>
      ipcRenderer.invoke(SessionChannels.CHECK_AGENT, command),
    /** 订阅 PTY 输出流，返回取消订阅函数。 */
    onData: (cb: (payload: { id: string; data: string }) => void): (() => void) => {
      const listener = (_e: IpcRendererEvent, payload: { id: string; data: string }) => cb(payload);
      ipcRenderer.on(SessionChannels.DATA, listener);
      return () => ipcRenderer.removeListener(SessionChannels.DATA, listener);
    },
    /** 订阅进程退出，返回取消订阅函数。 */
    onExit: (cb: (payload: SessionExit) => void): (() => void) => {
      const listener = (_e: IpcRendererEvent, payload: SessionExit) => cb(payload);
      ipcRenderer.on(SessionChannels.EXIT, listener);
      return () => ipcRenderer.removeListener(SessionChannels.EXIT, listener);
    },
  },
};

contextBridge.exposeInMainWorld('kiln', api);

export type KilnApi = typeof api;
