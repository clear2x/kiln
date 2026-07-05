// src/main/lib/mcp-manager.ts
// MCP 配置注入 + spawn 信号监听。
//
// 三引擎 MCP 注入（按引擎能力分层）：
//   - Claude Code：启动参数 --mcp-config 指向预合并的临时配置（不进 repo、不覆盖用户 MCP）。
//   - Codex：worktree 内 .codex/config.toml 追加 kiln server（无启动参数）。
//   - OpenCode：worktree 内 opencode.json 追加 kiln server（无启动参数）。
//
// spawn 监听：fs.watch 各 worktree 的 .kiln/mcp/ 目录，AI 通过 MCP 工具调用 spawn_subagents
// 时写信号文件，这里读到后写 .done 标记 + 回调（→ 转发到 renderer 调 spawnSubagents）。
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { watch } from 'node:fs';
import { homedir } from 'node:os';
import { KilnChannels } from '../../shared/ipc-channels';

/** 解析 kiln-mcp.mjs 的绝对路径（dev: <cwd>/resources；打包后回退 cwd）。 */
export function kilnMcpPath(): string {
  const devPath = join(app.getAppPath(), 'resources', 'kiln-mcp.mjs');
  if (existsSync(devPath)) return devPath;
  return join(process.cwd(), 'resources', 'kiln-mcp.mjs');
}

/**
 * kiln MCP server 的配置条目（{ command, args, env }）。
 *
 * 关键：用 Electron 二进制（process.execPath）+ ELECTRON_RUN_AS_NODE=1 以「纯 node 模式」运行。
 * 为什么不用系统 node？因为用户机器可能没装 node；Electron 自带完整 node 运行时，dev 和打包后都一致。
 * 为什么必须 ELECTRON_RUN_AS_NODE=1？否则 Electron 以 GUI 进程启动：
 *   - 每个 MCP server 显示一个 dock 图标（泄漏）
 *   - GUI 模式下 cwd/文件操作行为异常（信号文件写失败 → 派生不生效）
 * 该 env 变量是 Electron 官方机制，让其以 node 模式运行（process.type 为 undefined，非 GUI）。
 */
function kilnServerEntry(): { command: string; args: string[]; env: Record<string, string> } {
  return {
    command: process.execPath,
    args: [kilnMcpPath()],
    // ELECTRON_RUN_AS_NODE 必须是字符串；保留 PATH 让 node 能找到依赖。
    env: { ELECTRON_RUN_AS_NODE: '1' },
  };
}

/**
 * 为 Claude Code 预合并 MCP 配置：读用户项目级 .mcp.json（如有）+ 追加 kiln server，
 * 写到 ~/.kiln/mcp/ 下的临时文件，返回要追加到 claude 启动参数的 [--mcp-config, path]。
 * 这样：不进 repo、不覆盖用户 MCP、普通终端的 claude 看不到 kiln。
 */
export async function buildClaudeMcpArgs(worktreePath: string): Promise<string[]> {
  const userConfig: Record<string, unknown> = { mcpServers: {} };
  // 读用户项目级 .mcp.json（注意 Claude 的项目级文件名是 .mcp.json，在 repo 根）
  const mcpJsonPath = join(worktreePath, '.mcp.json');
  try {
    if (existsSync(mcpJsonPath)) {
      const parsed = JSON.parse(await readFile(mcpJsonPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.mcpServers && typeof parsed.mcpServers === 'object') {
        userConfig.mcpServers = parsed.mcpServers;
      }
    }
  } catch {
    /* 解析失败用空配置 */
  }
  // 追加 kiln server（不覆盖用户已有的同名，除非真叫 kiln）
  (userConfig.mcpServers as Record<string, unknown>)['kiln'] = kilnServerEntry();

  // 写临时文件到 ~/.kiln/mcp/
  const tmpDir = join(homedir(), '.kiln', 'mcp');
  await mkdir(tmpDir, { recursive: true });
  const safeName = worktreePath.replace(/[^a-zA-Z0-9]/g, '_').slice(-40);
  const tmpPath = join(tmpDir, `claude-${safeName}.json`);
  await writeFile(tmpPath, JSON.stringify(userConfig, null, 2));
  return ['--mcp-config', tmpPath];
}

/**
 * 为 Codex 在 worktree 写 .codex/config.toml（追加 kiln server，不覆盖用户已有内容）。
 * Codex 用 TOML，key 是 mcp_servers（下划线）。
 */
export async function ensureCodexMcp(worktreePath: string): Promise<void> {
  const cfgPath = join(worktreePath, '.codex', 'config.toml');
  let existing = '';
  try {
    if (existsSync(cfgPath)) existing = await readFile(cfgPath, 'utf8');
  } catch {
    /* 读失败用空 */
  }
  if (existing.includes('[mcp_servers.kiln]')) return; // 已含，幂等
  const entry = kilnServerEntry();
  const tomlSection = [
    '',
    '# Added by Kiln — AI 并行派生工具（可安全删除）',
    '[mcp_servers.kiln]',
    `command = "${entry.command}"`,
    `args = ${JSON.stringify(entry.args)}`,
    '',
  ].join('\n');
  try {
    await mkdir(join(worktreePath, '.codex'), { recursive: true });
    await writeFile(cfgPath, existing + tomlSection);
  } catch {
    /* 写失败静默 */
  }
}

/**
 * 为 OpenCode 在 worktree 写/追加 opencode.json 的 kiln server。
 */
export async function ensureOpenCodeMcp(worktreePath: string): Promise<void> {
  const cfgPath = join(worktreePath, 'opencode.json');
  let cfg: Record<string, unknown> = {};
  try {
    if (existsSync(cfgPath)) cfg = JSON.parse(await readFile(cfgPath, 'utf8'));
  } catch {
    /* 解析失败用空 */
  }
  const servers = (cfg.mcp ?? {}) as Record<string, unknown>;
  if (servers.kiln) return; // 已含，幂等
  servers.kiln = { ...kilnServerEntry(), enabled: true };
  cfg.mcp = servers;
  try {
    await writeFile(cfgPath, JSON.stringify(cfg, null, 2));
  } catch {
    /* 写失败静默 */
  }
}

/** 已在监听的目录集合，避免重复 watch。 */
const watchedDirs = new Set<string>();

/**
 * 监听某 worktree 的 .kiln/mcp/ 目录，发现信号文件 →
 * 写 .done 标记（spawn/decision 需要）+ 转发到渲染窗口。
 * 支持的信号前缀：spawn- / report- / progress- / decision-
 */
export function watchWorktreeSpawns(worktreePath: string): void {
  const dir = join(worktreePath, '.kiln', 'mcp');
  if (watchedDirs.has(dir)) return;
  watchedDirs.add(dir);
  // 确保目录存在
  mkdir(dir, { recursive: true }).catch(() => {});
  // 启动时先扫一遍（可能有遗留信号）
  void processPendingSignals(dir);
  try {
    watch(dir, (_evt, filename) => {
      if (!filename || !filename.endsWith('.json')) return;
      if (filename.startsWith('spawn-')) {
        void processOneSignal(dir, filename);
      } else if (filename.startsWith('report-')) {
        void processReportSignal(dir, filename);
      } else if (filename.startsWith('progress-')) {
        void processProgressSignal(dir, filename);
      } else if (filename.startsWith('decision-')) {
        void processDecisionSignal(dir, filename);
      }
    });
  } catch {
    /* 目录不存在或无权限，下次 session.start 会重建 */
  }
}

/** 处理目录里所有待处理的信号文件。 */
async function processPendingSignals(dir: string): Promise<void> {
  try {
    const files = await readdir(dir);
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      if (f.startsWith('spawn-')) await processOneSignal(dir, f);
      else if (f.startsWith('report-')) await processReportSignal(dir, f);
      else if (f.startsWith('progress-')) await processProgressSignal(dir, f);
      else if (f.startsWith('decision-')) await processDecisionSignal(dir, f);
    }
  } catch {
    /* 目录不存在 */
  }
}

/** 处理单个信号文件：读请求 → 写 .done → 转发到 renderer。 */
async function processOneSignal(dir: string, filename: string): Promise<void> {
  const sigPath = join(dir, filename);
  const donePath = join(dir, filename.replace(/\.json$/, '.done'));
  if (existsSync(donePath)) return; // 已处理
  try {
    const req = JSON.parse(await readFile(sigPath, 'utf8'));
    const { parentPath, tasks } = req;
    if (typeof parentPath === 'string' && Array.isArray(tasks) && tasks.length > 0) {
      // 写 .done 标记（让 MCP server 知道 Kiln 接管了）
      await writeFile(donePath, JSON.stringify({ handled: true, created: tasks.length }));
      // 转发到所有渲染窗口
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send(KilnChannels.SPAWN_REQUEST, { parentPath, tasks });
      }
    }
  } catch (e) {
    // 解析失败：写 .done 标记让 MCP server 知道被处理了（避免它无限等待），并记录错误
    try {
      await writeFile(donePath, JSON.stringify({ handled: false, error: String(e) }));
    } catch {
      /* 写 done 也失败就没办法了 */
    }
    console.error('[MCP] 信号文件解析失败:', sigPath, String(e));
  }
}

/** 处理 report-*.json：子 agent 汇报完成。转发到渲染窗口。 */
async function processReportSignal(dir: string, filename: string): Promise<void> {
  const sigPath = join(dir, filename);
  const donePath = join(dir, filename.replace(/\.json$/, '.done'));
  if (existsSync(donePath)) return;
  try {
    const req = JSON.parse(await readFile(sigPath, 'utf8'));
    await writeFile(donePath, JSON.stringify({ handled: true })); // report_done 不需等待——直接标记
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(KilnChannels.REPORT_DONE, req);
    }
  } catch (e) {
    console.error('[MCP] report 信号解析失败:', sigPath, String(e));
  }
}

/** 处理 progress-*.json：子 agent 进度汇报（fire-and-forget）。 */
async function processProgressSignal(dir: string, filename: string): Promise<void> {
  const sigPath = join(dir, filename);
  const donePath = join(dir, filename.replace(/\.json$/, '.done'));
  if (existsSync(donePath)) return;
  try {
    const req = JSON.parse(await readFile(sigPath, 'utf8'));
    await writeFile(donePath, JSON.stringify({ handled: true }));
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(KilnChannels.REPORT_PROGRESS, req);
    }
  } catch (e) {
    console.error('[MCP] progress 信号解析失败:', sigPath, String(e));
  }
}

/** 处理 decision-*.json：子 agent 请求决策。转发到渲染窗口，等 lead 回复后写 .done。
 *  这里只转发请求——回复（写 decision-*.done with {reply}）由渲染窗口的 Patrol/编排逻辑调用 IPC 完成。 */
async function processDecisionSignal(dir: string, filename: string): Promise<void> {
  const sigPath = join(dir, filename);
  const donePath = join(dir, filename.replace(/\.json$/, '.done'));
  if (existsSync(donePath)) return;
  try {
    const req = JSON.parse(await readFile(sigPath, 'utf8'));
    // 不立即写 .done——等 lead 回复后再写（通过 replyDecision IPC）
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(KilnChannels.REQUEST_DECISION, req);
    }
  } catch (e) {
    console.error('[MCP] decision 信号解析失败:', sigPath, String(e));
  }
}

/** lead 回复子 agent 的决策请求：写 decision-*.done（含 reply）。
 *  由渲染窗口的编排逻辑（PatrolMonitor 或手动）调用 IPC 触发。 */
export async function replyDecision(worktreePath: string, ts: string, reply: string): Promise<void> {
  const dir = join(worktreePath, '.kiln', 'mcp');
  const donePath = join(dir, `decision-${ts}.done`);
  try {
    await writeFile(donePath, JSON.stringify({ handled: true, reply }));
  } catch {
    /* 写失败也无妨——MCP server 超时后会自主降级 */
  }
}

/** 根据命令名判断引擎类型。 */
export function detectEngine(command: string): 'claude' | 'codex' | 'opencode' | 'other' {
  const c = command.toLowerCase();
  if (c.includes('claude')) return 'claude';
  if (c.includes('codex')) return 'codex';
  if (c.includes('opencode')) return 'opencode';
  return 'other';
}
