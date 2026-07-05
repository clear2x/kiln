// scripts/e2e-refine.mjs — 验证 UI 精修与新功能：
// 1) 命令面板 ⌘K 可打开（DOM 出现输入框）
// 2) worktree label 重命名持久化（setLabel IPC 往返）
import '../out/main/index.js';
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execa } from 'execa';

const tempUserData = await mkdtemp(join(tmpdir(), 'kiln-refine-ud-'));
app.setPath('userData', tempUserData);

app.whenReady().then(async () => {
  const repo = await mkdtemp(join(tmpdir(), 'kiln-refine-repo-'));
  await execa('git', ['init', '-b', 'main', repo]);
  await execa('git', ['-C', repo, 'config', 'user.email', 't@t.t']);
  await execa('git', ['-C', repo, 'config', 'user.name', 'T']);
  await writeFile(join(repo, 'r.txt'), 'r');
  await execa('git', ['-C', repo, 'add', '.']);
  await execa('git', ['-C', repo, 'commit', '-qm', 'init']);
  await execa('git', ['-C', repo, 'worktree', 'add', '-b', 'feat-x', `${repo}-wt`, 'main']);
  const wt = `${repo}-wt`;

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
  const wtLit = JSON.stringify(wt);
  const result = await win.webContents
    .executeJavaScript(
      `
    (async () => {
      const out = { paletteOpened: false, labelSet: false, labelRoundtrip: false };
      try {
        // 预置仓库 + worktree + agent 命令
        await window.kiln.store.setAgentConfig({ command: '/bin/sh', args: ['-c', 'echo hi; sleep 5'] });
        await window.kiln.store.addRepo(${repoLit});
        await window.kiln.git.addWorktree({ repoPath: ${repoLit}, branch: 'feat-y', baseRef: 'main' });
        location.reload();
      } catch (e) {
        out.error = 'setup: ' + e.message;
      }
      return 'reloading';
    })()
  `,
    )
    .catch((e) => ({ outerError: e.message }));

  // 等重新加载 + init + 会话启动（带重试，等 TitleBar 按钮出现）
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 600));
    const ready = await win.webContents.executeJavaScript(
      `Array.from(document.querySelectorAll('button')).some(b => /palette/i.test(b.title || ''))`,
    ).catch(() => false);
    if (ready) break;
  }

  // 用真实键盘事件触发 ⌘K 打开命令面板
  win.focus();
  win.webContents.focus();
  await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }))`);
  await new Promise((r) => setTimeout(r, 500));

  const final = await win.webContents
    .executeJavaScript(
      `
    (async () => {
      const out = { paletteRendered: false, labelSet: false, labelRoundtrip: false, terminalRendered: false, wtCount: 0 };
      try {
        // 1) 终端渲染
        out.terminalRendered = document.querySelectorAll('.xterm').length > 0;
        out.wtCount = document.querySelectorAll('.xterm').length;

        // 2) 命令面板：用真实键盘事件（sendInputEvent 已在主脚本注入 ⌘K），
        //    这里验证面板已渲染
        out.paletteRendered = !!(document.querySelector('input[placeholder*="command"]') || document.querySelector('input[placeholder*="Type"]'));

        // 3) label 持久化
        const st = await window.kiln.store.setLabel(${wtLit}, 'My Custom Session');
        out.labelSet = st.labels?.[${wtLit}] === 'My Custom Session';
        const st2 = await window.kiln.store.getState();
        out.labelRoundtrip = st2.labels?.[${wtLit}] === 'My Custom Session';
      } catch (e) {
        out.error = e.message;
      }
      return out;
    })()
  `,
    )
    .catch((e) => ({ outerError: e.message }));

  console.log('[REFINE RESULT]', JSON.stringify(final, null, 2));
  const r = final;
  const pass =
    r.paletteRendered === true &&
    r.labelSet === true &&
    r.labelRoundtrip === true &&
    r.terminalRendered === true;
  console.log(pass ? '[REFINE] ✅ command palette + label persistence + terminals' : '[REFINE] ❌ FAIL');
  process.exitCode = pass ? 0 : 1;

  await rm(repo, { recursive: true, force: true });
  await rm(wt, { recursive: true, force: true });
  await rm(tempUserData, { recursive: true, force: true });
  app.quit();
});

app.on('window-all-closed', () => app.quit());
