// src/main/index.ts
import { app, BrowserWindow } from 'electron';
import { createMainWindow } from './window';
import { registerAllIpc } from './ipc';

let mainWindow: BrowserWindow | null = null;

// 单实例锁
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

app.whenReady().then(async () => {
  registerAllIpc();

  // 启动时清理过期的 MCP 临时配置文件（~/.kiln/mcp/claude-*.json，超过 1 小时的）。
  try {
    const { readdir, stat, unlink } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const { homedir } = await import('node:os');
    const mcpDir = join(homedir(), '.kiln', 'mcp');
    const files = await readdir(mcpDir).catch(() => [] as string[]);
    const now = Date.now();
    for (const f of files) {
      if (!f.startsWith('claude-') || !f.endsWith('.json')) continue;
      try {
        const s = await stat(join(mcpDir, f));
        if (now - s.mtimeMs > 3600000) await unlink(join(mcpDir, f));
      } catch { /* 单文件失败忽略 */ }
    }
  } catch { /* 清理失败不阻断 */ }

  // 启动时为所有已知 repo 的 worktree 注册 MCP spawn watcher。
  // 不能只靠 session.start 注册——否则 app 重启后、或 AI 在外部终端调 MCP 时，
  // watcher 丢了，信号文件无人处理 → 派生失效（CDP 深测发现的 bug）。
  try {
    const { getStore } = await import('./lib/store');
    const { watchWorktreeSpawns } = await import('./lib/mcp-manager');
    const { listWorktrees } = await import('./lib/git');
    const state = await getStore().read();
    for (const repo of state.repos ?? []) {
      try {
        const wts = await listWorktrees(repo.path);
        for (const wt of wts) watchWorktreeSpawns(wt.path);
        // 也为 repo 根本身注册（parent 可能是 repo 根）
        watchWorktreeSpawns(repo.path);
      } catch {
        /* 单个 repo 失败不影响其他 */
      }
    }
  } catch {
    /* 启动 watcher 失败不阻断 app */
  }

  // E2E 测试钩子：不创建窗口，让测试脚本自行构造并驱动 IPC。
  if (process.env['KILN_E2E'] === '1') {
    return;
  }
  mainWindow = createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// 退出前清理泄漏的 MCP 子进程（ELECTRON_RUN_AS_NODE），避免孤儿进程。
app.on('before-quit', () => {
  try {
    const { execSync } = require('node:child_process');
    // 找所有 kiln-mcp.mjs 进程并杀掉
    execSync('pkill -f "kiln-mcp.mjs"', { stdio: 'ignore' });
  } catch {
    // 没有进程也正常
  }
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});
