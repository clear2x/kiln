// scripts/e2e-ui-session.mjs — 真实 UI 路径验证：
// 加载应用 → 通过 store 添加仓库 → 创建 worktree → TerminalGrid 自动为每个 worktree
// 启动会话 → 验证 xterm DOM 里出现了会话输出（agent 的工作目录提示等）。
import '../out/main/index.js';
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execa } from 'execa';

const tempUserData = await mkdtemp(join(tmpdir(), 'kiln-ui-ud-'));
app.setPath('userData', tempUserData);

app.whenReady().then(async () => {
  // 真实仓库
  const repo = await mkdtemp(join(tmpdir(), 'kiln-ui-repo-'));
  await execa('git', ['init', '-b', 'main', repo]);
  await execa('git', ['-C', repo, 'config', 'user.email', 't@t.t']);
  await execa('git', ['-C', repo, 'config', 'user.name', 'T']);
  await writeFile(join(repo, 'r.txt'), 'r');
  await execa('git', ['-C', repo, 'add', '.']);
  await execa('git', ['-C', repo, 'commit', '-qm', 'init']);

  // 用一个产生持续输出的 agent：sh -c 'while sleep 1; do echo tick; done'
  // 但我们的 session 用 store 里的 command。先把 command 设成这个脚本壳。
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 800,
    webPreferences: {
      preload: join(import.meta.dirname, '../out/preload/index.mjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  await win.loadFile(join(import.meta.dirname, '../out/renderer/index.html'));
  // 等 React init
  await new Promise((r) => setTimeout(r, 1000));

  const repoLit = JSON.stringify(repo);
  const result = await win.webContents
    .executeJavaScript(
      `
    (async () => {
      const out = { added: false, worktrees: 0, terminalRendered: false, sessionOutput: false };
      try {
        // 1) 设 agent 命令为一个会持续打印的 shell 脚本
        await window.kiln.store.setAgentConfig({ command: '/bin/sh', args: ['-c', 'echo AGENT-RUNNING-HERE; for i in 1 2 3; do echo tick-$i; sleep 0.5; done'] });
        // 2) 通过真实 IPC 持久化添加仓库 + 创建 worktree（这样 reload 后 init 会加载）
        await window.kiln.store.addRepo(${repoLit});
        await window.kiln.git.addWorktree({ repoPath: ${repoLit}, branch: 'feat-ui', baseRef: 'main' });
        const trees = await window.kiln.git.listWorktrees(${repoLit});
        out.worktrees = trees.length;
        out.added = true;
      } catch (e) {
        out.error = 'setup: ' + e.message;
        return out;
      }
      // 3) 重新加载窗口，让渲染端 init() 加载持久化的仓库并渲染 TerminalGrid
      location.reload();
      return 'reloading';
    })()
  `,
    )
    .catch((e) => ({ outerError: e.message }));

  // 等重新加载 + init + 会话启动
  await new Promise((r) => setTimeout(r, 5000));

  // reload 后执行上下文失效，重新查询 DOM
  const final = await win.webContents
    .executeJavaScript(
      `
    (async () => {
      const out = { terminalRendered: false, sessionOutput: false, rowsSample: '', xtermCount: 0, selectedRepo: null };
      const xtermEls = document.querySelectorAll('.xterm');
      out.xtermCount = xtermEls.length;
      out.terminalRendered = xtermEls.length > 0;
      const rowsText = Array.from(document.querySelectorAll('.xterm-rows span, .xterm-rows div'))
        .map(e => e.textContent || '').join(' ');
      out.sessionOutput = rowsText.includes('AGENT-RUNNING-HERE') || rowsText.includes('tick-');
      out.rowsSample = rowsText.slice(0, 200);
      return out;
    })()
  `,
    )
    .catch((e) => ({ outerError: e.message }));

  const combined = { ...result, ...final };

  console.log('[UI SESSION RESULT]', JSON.stringify(combined, null, 2));
  const r = combined;
  // reload 后的真实渲染结果才是判定依据（added/worktrees 来自 reload 前的 setup）
  const pass =
    r.terminalRendered === true &&
    r.sessionOutput === true &&
    r.xtermCount === 2; // 每个 worktree 一个真实 xterm 终端
  console.log(pass ? '[UI SESSION] ✅ 2 real terminals rendered with live agent output' : '[UI SESSION] ❌ FAIL');
  process.exitCode = pass ? 0 : 1;

  await rm(repo, { recursive: true, force: true });
  await rm(tempUserData, { recursive: true, force: true });
  app.quit();
});

app.on('window-all-closed', () => app.quit());
