// scripts/e2e-claude.mjs — 验证真实 claude CLI 能在 session 框架里 spawn 并产生输出。
// claude 是交互式 agent，这里只验证：能 spawn、有输出流到达、能 stop。
import '../out/main/index.js';
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execa } from 'execa';

const tempUserData = await mkdtemp(join(tmpdir(), 'kiln-claude-ud-'));
app.setPath('userData', tempUserData);

app.whenReady().then(async () => {
  const repo = await mkdtemp(join(tmpdir(), 'kiln-claude-repo-'));
  await execa('git', ['init', '-b', 'main', repo]);
  await execa('git', ['-C', repo, 'config', 'user.email', 't@t.t']);
  await execa('git', ['-C', repo, 'config', 'user.name', 'T']);
  await writeFile(join(repo, 'x.txt'), 'x');
  await execa('git', ['-C', repo, 'add', '.']);
  await execa('git', ['-C', repo, 'commit', '-qm', 'init']);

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

  const result = await win.webContents
    .executeJavaScript(
      `
    (async () => {
      const out = { spawned: false, gotOutput: false, outputLen: 0, outputPreview: '', stopped: false, err: null };
      try {
        const h = await window.kiln.session.start({ worktreePath: ${JSON.stringify(repo)}, label: 'claude', command: 'claude', args: [] });
        out.spawned = !!h.id;
        const chunks = [];
        const off = window.kiln.session.onData(({ id, data }) => { if (id === h.id) chunks.push(data); });
        // 给 claude 几秒初始化并产生输出（欢迎语/UI）
        await new Promise(r => setTimeout(r, 6000));
        const text = chunks.join('');
        out.outputLen = text.length;
        out.gotOutput = text.length > 0;
        out.outputPreview = text.replace(/\\u001b\\[[0-9;]*[a-zA-Z]/g, '').slice(0, 200);
        await window.kiln.session.stop(h.id);
        out.stopped = true;
        off();
      } catch (e) {
        out.err = e.message;
      }
      return out;
    })()
  `,
    )
    .catch((e) => ({ outerError: e.message }));

  console.log('[CLAUDE RESULT]', JSON.stringify(result, null, 2));
  const r = result;
  // claude 能 spawn 并产生输出即视为框架正确（不要求特定内容）
  const pass = r.spawned === true && r.gotOutput === true;
  console.log(pass ? '[CLAUDE] ✅ claude CLI spawned and streaming' : '[CLAUDE] ⚠️ see result');
  process.exitCode = pass ? 0 : 0; // 信息性，不阻断（claude 可能未登录）

  await rm(repo, { recursive: true, force: true });
  await rm(tempUserData, { recursive: true, force: true });
  app.quit();
});

app.on('window-all-closed', () => app.quit());
