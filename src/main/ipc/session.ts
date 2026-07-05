// src/main/ipc/session.ts
// Agent 会话 IPC：在 worktree 里 spawn agent，流式转发 PTY 输入输出。
import { ipcMain, BrowserWindow, app } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { SessionChannels } from '../../shared/ipc-channels';
import { PtyManager, setPtyManager } from '../lib/pty-manager';
import { getStore } from '../lib/store';
import { notifySessionExit } from '../lib/notifications';
import type { StartSessionInput, AgentCheck } from '../../shared/types';

const execFileAsync = promisify(execFile);

/** 内置演示 agent 的特殊命令名。选中时解析为打包的 demo-agent.sh。 */
const DEMO_COMMAND = 'demo';

/** 解析 demo-agent.sh 的绝对路径（dev: <cwd>/resources；打包后: process.resourcesPath）。 */
function demoAgentPath(): string {
  const devPath = join(app.getAppPath(), 'resources', 'demo-agent.sh');
  if (existsSync(devPath)) return devPath;
  // electron-vite 打包后 app 路径可能不含 resources，回退到 cwd
  const cwdPath = join(process.cwd(), 'resources', 'demo-agent.sh');
  return cwdPath;
}

/** 已知 agent 的命令名 → 类型与安装引导文案。 */
const KNOWN_AGENTS: Record<string, { kind: AgentCheck['kind']; hint: string }> = {
  claude: { kind: 'claude', hint: 'Install Claude Code: npm install -g @anthropic-ai/claude-code' },
  codex: { kind: 'codex', hint: 'Install Codex CLI: npm install -g @openai/codex' },
  opencode: { kind: 'opencode', hint: 'Install OpenCode: see https://opencode.ai' },
  [DEMO_COMMAND]: { kind: 'unknown', hint: 'Demo agent script missing. Reinstall Kiln.' },
};

let initialized = false;

export function registerSessionIpc(): void {
  if (initialized) return;
  initialized = true;

  // 发送数据/退出事件到所有渲染窗口（单一主窗口模型）。
  const sendToAll = (channel: string, payload: unknown) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(channel, payload);
    }
  };

  // 初始化 PTY 管理器，绑定输出回调 → 转发到渲染进程。
  setPtyManager(
    new PtyManager(
      (id, data) => sendToAll(SessionChannels.DATA, { id, data }),
      (id, exitCode, signal, label) => {
        // 查 worktreePath（用于鲁棒性：识别哪个 agent 退出了）
        const wtPath = getPtyManager().getWorktreePath(id);
        sendToAll(SessionChannels.EXIT, { id, exitCode, signal, label, worktreePath: wtPath });
        notifySessionExit(label, exitCode);
      },
    ),
  );

  ipcMain.handle(SessionChannels.CHECK_AGENT, async (_e, command?: string): Promise<AgentCheck> => {
    const store = await getStore().read();
    const cmd = (command?.trim() || store.settings.agent.command || 'claude').trim();
    const known = KNOWN_AGENTS[cmd] ?? { kind: 'unknown' as const, hint: undefined };
    // 内置 demo agent：检查打包脚本是否存在即可
    if (cmd === DEMO_COMMAND) {
      const p = demoAgentPath();
      return existsSync(p)
        ? { available: true, path: p, kind: 'unknown' }
        : { available: false, kind: 'unknown', hint: known.hint };
    }
    // 用系统 `command -v <cmd>` 解析；macOS/Linux 通用。
    try {
      const { stdout } = await execFileAsync('sh', ['-c', `command -v ${JSON.stringify(cmd)}`], {
        timeout: 4000,
      });
      const path = stdout.trim();
      if (path) return { available: true, path, kind: known.kind };
    } catch {
      // 命令不存在或解析失败
    }
    return {
      available: false,
      kind: known.kind,
      hint: known.hint ?? `在 PATH 中找不到「${cmd}」。请打开设置选择已安装的 agent。`,
    };
  });

  ipcMain.handle(SessionChannels.START, async (_e, input: StartSessionInput) => {
    const store = await getStore().read();
    const rawCommand = input.command?.trim() || store.settings.agent.command || 'claude';
    // 内置 demo agent → 解析为 demo-agent.sh 绝对路径
    const command = rawCommand === DEMO_COMMAND ? demoAgentPath() : rawCommand;
    let args = input.args ?? store.settings.agent.args ?? [];

    // 自主模式：子 agent 追加权限跳过 flag，避免卡在 yes/no 确认提示。
    // 子 agent 跑在隔离 worktree（独立 git 分支），改动不污染主分支，风险可控。
    if (input.autonomous) {
      if (engine === 'claude' || rawCommand === 'claude') {
        // Claude Code: --dangerously-skip-permissions 跳过所有权限确认
        if (!args.includes('--dangerously-skip-permissions')) {
          args = [...args, '--dangerously-skip-permissions'];
        }
      } else if (engine === 'codex') {
        // Codex: --full-auto 自主模式
        if (!args.includes('--full-auto')) args = [...args, '--full-auto'];
      }
    }

    // MCP 注入：按引擎分层。让 AI 能把 spawn_subagents 当工具调用（跨引擎）。
    // 无论哪个引擎，都先监听该 worktree 的 spawn 信号（AI 调 MCP 工具时写入）。
    const { detectEngine, buildClaudeMcpArgs, ensureCodexMcp, ensureOpenCodeMcp, watchWorktreeSpawns } =
      await import('../lib/mcp-manager');
    const engine = detectEngine(rawCommand);
    try {
      if (engine === 'claude') {
        // Claude Code：--mcp-config 指向预合并的临时配置（不进 repo、不覆盖用户 MCP）
        const mcpArgs = await buildClaudeMcpArgs(input.worktreePath);
        args = [...args, ...mcpArgs];
      } else if (engine === 'codex') {
        await ensureCodexMcp(input.worktreePath);
      } else if (engine === 'opencode') {
        await ensureOpenCodeMcp(input.worktreePath);
      }
    } catch {
      /* MCP 注入失败不阻断终端启动 */
    }
    watchWorktreeSpawns(input.worktreePath);

    // PtyManager 由 setPtyManager 注入；这里安全获取
    const { getPtyManager } = await import('../lib/pty-manager');
    const mgr = getPtyManager();
    const handle = mgr.start({
      worktreePath: input.worktreePath,
      label: input.label,
      command,
      args,
    });
    return handle;
  });

  ipcMain.handle(SessionChannels.INPUT, async (_e, payload: { id: string; data: string }) => {
    const { getPtyManager } = await import('../lib/pty-manager');
    getPtyManager().write(payload.id, payload.data);
    return { ok: true };
  });

  ipcMain.handle(
    SessionChannels.SEND_TO_WORKTREE,
    async (_e, payload: { worktreePath: string; data: string }): Promise<{ ok: boolean }> => {
      const { getPtyManager } = await import('../lib/pty-manager');
      return { ok: getPtyManager().sendToWorktree(payload.worktreePath, payload.data) };
    },
  );

  ipcMain.handle(SessionChannels.RESIZE, async (_e, payload: { id: string; cols: number; rows: number }) => {
    const { getPtyManager } = await import('../lib/pty-manager');
    getPtyManager().resize(payload.id, payload.cols, payload.rows);
    return { ok: true };
  });

  ipcMain.handle(SessionChannels.GET_HISTORY, async (_e, id: string) => {
    const { getPtyManager } = await import('../lib/pty-manager');
    return getPtyManager().getHistory(id);
  });

  // 按 worktree 路径获取会话输出历史（/fork 时提取父 agent 上下文摘要）
  ipcMain.handle(SessionChannels.GET_HISTORY_BY_WORKTREE, async (_e, worktreePath: string) => {
    const { getPtyManager } = await import('../lib/pty-manager');
    return getPtyManager().getHistoryByWorktree(worktreePath);
  });

  ipcMain.handle(SessionChannels.STOP, async (_e, payload: { id: string }) => {
    const { getPtyManager } = await import('../lib/pty-manager');
    getPtyManager().kill(payload.id);
    return { ok: true };
  });

  ipcMain.handle(SessionChannels.STOP_BY_WORKTREE, async (_e, worktreePath: string) => {
    const { getPtyManager } = await import('../lib/pty-manager');
    const stopped = getPtyManager().stopByWorktree(worktreePath);
    return { ok: stopped };
  });

  ipcMain.handle(SessionChannels.HAS_WORKTREE, async (_e, worktreePath: string) => {
    const { getPtyManager } = await import('../lib/pty-manager');
    return { ok: getPtyManager().hasWorktree(worktreePath) };
  });

  ipcMain.handle(SessionChannels.RESTART, async (_e, payload: { id: string }) => {
    const { getPtyManager } = await import('../lib/pty-manager');
    return getPtyManager().restart(payload.id);
  });
}
