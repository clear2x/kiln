// scripts/e2e-features.mjs — 验证新功能：toolkit 执行 + session 历史 + 通知数据流。
import '../out/main/index.js';
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execa } from 'execa';

const tempUserData = await mkdtemp(join(tmpdir(), 'kiln-feat-ud-'));
app.setPath('userData', tempUserData);

app.whenReady().then(async () => {
  const repo = await mkdtemp(join(tmpdir(), 'kiln-feat-repo-'));
  await execa('git', ['init', '-b', 'main', repo]);
  await execa('git', ['-C', repo, 'config', 'user.email', 't@t.t']);
  await execa('git', ['-C', repo, 'config', 'user.name', 'T']);
  await writeFile(join(repo, 'r.txt'), 'r');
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
  await new Promise((r) => setTimeout(r, 800));

  const repoLit = JSON.stringify(repo);
  const result = await win.webContents
    .executeJavaScript(
      `
    (async () => {
      const out = {};
      try {
        // 1) toolkit: builtin 列表
        const actions = await window.kiln.toolkit.builtin();
        out.builtinCount = actions.length;
        out.hasStatus = actions.some(a => a.id === 'status');

        // 2) toolkit: 执行 git log（在 repo 里）
        const r = await window.kiln.toolkit.run({ worktreePath: ${repoLit}, command: 'git', args: ['log', '--oneline'] });
        out.toolkitExit = r.exitCode;
        out.toolkitOutputHasInit = r.stdout.includes('init');

        // 3) session 历史 + 退出事件：先订阅退出，再启动会话
        const exits = [];
        const off = window.kiln.session.onExit((e) => exits.push(e));
        const h = await window.kiln.session.start({ worktreePath: ${repoLit}, label: 'hist-test', command: '/bin/sh', args: ['-c', 'echo HISTORY-MARKER; exit 0'] });
        await new Promise(r => setTimeout(r, 800));
        off();
        const hist = await window.kiln.session.getHistory(h.id);
        out.historyHasMarker = hist.includes('HISTORY-MARKER');
        const ev = exits.find(e => e.id === h.id);
        out.exitEventLabel = ev?.label;
        out.exitEventCode = ev?.exitCode;
      } catch (e) {
        out.error = e.message;
      }
      return out;
    })()
  `,
    )
    .catch((e) => ({ outerError: e.message }));

  console.log('[FEATURES RESULT]', JSON.stringify(result, null, 2));
  const r = result;
  const pass =
    r.builtinCount > 0 &&
    r.hasStatus === true &&
    r.toolkitExit === 0 &&
    r.toolkitOutputHasInit === true &&
    r.historyHasMarker === true &&
    r.exitEventLabel === 'hist-test' &&
    r.exitEventCode === 0;
  console.log(pass ? '[FEATURES] ✅ toolkit + history + notifications' : '[FEATURES] ❌ FAIL');
  process.exitCode = pass ? 0 : 1;

  await rm(repo, { recursive: true, force: true });
  await rm(tempUserData, { recursive: true, force: true });
  app.quit();
});

app.on('window-all-closed', () => app.quit());
