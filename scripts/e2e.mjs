// scripts/e2e.mjs — 端到端验证主流程。
// 关键：先 import 打包后的主进程（它会注册所有 IPC handlers，并因 KILN_E2E=1 不自动开窗），
// 再为本脚本注册一个 app.whenReady 回调来驱动测试。
import '../out/main/index.js';
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execa } from 'execa';

// 使用独立的 userData 目录，保证 store 从空状态开始（不污染用户真实数据）
const tempUserData = await mkdtemp(join(tmpdir(), 'kiln-userdata-'));
app.setPath('userData', tempUserData);
// getStore() 在主进程 import 时已惰性求值于首次调用，需在 ready 前设置路径

app.whenReady().then(async () => {
  // 造一个真实 git 仓库
  const repo = await mkdtemp(join(tmpdir(), 'kiln-e2e-'));
  await execa('git', ['init', '-b', 'main', repo]);
  await execa('git', ['-C', repo, 'config', 'user.email', 't@t.t']);
  await execa('git', ['-C', repo, 'config', 'user.name', 'T']);
  await writeFile(join(repo, 'README.md'), 'hi');
  await execa('git', ['-C', repo, 'add', '.']);
  await execa('git', ['-C', repo, 'commit', '-qm', 'init']);
  console.log('[setup] repo at', repo);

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
  const result = await win.webContents.executeJavaScript(`
    (async () => {
      const out = {};
      const st = await window.kiln.store.addRepo(${repoLit});
      out.addedRepoCount = st.repos.length;
      const before = await window.kiln.git.listWorktrees(${repoLit});
      out.worktreesBefore = before.map(t => t.branch);
      out.defaultBranch = await window.kiln.git.defaultBranch(${repoLit});
      const created = await window.kiln.git.addWorktree({ repoPath: ${repoLit}, branch: 'feat-x', baseRef: 'main' });
      out.createdBranch = created.branch;
      const after = await window.kiln.git.listWorktrees(${repoLit});
      out.worktreesAfter = after.map(t => t.branch);
      out.status = await window.kiln.git.status(created.path);
      const removed = await window.kiln.git.removeWorktree({ repoPath: ${repoLit}, path: created.path, force: true });
      out.removed = removed;
      const final = await window.kiln.git.listWorktrees(${repoLit});
      out.worktreesFinal = final.map(t => t.branch);
      return out;
    })()
  `);

  console.log('[E2E RESULT]', JSON.stringify(result, null, 2));
  const r = result;
  const pass =
    r.addedRepoCount === 1 &&
    JSON.stringify(r.worktreesBefore) === JSON.stringify(['main']) &&
    r.defaultBranch === 'main' &&
    r.createdBranch === 'feat-x' &&
    r.worktreesAfter.includes('feat-x') &&
    r.removed.ok === true &&
    JSON.stringify(r.worktreesFinal) === JSON.stringify(['main']);
  console.log(pass ? '[E2E] ✅ ALL PASS' : '[E2E] ❌ FAIL');
  process.exitCode = pass ? 0 : 1;

  await rm(repo, { recursive: true, force: true });
  await rm(tempUserData, { recursive: true, force: true });
  app.quit();
});

app.on('window-all-closed', () => app.quit());
