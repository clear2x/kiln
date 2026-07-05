// tests/main/lib/mcp.test.ts
// 端到端测试 kiln-mcp.mjs：spawn MCP server 进程，发 JSON-RPC，验证 spawn_subagents 写信号文件。
// 以及 kiln-mcp 的自降级（Kiln 没响应时自己 git worktree add）。
import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** MCP server 脚本绝对路径。 */
const MCP_PATH = join(process.cwd(), 'resources', 'kiln-mcp.mjs');

/** 发一条 JSON-RPC 到 MCP server 的 stdin，收集一条响应。 */
function runMcpSession(messages: object[], cwd: string, holdMs = 2000): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [MCP_PATH], { cwd });
    const out: string[] = [];
    let buf = '';
    let resolved = 0;
    const need = messages.length;
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* */ }
      resolve(out);
    }, holdMs + 3000); // 兜底超时

    child.stdout.on('data', (d) => {
      buf += d.toString();
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 1);
        if (line.trim()) out.push(line);
        resolved++;
        if (resolved >= need) {
          clearTimeout(timer);
          // 给自降级一点时间再退出
          setTimeout(() => { try { child.kill(); } catch { /* */ } resolve(out); }, holdMs);
        }
      }
    });
    child.stderr.on('data', () => { /* 忽略 stderr */ });
    child.on('error', reject);

    // 逐条发送（带间隔，模拟客户端）
    messages.forEach((m, i) => {
      setTimeout(() => {
        try { child.stdin.write(JSON.stringify(m) + '\n'); } catch { /* */ }
      }, i * 50);
    });
  });
}

describe('kiln-mcp.mjs MCP server', () => {
  it('initialize 返回 serverInfo + tools 能力', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'kiln-mcp-'));
    try {
      const out = await runMcpSession(
        [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }],
        tmp,
      );
      const resp = JSON.parse(out[0]);
      expect(resp.id).toBe(1);
      expect(resp.result.serverInfo.name).toBe('kiln');
      expect(resp.result.capabilities.tools).toBeDefined();
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('tools/list 返回 spawn_subagents 工具', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'kiln-mcp-'));
    try {
      const out = await runMcpSession(
        [
          { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
          { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
        ],
        tmp,
      );
      const listResp = JSON.parse(out.find((l) => l.includes('"id":2')) ?? '{}');
      const toolNames = listResp.result.tools.map((t: { name: string }) => t.name);
      expect(toolNames).toContain('spawn_subagents');
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('tools/call spawn_subagents 写信号文件（Kiln 响应前自降级创建 worktree）', async () => {
    // 造一个 git repo 作为 parent worktree（自降级需要 git worktree add）
    const tmp = await mkdtemp(join(tmpdir(), 'kiln-mcp-'));
    try {
      await execFileAsync('git', ['-C', tmp, 'init', '-b', 'main']);
      await execFileAsync('git', ['-C', tmp, 'config', 'user.email', 'test@kiln.local']);
      await execFileAsync('git', ['-C', tmp, 'config', 'user.name', 'Kiln Test']);
      await writeFile(join(tmp, 'README.md'), 'init');
      await execFileAsync('git', ['-C', tmp, 'add', '.']);
      await execFileAsync('git', ['-C', tmp, 'commit', '-m', 'init']);

      const out = await runMcpSession(
        [
          { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
          {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: { name: 'spawn_subagents', arguments: { tasks: ['前端', '后端', '测试'] } },
          },
        ],
        tmp,
        2500, // 等 1.2s 超时 + 自降级创建
      );
      const callResp = JSON.parse(out.find((l) => l.includes('"id":2')) ?? '{}');
      expect(callResp.result).toBeDefined();
      expect(callResp.result.content[0].text).toMatch(/worktree|派生/);

      // 验证信号文件被写
      const sigDir = join(tmp, '.kiln', 'mcp');
      const signals = await readdir(sigDir).catch(() => [] as string[]);
      const spawnJsons = signals.filter((f) => f.startsWith('spawn-') && f.endsWith('.json'));
      expect(spawnJsons.length).toBeGreaterThan(0);

      // 验证自降级创建了 worktree（Kiln 没运行，超时后 MCP 自己 git worktree add）
      const { stdout: wtList } = await execFileAsync('git', ['-C', tmp, 'worktree', 'list']);
      expect(wtList.split('\n').length).toBeGreaterThanOrEqual(2); // main + 至少一个子
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('空 tasks 数组返回错误', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'kiln-mcp-'));
    try {
      const out = await runMcpSession(
        [
          { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
          {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: { name: 'spawn_subagents', arguments: { tasks: [] } },
          },
        ],
        tmp,
        500,
      );
      const errResp = JSON.parse(out.find((l) => l.includes('"id":2')) ?? '{}');
      expect(errResp.error).toBeDefined();
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
