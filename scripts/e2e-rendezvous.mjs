// scripts/e2e-rendezvous.mjs — 验证 Rendezvous floor-control：
// 在 2 个 worktree 各启动一个会回显的 agent，模拟房间"轮流发言"——
// 通过 sendToWorktree 依次给每个 agent 投递 prompt，确认各自收到并回显（区分来源）。
import '../out/main/index.js';
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execa } from 'execa';

const HARD_TIMEOUT = setTimeout(() => { console.error('[rendezvous] HARD TIMEOUT'); process.exit(2); }, 45000);
const tempUserData = await mkdtemp(join(tmpdir(), 'kiln-rdv-ud-'));
app.setPath('userData', tempUserData);

app.whenReady().then(async () => {
  const repo = await mkdtemp(join(tmpdir(), 'kiln-rdv-repo-'));
  await execa('git', ['init', '-b', 'main', repo]);
  await execa('git', ['-C', repo, 'config', 'user.email', 't@t.t']);
  await execa('git', ['-C', repo, 'config', 'user.name', 'T']);
  await writeFile(join(repo, 'a.txt'), 'a');
  await execa('git', ['-C', repo, 'add', '.']);
  await execa('git', ['-C', repo, 'commit', '-qm', 'init']);
  // 两个 worktree
  const wt1 = `${repo}-wt-a`;
  const wt2 = `${repo}-wt-b`;
  await execa('git', ['-C', repo, 'worktree', 'add', '-b', 'agent-a', wt1, 'main']);
  await execa('git', ['-C', repo, 'worktree', 'add', '-b', 'agent-b', wt2, 'main']);
  // 每个 worktree 放一个标记文件，agent 会 cat 它，用来区分"谁在说话"
  await writeFile(join(wt1, 'who.txt'), 'I-AM-AGENT-A');
  await writeFile(join(wt2, 'who.txt'), 'I-AM-AGENT-B');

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
      const out = { aStarted: false, bStarted: false, aGotFloor: false, bGotFloor: false, sawA: false, sawB: false, error: null };
      try {
        // 两个 agent：各自回显输入 + cat who.txt（区分身份）
        const script = (label) => 'echo ' + label + ':READY; while IFS= read -r line; do echo ' + label + ':SAYS:$line; cat who.txt; done';
        const ha = await window.kiln.session.start({ worktreePath: ${JSON.stringify(wt1)}, label: 'agent-a', command: '/bin/sh', args: ['-c', script('A')] });
        const hb = await window.kiln.session.start({ worktreePath: ${JSON.stringify(wt2)}, label: 'agent-b', command: '/bin/sh', args: ['-c', script('B')] });
        out.aStarted = !!ha.id; out.bStarted = !!hb.id;
        // 各自的输出缓冲
        const buf = { a: [], b: [] };
        const off = window.kiln.session.onData(({ id, data }) => {
          if (id === ha.id) buf.a.push(data);
          if (id === hb.id) buf.b.push(data);
        });
        await new Promise(r => setTimeout(r, 400));
        // round-robin：先给 A 发言权，再给 B
        const ra = await window.kiln.session.sendToWorktree(${JSON.stringify(wt1)}, 'hello-from-floor\\n');
        out.aGotFloor = ra.ok;
        await new Promise(r => setTimeout(r, 500));
        const rb = await window.kiln.session.sendToWorktree(${JSON.stringify(wt2)}, 'hello-from-floor\\n');
        out.bGotFloor = rb.ok;
        await new Promise(r => setTimeout(r, 500));
        const aText = buf.a.join(''), bText = buf.b.join('');
        out.sawA = aText.includes('A:SAYS:hello-from-floor') && aText.includes('I-AM-AGENT-A');
        out.sawB = bText.includes('B:SAYS:hello-from-floor') && bText.includes('I-AM-AGENT-B');
        off();
        try { await window.kiln.session.stop(ha.id); await window.kiln.session.stop(hb.id); } catch {}
      } catch (e) {
        out.error = e.message;
      }
      return out;
    })()
  `).catch((e) => ({ outerError: e.message }));

  console.log('[RENDEZVOUS RESULT]', JSON.stringify(result, null, 2));
  const r = result;
  const pass =
    r.aStarted && r.bStarted && r.aGotFloor && r.bGotFloor && r.sawA && r.sawB && !r.error;
  console.log(pass ? '[RENDEZVOUS] ✅ floor-control dispatches reach each agent distinctly' : '[RENDEZVOUS] ❌ FAIL');
  process.exitCode = pass ? 0 : 1;

  clearTimeout(HARD_TIMEOUT);
  await rm(repo, { recursive: true, force: true });
  await rm(wt1, { recursive: true, force: true });
  await rm(wt2, { recursive: true, force: true });
  await rm(tempUserData, { recursive: true, force: true });
  app.quit();
});
app.on('window-all-closed', () => app.quit());
