// scripts/e2e-session.mjs — 验证 session PTY 流：start 一个 cat 进程，
// 向其写入数据，验证输出回环（cat 回显输入），然后停止。
import '../out/main/index.js';
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

// 隔离 userData，避免上次测试残留的仓库登记干扰
const tempUserData = await mkdtemp(join(tmpdir(), 'kiln-sess-userdata-'));
app.setPath('userData', tempUserData);

app.whenReady().then(async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'kiln-sess-'));
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../out/preload/index.mjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  await win.loadFile(join(import.meta.dirname, '../out/renderer/index.html'));

  const result = await win.webContents.executeJavaScript(`
    (async () => {
      const out = { received: '', exited: null, inputEcho: false };
      try {
        // start 一个 cat 进程（回显输入）
        const h = await window.kiln.session.start({ worktreePath: ${JSON.stringify(cwd)}, label: 'test', command: 'cat', args: [] });
        out.id = h.id;
        out.command = h.command;

        const collected = [];
        const off = window.kiln.session.onData(({ id, data }) => {
          if (id === h.id) collected.push(data);
        });
        const offExit = window.kiln.session.onExit(({ id, exitCode }) => {
          if (id === h.id) out.exited = exitCode;
        });

        await window.kiln.session.input(h.id, 'PING-from-kiln\\n');
        await new Promise(r => setTimeout(r, 800));
        out.received = collected.join('');
        await window.kiln.session.stop(h.id);
        await new Promise(r => setTimeout(r, 300));
        off(); offExit();
        out.inputEcho = out.received.includes('PING-from-kiln');
      } catch (e) {
        out.error = e.message;
      }
      return out;
    })()
  `).catch((e) => ({ outerError: e.message }));
  const pass =
    typeof result.id === 'string' && result.id.length > 0 &&
    result.command === 'cat' &&
    result.inputEcho === true;
  console.log(pass ? '[SESSION] ✅ input→output round-trip PASS' : '[SESSION] ❌ FAIL');
  process.exitCode = pass ? 0 : 1;

  await rm(cwd, { recursive: true, force: true });
  await rm(tempUserData, { recursive: true, force: true });
  app.quit();
});

app.on('window-all-closed', () => app.quit());
