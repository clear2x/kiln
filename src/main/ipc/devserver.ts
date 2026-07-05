// src/main/ipc/devserver.ts
// 1-Click Dev Servers：后台 spawn 启动脚本（长期运行），提供打开 localhost 页面的能力。
// 不阻塞——用 child_process.spawn 跟踪 PID，可停止。
import { ipcMain, shell, BrowserWindow } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { SessionChannels } from '../../shared/ipc-channels';

const DEV_RUN = 'dev:run';
const DEV_STOP = 'dev:stop';
const DEV_OPEN = 'dev:open';
const DEV_OUTPUT = 'dev:output'; // main→renderer 事件

const procs = new Map<string, ChildProcess>(); // id → process

export function registerDevServerIpc(): void {
  ipcMain.handle(DEV_RUN, async (_e, payload: { id: string; command: string; cwd: string }) => {
    // 已在跑则先停
    stop(payload.id);
    const [cmd, ...args] = payload.command.split(/\s+/);
    const proc = spawn(cmd, args, {
      cwd: payload.cwd,
      shell: false,
      env: { ...process.env, FORCE_COLOR: '1' } as Record<string, string>,
    });
    procs.set(payload.id, proc);
    const send = (data: string) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(DEV_OUTPUT, { id: payload.id, data });
      }
    };
    proc.stdout?.on('data', (d) => send(d.toString()));
    proc.stderr?.on('data', (d) => send(d.toString()));
    proc.on('exit', (code) => send(`\n[dev server exited (code ${code})]\n`));
    return { ok: true };
  });

  ipcMain.handle(DEV_STOP, async (_e, id: string) => {
    stop(id);
    return { ok: true };
  });

  ipcMain.handle(DEV_OPEN, async (_e, port: number) => {
    await shell.openExternal(`http://localhost:${port}`);
    return { ok: true };
  });
}

function stop(id: string) {
  const p = procs.get(id);
  if (p) {
    try { p.kill('SIGTERM'); } catch { /* ignore */ }
    procs.delete(id);
  }
}

// 让 ipc-channels 感知（虽然这些是动态字符串，但保持文档化）
void SessionChannels; // 防止 tree-shake 警告
