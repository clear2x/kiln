// src/renderer/src/store/useStore.ts
import { create } from 'zustand';
import { api } from '../ipc';
import { selectPurgeablePaths } from '../lib/purge';
import type { Repo, Worktree, PersistedState, ChatMessage, AgentMessage, ToolkitAction, ToolkitResult, CustomPlaybook, WatchdogRule, DevServer } from '@shared/types';

/** 中区内容视图的当前模式 */
export type ContentView = 'terminal' | 'grid' | 'file' | 'notes' | 'table' | 'report' | 'diff' | 'toolkit-output' | 'playbook' | 'watchdog' | 'duo' | 'devserver' | 'voice' | 'encrypted';

type State = {
  repos: Repo[];
  settings: PersistedState['settings'];
  /** 自定义 worktree 显示名 */
  labels: Record<string, string>;
  /** 每个 worktree 的 markdown 笔记 */
  notes: Record<string, string>;
  /** backchannel 消息流（全局） */
  chat: ChatMessage[];
  /** agent 间消息流（编排可视化）：记录 report_done/request_decision/patrol 通知 */
  agentMessages: AgentMessage[];
  /** 添加 agent 间消息（编排可视化用） */
  addAgentMessage: (msg: Omit<AgentMessage, 'id' | 'ts'>) => void;
  /** 用户自定义 Playbook */
  playbooks: CustomPlaybook[];
  /** 每个 worktree 的 Watchdog 规则 */
  watchdogs: Record<string, WatchdogRule>;
  /** 1-Click Dev Servers */
  devServers: DevServer[];
  /** subagent 父子关系：子 path → 父 path */
  subagents: Record<string, string>;
  /** Boxes 分组：worktree path → box 名 */
  boxes: Record<string, string>;
  /** Boxes 顺序 */
  boxOrder: string[];
  /** spawnSubagents 并发锁（防 Dialog + MCP 同时触发） */
  _spawning: boolean;
  /** 自主模式的 worktree 集合（子 agent）—— TerminalPane 启动时检查，
   *  是则 session.start 传 autonomous:true，main 进程追加 --dangerously-skip-permissions。 */
  autonomousWorktrees: Set<string>;
  /** Worktree 列表过滤/排序 */
  wtFilter: string;
  wtSort: 'default' | 'name' | 'status' | 'recent';
  wtGroupBy: 'none' | 'box' | 'status';
  selectedRepoPath: string | null;
  selectedWorktreePath: string | null;
  /** 左栏选中的文件（中区预览用） */
  selectedFilePath: string | null;
  /** 中区当前内容视图模式 */
  contentView: ContentView;
  /** toolkit 最近一次执行结果（中区 toolkit-output 视图用） */
  toolkitResult: { action: ToolkitAction; res: ToolkitResult } | null;
  worktrees: Worktree[];
  loading: boolean;
  error: string | null;
  toast: { id: number; message: string; kind: 'ok' | 'err' | 'warn' } | null;
  /** 会话完成通知（未读） */
  sessionNotifications: Array<{ id: string; label: string; exitCode: number; ts: number }>;
  // actions
  init: () => Promise<void>;
  /** 编排状态（从 pipeline.json 加载，重启恢复用） */
  orchestrationState: any;
  addRepoFromPicker: () => Promise<void>;
  createNewProject: () => Promise<void>;
  removeRepo: (path: string) => Promise<void>;
  selectRepo: (path: string) => Promise<void>;
  selectWorktree: (path: string | null) => void;
  selectFile: (path: string | null) => void;
  setContentView: (view: ContentView) => void;
  setToolkitResult: (r: { action: ToolkitAction; res: ToolkitResult } | null) => void;
  refreshWorktrees: () => Promise<void>;
  addWorktree: (branch: string, baseRef?: string, playbook?: { prompt: string; label: string }, opts?: { silent?: boolean }) => Promise<boolean>;
  /**
   * 在某父 worktree 下批量派生 N 个子 agent（各自独立分支 + 独立终端 + 独立 agent 会话），
   * 自动建立父子关系并并行投递各自的任务 prompt。
   * 返回是否全部成功。
   */
  spawnSubagents: (parentPath: string, tasks: { label: string; prompt: string }[]) => Promise<boolean>;
  removeWorktree: (path: string, force?: boolean) => Promise<boolean>;
  setAgentConfig: (command: string, args: string[]) => Promise<void>;
  renameLabel: (worktreePath: string, label: string) => Promise<void>;
  setNote: (worktreePath: string, note: string) => Promise<void>;
  sendChat: (from: string, name: string, text: string) => Promise<void>;
  clearChat: () => Promise<void>;
  setWatchdog: (worktreePath: string, rule: WatchdogRule) => Promise<void>;
  setSubagent: (childPath: string, parentPath: string) => Promise<void>;
  removeSubagent: (childPath: string) => Promise<void>;
  setBox: (worktreePath: string, box: string) => Promise<void>;
  removeBox: (worktreePath: string) => Promise<void>;
  setWtFilter: (q: string) => void;
  setWtSort: (s: 'default' | 'name' | 'status' | 'recent') => void;
  setWtGroupBy: (g: 'none' | 'box' | 'status') => void;
  pruneOrphanWorktrees: () => Promise<number>;
  /** 一键结束所有子 agent 会话（保留 worktree，仅杀进程）。返回处理的数量。 */
  endAllSubagents: () => Promise<number>;
  /** 一键结束所有子 agent 会话 + 移除其 worktree（彻底清理，只留 main）。返回处理的数量。 */
  purgeAllSubagents: () => Promise<number>;
  /** 一键清除所有 agent（子 agent + 顶级非 main worktree，停会话 + 删 worktree）。
   *  main worktree 不能删（仓库主工作目录），但其会话也会被停止。返回处理的数量。 */
  purgeAllAgents: () => Promise<number>;
  pushSessionExit: (id: string, label: string, exitCode: number) => void;
  clearSessionNotifications: () => void;
  showToast: (message: string, kind?: 'ok' | 'err' | 'warn') => void;
  clearToast: () => void;
};

let toastId = 0;

/**
 * 把 prompt 投递给某 worktree 的活跃 agent 会话。
 * agent 会话在 TerminalPane 挂载后异步启动，这里做有限次重试（间隔递增），
 * 一旦投递成功即停。用于 Playbook / Meeting 编排。
 */
/**
 * 投递 prompt 到某 worktree 的活跃 agent 会话。
 * 采用轮询探测：claude + MCP 启动可能较慢（数秒到十几秒），固定 4 次重试不够。
 * 改为持续探测直到会话就绪（sendToWorktree 返回 ok）或超时（默认 30s）。
 */
/**
 * 投递 prompt 到某 worktree 的活跃 agent 会话。
 * 三阶段确保可靠投递（解决前几个 agent 不执行的时序竞争）：
 *   ① 轮询 hasWorktree 直到 PTY 会话存在（纯探测，不写数据，不干扰 TUI）；
 *   ② 会话存在后等 3s 让 claude TUI 完成初始化（banner + ❯ 提示符渲染）；
 *   ③ 发送真 prompt（\r 提交）。
 */
async function deliverPrompt(worktreePath: string, prompt: string, timeoutMs = 45000): Promise<boolean> {
  const start = Date.now();
  // 阶段①：轮询探测会话存在（不发数据）
  let sessionReady = false;
  while (Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 800));
    try {
      const probe = await api.session.hasWorktree(worktreePath);
      if (probe.ok) { sessionReady = true; break; }
    } catch {
      // IPC 未就绪，继续
    }
  }
  if (!sessionReady) return false;
  // 阶段②：会话存在，等 claude TUI 初始化
  await new Promise((r) => setTimeout(r, 3000));
  // 阶段③：发 prompt
  try {
    const res = await api.session.sendToWorktree(worktreePath, prompt);
    return res.ok;
  } catch {
    return false;
  }
}

export const useStore = create<State>((set, get) => ({
  repos: [],
  settings: { agent: { command: 'claude', args: [] } },
  labels: {},
  notes: {},
  chat: [],
  agentMessages: [],
  orchestrationState: null,
  playbooks: [],
  watchdogs: {},
  devServers: [],
  subagents: {},
  boxes: {},
  boxOrder: [],
  _spawning: false,
  autonomousWorktrees: new Set(),
  wtFilter: '',
  wtSort: 'default',
  wtGroupBy: 'none',
  selectedRepoPath: null,
  selectedWorktreePath: null,
  selectedFilePath: null,
  contentView: 'terminal' as ContentView,
  toolkitResult: null,
  worktrees: [],
  loading: false,
  error: null,
  toast: null,
  sessionNotifications: [],

  init: async () => {
    set({ loading: true });
    try {
      const state = await api.store.getState();
      set({
        repos: state.repos,
        settings: state.settings,
        labels: state.labels ?? {},
        notes: state.notes ?? {},
        chat: state.chat ?? [],
        playbooks: state.playbooks ?? [],
        watchdogs: state.watchdogs ?? {},
        devServers: state.devServers ?? [],
        subagents: state.subagents ?? {},
        boxes: state.boxes ?? {},
        boxOrder: state.boxOrder ?? [],
        loading: false,
      });
      if (state.repos.length > 0) {
        await get().selectRepo(state.repos[0].path);
        // 加载编排 pipeline.json（重启恢复编排状态）
        try {
          const pipeline = await api.kiln.loadPipeline(state.repos[0].path);
          if (pipeline?.team) {
            set({ orchestrationState: pipeline });
          }
        } catch { /* pipeline 加载失败不阻断启动 */ }
      }
    } catch (e) {
      set({ loading: false, error: msg(e) });
    }
  },

  addRepoFromPicker: async () => {
    const path = await api.dialog.pickFolder();
    if (!path) return;
    try {
      const state = await api.store.addRepo(path);
      set({ repos: state.repos });
      await get().selectRepo(path);
      get().showToast('已添加仓库', 'ok');
    } catch (e) {
      get().showToast(msg(e), 'err');
    }
  },

  createNewProject: async () => {
    let path: string | null = null;
    try {
      path = await api.fs.createProject();
    } catch (e) {
      get().showToast(msg(e), 'err');
      return;
    }
    if (!path) return; // 用户取消
    try {
      const state = await api.store.addRepo(path);
      set({ repos: state.repos });
      await get().selectRepo(path);
      get().showToast(`已新建项目「${path.split('/').pop()}」`, 'ok');
    } catch (e) {
      get().showToast(msg(e), 'err');
    }
  },

  removeRepo: async (path) => {
    const state = await api.store.removeRepo(path);
    set({ repos: state.repos });
    if (get().selectedRepoPath === path) {
      set({ selectedRepoPath: null, worktrees: [] });
    }
  },

  selectRepo: async (path) => {
    set({ selectedRepoPath: path, selectedWorktreePath: null, selectedFilePath: null });
    await get().refreshWorktrees();
  },

  selectWorktree: (path) => set({ selectedWorktreePath: path, selectedFilePath: null }),

  selectFile: (path) => set({ selectedFilePath: path, contentView: 'file' }),

  setContentView: (view) => set({ contentView: view }),

  setToolkitResult: (r) => set({ toolkitResult: r, contentView: 'toolkit-output' }),

  refreshWorktrees: async () => {
    const repo = get().selectedRepoPath;
    if (!repo) return;
    try {
      const trees = await api.git.listWorktrees(repo);
      set({ worktrees: trees });
      // 自动选中：当前选中的 worktree 已不存在（或从未选中）时，选第一个存在的。
      // 否则会出现「终端在背后跑 Claude，但中区盖着一层『选择一个会话』占位符」
      // 的诡异画面（用户一眼就能看出的明显问题）。
      const cur = get().selectedWorktreePath;
      const curOk = cur && trees.some((t) => t.path === cur && t.exists);
      if (!curOk) {
        const first = trees.find((t) => t.exists);
        if (first) set({ selectedWorktreePath: first.path, selectedFilePath: null });
      }
    } catch (e) {
      get().showToast(msg(e), 'err');
    }
  },

  addWorktree: async (branch, baseRef, playbook, opts) => {
    const repo = get().selectedRepoPath;
    if (!repo) return false;
    try {
      const ref = baseRef ?? (await api.git.defaultBranch(repo));
      await api.git.addWorktree({ repoPath: repo, branch, baseRef: ref });
      await get().refreshWorktrees();
      // 若选了 playbook：把任务写成该 worktree 的笔记，并真正投递给启动中的 agent
      if (playbook?.prompt) {
        const trees = get().worktrees;
        const created = trees.find((t) => t.branch === branch);
        if (created) {
          const noteText = `# ${playbook.label}\n\n${playbook.prompt}\n`;
          await api.store.setNote(created.path, noteText);
          set({ notes: { ...get().notes, [created.path]: noteText } });
          // agent 会话由 TerminalPane 挂载时自动启动，这里轮询投递 prompt（默认 30s 探测）。
          // 末尾用 \r（CR 回车）而非 \n（LF）—— PTY 里 Enter 键产生 \r，claude TUI 靠 \r 提交输入；
          // 用 \n 只会换行不提交（之前 prompt 停在输入框不执行的根因）。
          // 不再 void 丢弃返回值——投递失败时通知用户（之前是完全静默的）。
          void deliverPrompt(created.path, `${playbook.prompt}\r`).then((ok) => {
            if (!ok) {
              get().showToast(
                `任务投递失败：agent「${playbook.label}」的会话未在 30s 内就绪。任务已写入笔记，可手动在终端发送。`,
                'warn',
              );
            }
          });
        }
      }
      if (!opts?.silent) get().showToast(`Created worktree '${branch}'`, 'ok');
      return true;
    } catch (e) {
      get().showToast(msg(e), 'err');
      return false;
    }
  },

  spawnSubagents: async (parentPath, tasks) => {
    const repo = get().selectedRepoPath;
    // 防并发锁：Dialog 和 MCP 监听器可能同时触发
    if (get()._spawning) {
      get().showToast('正在派生中，请稍候…', 'warn');
      return false;
    }
    set({ _spawning: true });
    if (!repo || tasks.length === 0) return false;
    const parent = get().worktrees.find((t) => t.path === parentPath);
    if (!parent) {
      get().showToast('找不到父 agent', 'err');
      return false;
    }
    // 复用 doSpawnSub 的命名约定，加序号防重；分支名需 sanitize（git branch 不接受 / 等特殊字符）
    const base = parent.branch.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 24);
    const stamp = Date.now().toString(36).slice(-4);
    let success = 0;
    let firstChildPath: string | null = null;
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      // 渐进式进度反馈：让用户知道正在创建第几个
      if (tasks.length > 1) {
        get().showToast(`正在派生子 agent ${i + 1}/${tasks.length}：${t.label}…`, 'ok');
      }
      const branch = `${base}-sub-${stamp}-${i}`;
      const ok = await get().addWorktree(branch, undefined, { prompt: t.prompt, label: t.label }, { silent: true });
      if (!ok) continue;
      const child = get().worktrees.find((w) => w.branch === branch);
      if (child) {
        await get().setSubagent(child.path, parentPath);
        // 标记为自主模式：TerminalPane 启动 session 时据此传 autonomous:true
        set((s) => ({ autonomousWorktrees: new Set([...s.autonomousWorktrees, child.path]) }));
        if (!firstChildPath) firstChildPath = child.path;
        success++;
      }
    }
    // 关键：自动选中第一个派生的子 agent → 其 TerminalPane 挂载 → session 启动 → deliverPrompt 能投递。
    // 否则终端层不挂载（ContentStage 在无选中时显示空状态），agent 永远不启动、prompt 丢失。
    if (firstChildPath) get().selectWorktree(firstChildPath);
    if (success > 0) {
      get().showToast(`已派生 ${success} 个子 agent，并行启动中`, 'ok');
    } else {
      get().showToast('派生失败：所有任务均未成功创建', 'err');
    }
    set({ _spawning: false });
    return success === tasks.length;
  },

  removeWorktree: async (path, force) => {
    const repo = get().selectedRepoPath;
    if (!repo) return false;
    try {
      await api.git.removeWorktree({ repoPath: repo, path, force });
      await get().refreshWorktrees();
      get().showToast('Worktree removed', 'ok');
      return true;
    } catch (e) {
      get().showToast(msg(e), 'err');
      return false;
    }
  },

  setAgentConfig: async (command, args) => {
    const state = await api.store.setAgentConfig({ command, args });
    set({ settings: state.settings });
    get().showToast('Settings saved', 'ok');
  },

  renameLabel: async (worktreePath, label) => {
    const state = await api.store.setLabel(worktreePath, label);
    set({ labels: state.labels ?? {} });
  },

  setNote: async (worktreePath, note) => {
    const state = await api.store.setNote(worktreePath, note);
    set({ notes: state.notes ?? {} });
  },

  sendChat: async (from, name, text) => {
    const msg: ChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      from,
      name,
      text,
      ts: Date.now(),
    };
    const state = await api.store.addChat(msg);
    set({ chat: state.chat ?? [] });
  },

  addAgentMessage: (msg) => {
    const full: AgentMessage = {
      ...msg,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ts: Date.now(),
    };
    // 只保留最近 50 条（避免无限增长）
    set((s) => ({ agentMessages: [...s.agentMessages, full].slice(-50) }));
  },

  clearChat: async () => {
    const state = await api.store.clearChat();
    set({ chat: state.chat ?? [] });
  },

  setWatchdog: async (worktreePath, rule) => {
    const state = await api.store.setWatchdog(worktreePath, rule);
    set({ watchdogs: state.watchdogs ?? {} });
  },

  setSubagent: async (childPath, parentPath) => {
    const state = await api.store.setSubagent(childPath, parentPath);
    set({ subagents: state.subagents ?? {} });
  },

  removeSubagent: async (childPath) => {
    const state = await api.store.removeSubagent(childPath);
    set({ subagents: state.subagents ?? {} });
  },

  setBox: async (worktreePath, box) => {
    const state = await api.store.setBox(worktreePath, box);
    set({ boxes: state.boxes ?? {}, boxOrder: state.boxOrder ?? [] });
  },

  removeBox: async (worktreePath) => {
    const state = await api.store.removeBox(worktreePath);
    set({ boxes: state.boxes ?? {} });
  },

  setWtFilter: (q) => set({ wtFilter: q }),
  setWtSort: (s) => set({ wtSort: s }),
  setWtGroupBy: (g) => set({ wtGroupBy: g }),

  pruneOrphanWorktrees: async () => {
    const repo = get().selectedRepoPath;
    if (!repo) return 0;
    // 先数孤儿（prune 前的真实数量），再 prune
    const before = get().worktrees.filter((w) => !w.exists).length;
    await api.git.pruneWorktrees(repo).catch(() => {});
    await get().refreshWorktrees();
    return before;
  },

  // 一键结束所有子 agent 会话（保留 worktree，仅杀 PTY 进程）。
  // 对照人类团队：lead 叫停所有成员的工作，但保留各自的工作区（分支内容不丢）。
  endAllSubagents: async () => {
    const subagents = get().subagents; // Record<childPath, parentPath>
    const childPaths = Object.keys(subagents);
    let stopped = 0;
    for (const p of childPaths) {
      try {
        const r = await api.session.stopByWorktree(p);
        if (r.ok) stopped++;
      } catch { /* 个别失败不阻断整体 */ }
    }
    if (stopped > 0) get().showToast(`已结束 ${stopped} 个子 agent 会话（worktree 已保留）`, 'ok');
    else get().showToast('无活跃子 agent 会话', 'warn');
    return stopped;
  },

  // 一键结束所有子 agent 会话 + 移除其 worktree（彻底清理，只留 main/顶级 agent）。
  // 对照人类团队：项目结束，清场——所有成员的工作区回收，只保留主线。
  purgeAllSubagents: async () => {
    const state = get();
    const repo = state.selectedRepoPath;
    const subagents = state.subagents; // Record<childPath, parentPath>
    const childPaths = Object.keys(subagents);
    if (childPaths.length === 0) {
      get().showToast('无子 agent 可清理', 'warn');
      return 0;
    }
    // 1. 先停所有子 agent 进程
    for (const p of childPaths) {
      try { await api.session.stopByWorktree(p); } catch { /* ignore */ }
    }
    // 2. 移除所有子 worktree（强制 + 鲁棒：git remove 失败则 rm -rf + prune，
    //    避免脏 worktree 卡死整个清场）。按路径长度降序——先删深的避免父路径干扰。
    let removed = 0;
    const sorted = [...childPaths].sort((a, b) => b.length - a.length);
    for (const p of sorted) {
      try {
        if (repo) await api.git.forceRemoveWorktree({ repoPath: repo, path: p });
        removed++;
      } catch { /* 个别失败不阻断 */ }
    }
    // 3. 清理 subagents 映射（所有子条目）
    for (const p of childPaths) {
      try { await api.store.removeSubagent(p); } catch { /* ignore */ }
    }
    await get().refreshWorktrees();
    // 选中 main（如果当前选中的是被清理的子 agent）
    const remaining = get().worktrees;
    const cur = get().selectedWorktreePath;
    if (cur && !remaining.some((w) => w.path === cur)) {
      const first = remaining.find((w) => w.exists);
      if (first) get().selectWorktree(first.path);
    }
    get().showToast(`已清理 ${removed} 个子 agent（会话 + worktree），只保留主线`, 'ok');
    return removed;
  },

  // 一键清除所有 agent（子 agent + 顶级非 main worktree）。
  // 对照人类团队：彻底解散团队——所有成员（含独立 lead）离场、工作区回收，只保留主仓库。
  // main worktree 无法删除（它是仓库主工作目录），但其会话也会被停止。
  purgeAllAgents: async () => {
    const state = get();
    const repo = state.selectedRepoPath;
    const worktrees = state.worktrees;
    const subagents = state.subagents;
    // 要清除的路径：所有存在的 worktree，但排除 main（main 不可删，且通常应保留）。
    // 会话层面 main 也一起停（让用户获得"完全清空"的体验）。
    const allPaths = worktrees.filter((w) => w.exists).map((w) => w.path);
    // 可删 worktree（非 main）+ 按路径长度降序——纯函数，便于单测。
    const removablePaths = selectPurgeablePaths(worktrees);
    const childPaths = Object.keys(subagents);

    // 1. 停所有 agent 进程（含 main）
    for (const p of allPaths) {
      try { await api.session.stopByWorktree(p); } catch { /* ignore */ }
    }
    // 2. 移除所有可删 worktree（强制 + 鲁棒：git remove 失败则 rm -rf + prune，
    //    避免脏 worktree 卡死整个清场）。顺序由 selectPurgeablePaths 保证（深的在前）。
    let removed = 0;
    for (const p of removablePaths) {
      try {
        if (repo) await api.git.forceRemoveWorktree({ repoPath: repo, path: p });
        removed++;
      } catch { /* 个别失败不阻断 */ }
    }
    // 3. 清理 subagents 映射（所有子条目）
    for (const p of childPaths) {
      try { await api.store.removeSubagent(p); } catch { /* ignore */ }
    }
    await get().refreshWorktrees();
    // 选中 main（清场后回到主线）
    const remaining = get().worktrees;
    const cur = get().selectedWorktreePath;
    if (cur && !remaining.some((w) => w.path === cur)) {
      const main = remaining.find((w) => w.isMain && w.exists) ?? remaining.find((w) => w.exists);
      if (main) get().selectWorktree(main.path);
    }
    get().showToast(`已清除 ${removed} 个 agent（全部会话 + worktree），回到主线`, 'ok');
    return removed;
  },

  pushSessionExit: (id, label, exitCode) => {
    set((s) => ({
      sessionNotifications: [
        ...s.sessionNotifications,
        { id, label, exitCode, ts: Date.now() },
      ].slice(-50),
    }));
  },

  clearSessionNotifications: () => set({ sessionNotifications: [] }),

  showToast: (message, kind = 'ok') => {
    set({ toast: { id: ++toastId, message, kind } });
    const id = toastId;
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 3500);
  },
  clearToast: () => set({ toast: null }),
}));

function msg(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
