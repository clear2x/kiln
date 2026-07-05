// scripts/e2e-diff.mjs — 验证 diff IPC（stat/text/ahead）在真实 git 仓库上工作。
// PR 创建需 gh 认证，这里只验证 IPC 注册与调用不崩（pr:view 在无 gh 时返回 null）。
import '../out/main/index.js';
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execa } from 'execa';

const tempUserData = await mkdtemp(join(tmpdir(), 'kiln-diff-ud-'));
app.setPath('userData', tempUserData);

app.whenReady().then(async () => {
  const repo = await mkdtemp(join(tmpdir(), 'kiln-diff-repo-'));
  await execa('git', ['init', '-b', 'main', repo]);
  await execa('git', ['-C', repo, 'config', 'user.email', 't@t.t']);
  await execa('git', ['-C', repo, 'config', 'user.name', 'T']);
  await writeFile(join(repo, 'keep.txt'), 'init\n');
  await execa('git', ['-C', repo, 'add', '.']);
  await execa('git', ['-C', repo, 'commit', '-qm', 'init']);
  // 制造改动：修改 + 新增
  await writeFile(join(repo, 'keep.txt'), 'changed\n');
  await writeFile(join(repo, 'new.txt'), 'brand new\n');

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

  const repoLit = JSON.stringify(repo);
  const result = await win.webContents
    .executeJavaScript(
      `
    (async () => {
      const out = { statFiles: 0, hasKeep: false, hasNew: false, additions: 0, hasDiffText: false, ahead: null, prView: 'NOTCALLED' };
      try {
        const stat = await window.kiln.diff.stat(${repoLit});
        out.statFiles = stat.files.length;
        out.hasKeep = stat.files.some(f => f.path === 'keep.txt');
        out.hasNew = stat.files.some(f => f.path === 'new.txt');
        out.additions = stat.totalAdditions;
        const text = await window.kiln.diff.text(${repoLit}, { file: 'keep.txt' });
        out.hasDiffText = text.includes('diff --git') && text.includes('keep.txt');
        out.ahead = await window.kiln.diff.ahead(${repoLit});
        // pr:view 在无 gh 时应返回 null（不崩）
        out.prView = await window.kiln.pr.view(${repoLit});
      } catch (e) {
        out.error = e.message;
      }
      return out;
    })()
  `,
    )
    .catch((e) => ({ outerError: e.message }));

  console.log('[DIFF RESULT]', JSON.stringify(result, null, 2));
  const r = result;
  const pass =
    r.statFiles === 2 &&
    r.hasKeep === true &&
    r.hasNew === true &&
    r.additions > 0 &&
    r.hasDiffText === true &&
    r.prView === null; // 无 gh → null（证明 IPC 不崩）
  console.log(pass ? '[DIFF] ✅ diff IPC works end-to-end' : '[DIFF] ❌ FAIL');
  process.exitCode = pass ? 0 : 1;

  await rm(repo, { recursive: true, force: true });
  await rm(tempUserData, { recursive: true, force: true });
  app.quit();
});

app.on('window-all-closed', () => app.quit());
