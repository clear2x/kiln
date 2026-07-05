#!/usr/bin/env node
// resources/kiln-mcp.mjs
// Kiln MCP server —— 暴露 spawn_subagents 工具，让 AI（Claude Code / Codex / OpenCode）
// 把「派生独立 worktree 子 agent」当结构化工具调用（比文本协议可靠得多）。
//
// 传输：stdio 上的 JSON-RPC 2.0（MCP 协议子集）。零依赖、纯 Node，便于随包发布。
// 被各 AI 引擎当子进程 spawn，cwd = worktree 路径。
//
// 调用 spawn_subagents 时的流程：
//   1. 写信号文件 <cwd>/.kiln/mcp/spawn-<ts>.json（含 parentPath=cwd + tasks）。
//   2. 短暂等待（最多 ~1.2s）Kiln 写回 .done 标记 → 走 Kiln 创建（带 prompt 投递、UI 实时刷新）。
//   3. 超时无响应（Kiln 没运行）→ 自降级：MCP server 自己 git worktree add 创建，
//      保证 AI 调用不空手而归；Kiln 启动后扫描 worktree 纳入管理。
//
// 引擎兼容：stdio MCP 是三引擎共同基线。配置注入由 Kiln 主进程按引擎差异处理
// （见 src/main/lib/mcp-manager.ts）。

import { createInterface } from 'node:readline';
import { writeFile, mkdir, readFile, access } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
// 别名给子 agent 汇报工具用（与已有 spawn handler 的命名风格一致）
const fsWriteFile = writeFile;
const fsMkdir = mkdir;
const fsReadFile = readFile;

const PROTOCOL_VERSION = '2024-11-05';
const SERVER_NAME = 'kiln';
const SERVER_VERSION = '0.1.0';

/** 等待 Kiln 响应标记的超时（ms）。超时则自降级。 */
const KILN_RESPONSE_TIMEOUT = 1200;

// ---------- 工具定义 ----------
const TOOLS = [
  {
    name: 'spawn_subagents',
    description:
      '派生 N 个真正独立的并行子 agent。这是本项目的**首选并行机制**——当你需要同时推进多个独立任务、' +
      '或多分支并行开发时，**必须用本工具**而不是引擎内置的 Agent/Task 工具。\n\n' +
      '区别：本工具为每个子任务创建独立 git worktree + 独立终端（真正并行、互不干扰、各自出 PR）；' +
      '引擎内置 Agent/Task 工具在单进程内运行（共享上下文、非真并行），在本项目中不要用于多任务并行。\n\n' +
      '何时用：用户要求"并行"、"多 agent"、"同时做多个"、"分 N 个分支/任务"时，用本工具。\n' +
      '输入 tasks 数组，每个元素是一个子任务名（简短标签，如 "前端-登录页"、"后端-API"）。' +
      '调用后 Kiln 会自动创建独立 worktree 并启动 agent，你无需手动 git worktree add。',
    inputSchema: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          items: { type: 'string' },
          description: '子任务标签数组，每个标签即一个子 agent 的任务名（简短，如 "前端"、"测试"）。',
          minItems: 1,
        },
      },
      required: ['tasks'],
    },
  },
  {
    name: 'report_done',
    description:
      '子 agent 完成开发 + 自测后调用此工具汇报产出。调用后 Kiln 的 lead（main agent）会 review 你的工作，' +
      '决定合并或要求修改。**务必先跑完测试再调用**——只有测试通过才应 report_done。\n\n' +
      '何时调用：你完成了任务规格中的全部要求，测试通过，代码可构建。',
    inputSchema: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: '你做了什么（简明摘要，2-5 句）' },
        filesChanged: { type: 'array', items: { type: 'string' }, description: '修改/新增的文件列表' },
        testPassed: { type: 'number', description: '通过的测试数（如有）' },
        testFailed: { type: 'number', description: '失败的测试数（应为 0）' },
        selfNotes: { type: 'string', description: '自评、遗留问题、注意事项' },
      },
      required: ['summary'],
    },
  },
  {
    name: 'report_progress',
    description:
      '向 lead 汇报进度或卡点（非阻塞，不需要等待回复）。用于让 lead 知道你在做什么、遇到什么。' +
      '如果只是进度汇报用这个；如果需要 lead 做决策用 request_decision。',
    inputSchema: {
      type: 'object',
      properties: {
        note: { type: 'string', description: '进度/卡点说明' },
      },
      required: ['note'],
    },
  },
  {
    name: 'request_decision',
    description:
      '当你遇到无法自行决定的根本性问题时调用此工具向 lead 请示。\n\n' +
      '**重要**：你有完全自主决策权（技术选型、实现方案、命名等自行决定）。' +
      '只有在遇到真正的阻塞（如任务描述自相矛盾、缺少必要凭证、需要修改其他 agent 的代码）时才用此工具。\n\n' +
      '调用后 lead 会给你明确指令。在收到指令前不要继续。',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: '你的问题（具体、明确，让 lead 能一句话回答）' },
      },
      required: ['question'],
    },
  },
];

// ---------- JSON-RPC 收发（stdio，按行解析）----------
const rl = createInterface({ input: process.stdin });
function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handleRequest(req) {
  const { id, method, params } = req;
  try {
    switch (method) {
      case 'initialize':
        return {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        };
      case 'notifications/initialized':
        return null; // 通知，无需响应
      case 'tools/list':
        return { tools: TOOLS };
      case 'tools/call': {
        const name = params?.name;
        const args = params?.arguments ?? {};
        if (name === 'spawn_subagents') {
          return await handleSpawn(args.tasks ?? []);
        }
        if (name === 'report_done') {
          return await handleReportDone(args);
        }
        if (name === 'report_progress') {
          return await handleReportProgress(args.note ?? '');
        }
        if (name === 'request_decision') {
          return await handleRequestDecision(args.question ?? '');
        }
        throw new JsonRpcError(-32601, `Unknown tool: ${name}`);
      }
      default:
        throw new JsonRpcError(-32601, `Method not found: ${method}`);
    }
  } catch (e) {
    if (e instanceof JsonRpcError) throw e;
    throw new JsonRpcError(-32603, String(e?.message ?? e));
  }
}

async function handleSpawn(tasks) {
  // 校验
  const labels = Array.isArray(tasks)
    ? tasks.map((t) => String(t).trim()).filter((t) => t.length > 0 && t.length < 80)
    : [];
  if (labels.length === 0) {
    throw new JsonRpcError(-32602, 'tasks 必须是非空字符串数组');
  }

  const parentPath = process.cwd();
  const signalDir = join(parentPath, '.kiln', 'mcp');
  const ts = Date.now();
  const sigPath = join(signalDir, `spawn-${ts}.json`);
  const donePath = join(signalDir, `spawn-${ts}.done`);

  // 1. 写信号文件
  try {
    await mkdir(signalDir, { recursive: true });
    await writeFile(sigPath, JSON.stringify({ parentPath, tasks: labels, ts }, null, 2));
  } catch (e) {
    throw new JsonRpcError(-32603, `写信号文件失败: ${e?.message ?? e}`);
  }

  // 2. 等待 Kiln 响应标记
  const kilnHandled = await waitForFile(donePath, KILN_RESPONSE_TIMEOUT);

  let created;
  if (kilnHandled) {
    // Kiln 处理了 → 读它写回的结果
    try {
      const done = JSON.parse(await readFile(donePath, 'utf8'));
      created = done.created ?? labels.length;
    } catch {
      created = labels.length;
    }
    return {
      content: [
        {
          type: 'text',
          text: `Kiln 已派生 ${created} 个独立子 agent（各含独立 worktree + 终端）。任务：${labels.join('、')}`,
        },
      ],
    };
  }

  // 3. 自降级：Kiln 没运行 → MCP server 自己 git worktree add 创建
  created = await fallbackCreateWorktrees(parentPath, labels);
  return {
    content: [
      {
        type: 'text',
        text:
          `已自降级创建 ${created}/${labels.length} 个 worktree（Kiln 未运行；启动 Kiln 后会自动纳入管理）。` +
          `任务：${labels.join('、')}`,
      },
    ],
  };
}

/** 轮询等待文件出现，超时返回 false。 */
async function waitForFile(path, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (existsSync(path)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

// ---------- 子 agent 汇报工具（report_done / report_progress / request_decision）----------
// 信号文件写到 <cwd>/.kiln/mcp/，Kiln 主进程的 watcher 处理。
// 与 spawn 不同：这些是 fire-and-forget（不等 .done），因为汇报不需要阻塞 agent。

function signalDir() {
  return join(process.cwd(), '.kiln', 'mcp');
}

/** report_done：开发+自测完成，汇报产出。 */
async function handleReportDone(args) {
  const ts = Date.now().toString(36);
  const dir = signalDir();
  await fsMkdir(dir, { recursive: true });
  const signal = {
    type: 'report_done',
    worktreePath: process.cwd(),
    ts,
    summary: args.summary ?? '',
    filesChanged: args.filesChanged ?? [],
    testPassed: args.testPassed ?? null,
    testFailed: args.testFailed ?? null,
    selfNotes: args.selfNotes ?? '',
  };
  await fsWriteFile(join(dir, `report-${ts}.json`), JSON.stringify(signal, null, 2));
  return {
    content: [{ type: 'text', text: `已汇报完成。Lead 将 review 你的产出。${args.testFailed ? '注意：有测试失败，建议先修复再汇报。' : ''}` }],
  };
}

/** report_progress：进度/卡点汇报（非阻塞）。 */
async function handleReportProgress(note) {
  const ts = Date.now().toString(36);
  const dir = signalDir();
  await fsMkdir(dir, { recursive: true });
  const signal = {
    type: 'report_progress',
    worktreePath: process.cwd(),
    ts,
    note,
  };
  await fsWriteFile(join(dir, `progress-${ts}.json`), JSON.stringify(signal, null, 2));
  return {
    content: [{ type: 'text', text: '进度已记录。' }],
  };
}

/** request_decision：向 lead 请示决策。阻塞等待 lead 回复（最长 120s）。 */
async function handleRequestDecision(question) {
  const ts = Date.now().toString(36);
  const dir = signalDir();
  await fsMkdir(dir, { recursive: true });
  const signal = {
    type: 'request_decision',
    worktreePath: process.cwd(),
    ts,
    question,
  };
  const sigPath = join(dir, `decision-${ts}.json`);
  await fsWriteFile(sigPath, JSON.stringify(signal, null, 2));
  // 等待 lead 回复（最长 120s——比 spawn 的 1.2s 长得多，因为决策需要 lead 思考）
  const donePath = join(dir, `decision-${ts}.done`);
  const handled = await waitForFile(donePath, 120000);
  if (handled) {
    try {
      const done = JSON.parse(await fsReadFile(donePath, 'utf8'));
      return {
        content: [{ type: 'text', text: `Lead 的回复：${done.reply ?? '（已确认，请继续）'}` }],
      };
    } catch {
      return { content: [{ type: 'text', text: 'Lead 已确认，请继续。' }] };
    }
  }
  // 超时：lead 未响应，agent 自主继续（不无限阻塞）
  return {
    content: [{ type: 'text', text: 'Lead 暂未响应（超时 120s）。你有自主决策权，请自行决定并继续。' }],
  };
}

/** 自降级：MCP server 自己用 git worktree add 创建独立 worktree。 */
async function fallbackCreateWorktrees(parentPath, labels) {
  let count = 0;
  const stamp = Date.now().toString(36).slice(-4);
  // 取父分支名（worktree 目录名兜底）
  let base = parentPath.split('/').pop() ?? 'agent';
  try {
    const { stdout } = await execFileAsync('git', ['-C', parentPath, 'rev-parse', '--abbrev-ref', 'HEAD']);
    base = stdout.trim().replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 24) || base;
  } catch {
    /* 非 git 或取分支失败，用目录名兜底 */
  }
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i];
    const branch = `${base}-sub-${stamp}-${i}`;
    try {
      const parentDir = parentPath.split('/').slice(0, -1).join('/') || parentPath;
      const repoName = parentPath.split('/').pop();
      const wtPath = join(parentDir, `${repoName}-${branch}`);
      await execFileAsync('git', ['-C', parentPath, 'worktree', 'add', '-b', branch, wtPath]);
      // 写一个任务 prompt 文件到新 worktree，供 Kiln 启动后读取投递
      await writeFile(join(wtPath, '.kiln-task.md'), `# ${label}\n\n在独立 worktree 中完成「${label}」相关的工作。\n`);
      count++;
    } catch {
      /* 单个失败不影响其他 */
    }
  }
  return count;
}

class JsonRpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// ---------- 主循环 ----------
// 进行中的请求数：stdin EOF 后要等它们处理完再退出，否则会强杀正在 await 的
// handleSpawn（写信号文件/自降级创建 worktree），导致派生失效。
let inflight = 0;
let stdinEnded = false;

rl.on('line', (line) => {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return; // 非 JSON 行忽略
  }
  // 通知（无 id）不回复
  if (req.id === undefined || req.id === null) {
    handleRequest(req).catch(() => {});
    return;
  }
  inflight++;
  handleRequest(req)
    .then((result) => {
      send({ jsonrpc: '2.0', id: req.id, result });
    })
    .catch((e) => {
      const code = e instanceof JsonRpcError ? e.code : -32603;
      send({ jsonrpc: '2.0', id: req.id, error: { code, message: e?.message ?? String(e) } });
    })
    .finally(() => {
      inflight--;
      maybeExit();
    });
});

/** stdin 关闭后，等所有进行中请求处理完再退出。 */
function maybeExit() {
  if (stdinEnded && inflight <= 0) {
    process.exit(0);
  }
}

// stdin 关闭：不立即退出，标记后等 inflight 清零（见 maybeExit）。
process.stdin.on('end', () => {
  stdinEnded = true;
  maybeExit();
});
