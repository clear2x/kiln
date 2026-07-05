// scripts/e2e-orchestration.mjs — 验证真实编排：
// 1) 在 worktree 启动一个会读 stdin 的 shell（模拟 agent）
// 2) 用 session:sendToWorktree 按 worktree 路径投递 prompt（不靠 sessionId）
// 3) 确认 agent 收到了 prompt 并回显
// 4) 确认对一个没有活跃会话的 worktree 投递返回 ok:false
import '../out/main/index.js';
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execa } from 'execa';

const HARD_TIMEOUT = setTimeout(() => { console.error('[orch] HARD TIMEOUT'); process.exit(2); }, 45000);
const tempUserData = await mkdtemp(join(tmpdir(), 'kiln-orch-ud-'));
app.setPath('userData', tempUserData);

app.whenReady().then(async () => {
  const repo = await mkdtemp(join(tmpdir(), 'kiln-orch-repo-'));
  await execa('git', ['init', '-b', 'main', repo]);
  await execa('git', ['-C', repo, 'config', 'user.email', 't@t.t']);
  await execa('git', ['-C', repo, 'config', 'user.name', 'T']);
  await writeFile(join(repo, 'a.txt'), 'a');
  await execa('git', ['-C', repo, 'add', '.']);
  await execa('git', ['-C', repo, 'commit', '-qm', 'init']);
  await execa('git', ['-C', repo, 'worktree', 'add', '-b', 'feat', `${repo}-wt`, 'main']);
  const wt = `${repo}-wt`;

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
      const out = { started: false, deliveredToPath: null, sawPrompt: false, emptyWorktreeOk: null };
      try {
        // 一个会读多行 stdin 并回显 ORCHESTRATED:<line> 的 shell
        const script = 'while IFS= read -r line; do echo ORCHESTRATED:$line; done';
        const h = await window.kiln.session.start({ worktreePath: ${JSON.stringify(wt)}, label: 'feat', command: '/bin/sh', args: ['-c', script] });
        out.started = !!h.id;
        const chunks = [];
        const off = window.kiln.session.onData(({ id, data }) => { if (id === h.id) chunks.push(data); });
        await new Promise(r => setTimeout(r, 400));
        // 关键：按 worktree 路径投递（编排路径），不使用 sessionId
        const res = await window.kiln.session.sendToWorktree(${JSON.stringify(wt)}, 'fix-the-bug\\n');
        out.deliveredToPath = res.ok;
        await new Promise(r => setTimeout(r, 400));
        out.sawPrompt = chunks.join('').includes('ORCHESTRATED:fix-the-bug');
        // 对一个没有活跃会话的路径投递 → 应返回 ok:false（不抛错）
        const miss = await window.kiln.session.sendToWorktree('/no/such/worktree', 'x\\n');
        out.emptyWorktreeOk = miss.ok;
        off();
        try { await window.kiln.session.stop(h.id); } catch {}
      } catch (e) {
        out.error = e.message;
      }
      return out;
    })()
  `).catch((e) => ({ outerError: e.message }));

  console.log('[ORCHESTRATION RESULT]', JSON.stringify(result, null, 2));
  const r = result;
  const pass =
    r.started === true &&
    r.deliveredToPath === true &&
    r.sawPrompt === true &&
    r.emptyWorktreeOk === false;
  console.log(pass ? '[ORCHESTRATION] ✅ agent received prompt via sendToWorktree' : '[ORCHESTRATION] ❌ FAIL');
  process.exitCode = pass ? 0 : 1;

  clearTimeout(HARD_TIMEOUT);
  await rm(repo, { recursive: true, force: true });
  await rm(wt, { recursive: true, force: true });
  await rm(tempUserData, { recursive: true, force: true });
  app.quit();
});
app.on('window-all-closed', () => app.quit());
