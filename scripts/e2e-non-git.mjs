// scripts/e2e-non-git.mjs — 验证非 git 目录兼容：
// 选一个普通目录（非 git）→ store:addRepo 应自动 git init → 能正常列 worktree / 建 worktree。
import '../out/main/index.js';
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const HARD_TIMEOUT = setTimeout(() => { console.error('[nongit] HARD TIMEOUT'); process.exit(2); }, 40000);
const tempUserData = await mkdtemp(join(tmpdir(), 'kiln-ng-ud-'));
app.setPath('userData', tempUserData);

app.whenReady().then(async () => {
  // 一个普通目录：有文件但不是 git 仓库
  const dir = await mkdtemp(join(tmpdir(), 'plain-project-'));
  await writeFile(join(dir, 'index.js'), "console.log('hi');\n");
  await writeFile(join(dir, 'package.json'), '{"name":"myapp"}\n');

  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../out/preload/index.mjs'),
      sandbox: false, contextIsolation: true, nodeIntegration: false,
    },
  });
  await win.loadFile(join(import.meta.dirname, '../out/renderer/index.html'));

  const result = await win.webContents.executeJavaScript(`
    (async () => {
      const out = { added: false, worktreeCount: 0, newWtCreated: false, error: null };
      try {
        // addRepo：之前会因 "Not a git repository" 抛错，现在应自动 init
        const state = await window.kiln.store.addRepo(${JSON.stringify(dir)});
        out.added = state.repos.some(r => r.path === ${JSON.stringify(dir)});
        // 列 worktree：应至少有 main
        const trees = await window.kiln.git.listWorktrees(${JSON.stringify(dir)});
        out.worktreeCount = trees.length;
        // 建 worktree：应成功（main 分支已诞生）
        await window.kiln.git.addWorktree({ repoPath: ${JSON.stringify(dir)}, branch: 'feat-x', baseRef: 'main' });
        const after = await window.kiln.git.listWorktrees(${JSON.stringify(dir)});
        out.newWtCreated = after.length === trees.length + 1;
      } catch (e) {
        out.error = e.message;
      }
      return out;
    })()
  `).catch((e) => ({ outerError: e.message }));

  console.log('[NON-GIT RESULT]', JSON.stringify(result, null, 2));
  const r = result;
  const pass = r.added === true && r.worktreeCount >= 1 && r.newWtCreated === true && !r.error;
  console.log(pass ? '[NON-GIT] ✅ plain dir auto-initialized, worktrees work' : '[NON-GIT] ❌ FAIL');
  process.exitCode = pass ? 0 : 1;

  clearTimeout(HARD_TIMEOUT);
  await rm(dir, { recursive: true, force: true });
  await rm(dir + '-feat-x', { recursive: true, force: true }).catch(() => {});
  await rm(tempUserData, { recursive: true, force: true });
  app.quit();
});
app.on('window-all-closed', () => app.quit());
