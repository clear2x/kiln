// scripts/e2e-session-full.mjs — 完整 session 验证：在真实 worktree 内 spawn 一个 shell，
// 它先打印 marker，然后读取一行输入并回显 got:<input>。验证：
// 1) 输出流到达渲染端并包含 marker
// 2) 写入输入后回显到达
// 3) 进程退出事件到达
import '../out/main/index.js';
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execa } from 'execa';

const tempUserData = await mkdtemp(join(tmpdir(), 'kiln-full-ud-'));
app.setPath('userData', tempUserData);

app.whenReady().then(async () => {
  // 造一个真实 git 仓库 + worktree
  const repo = await mkdtemp(join(tmpdir(), 'kiln-full-repo-'));
  await execa('git', ['init', '-b', 'main', repo]);
  await execa('git', ['-C', repo, 'config', 'user.email', 't@t.t']);
  await execa('git', ['-C', repo, 'config', 'user.name', 'T']);
  await writeFile(join(repo, 'a.txt'), 'a');
  await execa('git', ['-C', repo, 'add', '.']);
  await execa('git', ['-C', repo, 'commit', '-qm', 'init']);
  await execa('git', ['-C', repo, 'worktree', 'add', '-b', 'feat', `${repo}-wt`, 'main']);
  const wt = `${repo}-wt`;
  await writeFile(join(wt, 'marker.txt'), 'I am in the worktree');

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
      const out = { sawMarker: false, sawEcho: false, exitedCode: null, pwdHasMarker: false };
      try {
        // 启动一个交互 shell 脚本：打印 marker，读一行，回显，退出
        const script = 'echo MARKER-START; IFS= read -r line; echo got:$line; cat marker.txt; exit 7';
        const h = await window.kiln.session.start({ worktreePath: ${JSON.stringify(wt)}, label: 'feat', command: '/bin/sh', args: ['-c', script] });
        const chunks = [];
        const off = window.kiln.session.onData(({ id, data }) => { if (id === h.id) chunks.push(data); });
        const offExit = window.kiln.session.onExit(({ id, exitCode }) => { if (id === h.id) out.exitedCode = exitCode; });
        // 等 marker 输出
        await new Promise(r => setTimeout(r, 500));
        const sofar = chunks.join('');
        out.sawMarker = sofar.includes('MARKER-START');
        // 写入输入
        await window.kiln.session.input(h.id, 'hello-agent\\n');
        await new Promise(r => setTimeout(r, 500));
        const all = chunks.join('');
        out.sawEcho = all.includes('got:hello-agent');
        out.pwdHasMarker = all.includes('I am in the worktree');
        await new Promise(r => setTimeout(r, 400));
        off(); offExit();
      } catch (e) {
        out.error = e.message;
      }
      return out;
    })()
  `,
    )
    .catch((e) => ({ outerError: e.message }));

  console.log('[FULL SESSION RESULT]', JSON.stringify(result, null, 2));
  const r = result;
  const pass =
    r.sawMarker === true &&
    r.sawEcho === true &&
    r.pwdHasMarker === true &&
    r.exitedCode === 7;
  console.log(pass ? '[FULL SESSION] ✅ PASS' : '[FULL SESSION] ❌ FAIL');
  process.exitCode = pass ? 0 : 1;

  await rm(repo, { recursive: true, force: true });
  await rm(wt, { recursive: true, force: true });
  await rm(tempUserData, { recursive: true, force: true });
  app.quit();
});

app.on('window-all-closed', () => app.quit());
