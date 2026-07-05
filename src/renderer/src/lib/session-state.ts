// src/renderer/src/lib/session-state.ts
// 细粒度 agent 状态推导 + context 占用率跟踪。
// 对照真实 Kiln 的 8 态模型（featureData bundle）：
// generating/thinking/needsAttention/userInput/idle/ready/finished/ended。
//
// 输入：PTY 输出流 + 进程状态（running/exited + exitCode）。
// 推导规则（启发式，本地、无网络）：
//   - 进程退出 0 → finished；非 0 → ended
//   - 刚启动 → ready
//   - 最近 ~1.5s 有持续输出 → generating
//   - 输出含 thinking/plan/let me 类 → thinking
//   - 输出含 error/failed/❌/needs?/approve? → needsAttention
//   - 输出含提示符 $ / > 且久无输出 → userInput
//   - 久无输出且非上述 → idle
//
// contextPercent：按累计输出字节数估算上下文窗口占用（粗略，演示用），
// 上限 200KB ≈ 100%（真实 Kiln 显示的是 token 上下文占用）。
import type { AgentState, Activity } from '@shared/types';

const CONTEXT_FULL_BYTES = 200 * 1024; // ≈ 100% 占用（字节估算回退）
/** 真实报告的 context 上限（Claude 200k 窗口）。 */
const REPORTED_CONTEXT_FULL = 200_000;
/** 粗略 token 估算：~4 字符/token（OpenAI 经验值）。 */
const CHARS_PER_TOKEN = 4;
/** 各 agent 模型的名义单价（$/1K token，仅演示估算，非真实计费）。 */
export const MODEL_PRICING: Record<string, { in: number; out: number; label: string }> = {
  claude: { in: 0.003, out: 0.015, label: 'Claude' },
  codex: { in: 0.0025, out: 0.01, label: 'Codex' },
  opencode: { in: 0.002, out: 0.008, label: 'OpenCode' },
  demo: { in: 0, out: 0, label: 'Demo' },
};

/** needsAttention 触发关键词。 */
const ATTENTION_RE = /\b(error|failed|failure|cannot|can't| unable|exception|traceback|❌|⚠️)\b|approve\?|\byes\/no\b|\bconfirm\?/i;
/** thinking 触发关键词。 */
const THINKING_RE = /\b(let me|thinking|plan(?:ning)?|consider|approach|analyzing|analysis|i'll|i will)\b/i;
/** 提示符（用户输入等待）*/
const PROMPT_RE = /[$>]\s*$/;

/**
 * 真实 token 用量解析：扫描 agent 输出里的 token-usage 行。
 * 覆盖 Claude Code / Codex / OpenCode / 通用 JSON 等多种格式：
 *   - "Token usage: 1234 input, 567 output"
 *   - "input: 1234 tokens, output: 567 tokens"
 *   - "tokens: {in: 1234, out: 567}"
 *   - {"usage":{"input_tokens":1234,"output_tokens":567}}
 * 命中时取累计最大值（agent 的 usage 报告通常是累计的）。
 */
const TOKEN_USAGE_RES: { re: RegExp; inGroup: number; outGroup: number }[] = [
  // Token usage: 1234 input, 567 output
  { re: /token\s*usage[:\s]+(\d+)\s*input,?\s*(\d+)\s*output/i, inGroup: 1, outGroup: 2 },
  // input: 1234 tokens, output: 567 tokens
  { re: /input[:\s]+(\d+)\s*tokens?,?\s*output[:\s]+(\d+)\s*tokens?/i, inGroup: 1, outGroup: 2 },
  // tokens: {in: 1234, out: 567}  /  tokens in: 1234, out: 567
  { re: /tokens?\s*(?::\s*\{?\s*in|\bin)[:\s]+(\d+)[,}\s]+out[:\s]+(\d+)/i, inGroup: 1, outGroup: 2 },
  // {"usage":{"input_tokens":1234,"output_tokens":567}}
  { re: /input_tokens"?\s*[:=]\s*(\d+)[^}]*output_tokens"?\s*[:=]\s*(\d+)/i, inGroup: 1, outGroup: 2 },
  // 兜底：任意 "1234 in / 567 out" 形态
  { re: /(\d+)\s*in(?:put)?\s*\/\s*(\d+)\s*out(?:put)?/i, inGroup: 1, outGroup: 2 },
];

interface TokenUsage {
  input: number;
  output: number;
  /** 是否来自真实报告（true）还是字节估算（false） */
  reported: boolean;
}

/** 解析一段输出里的 token 用量（取最后一次命中，且取累计最大）。 */
export function parseTokenUsage(input: string): { input: number; output: number } | null {
  let best: { input: number; output: number } | null = null;
  for (const { re, inGroup, outGroup } of TOKEN_USAGE_RES) {
    const matches = input.match(new RegExp(re.source, 'gi'));
    if (!matches) continue;
    for (const m of matches) {
      const mm = m.match(re);
      if (mm) {
        const inp = parseInt(mm[inGroup], 10);
        const out = parseInt(mm[outGroup], 10);
        if (!Number.isNaN(inp) && !Number.isNaN(out)) {
          if (!best || inp + out > best.input + best.output) {
            best = { input: inp, output: out };
          }
        }
      }
    }
  }
  return best;
}

export interface SessionStateSnapshot {
  state: AgentState;
  /** 0-100，context 占用率 */
  contextPercent: number;
  /** 估算的累计 token 数（输出侧） */
  tokens: number;
  /** 估算的累计花费（$） */
  cost: number;
  /** 最近识别的活动（来自 activity 分类器，复用） */
  activity: Activity | null;
}

/**
 * 流式会话状态机。feed PTY 输出 + 进程事件，推导当前状态。
 * 调用方在进程退出时调 onExit。
 */
export class SessionStateClassifier {
  private bytes = 0;
  private lastOutputAt = 0;
  private startedAt = 0;
  private lastChunk = '';
  private activity: Activity | null = null;
  private exitState: AgentState | null = null;
  private model: string;
  /** 真实报告的 token 用量（agent 输出里解析到的，优先于字节估算）。 */
  private reportedUsage: { input: number; output: number } | null = null;
  /** 外部提供的活动分类器 feed（避免重复实现规则）。 */
  constructor(private readonly onActivity: (a: Activity | null) => void, model = 'claude') {
    this.model = model;
  }

  /** 设置模型（影响 cost 估算）。 */
  setModel(model: string): void {
    this.model = model;
  }

  /** 启动会话时调用。 */
  start(): void {
    this.startedAt = Date.now();
    this.lastOutputAt = Date.now();
    this.bytes = 0;
    this.exitState = null;
    this.activity = null;
  }

  /** 喂一段 PTY 输出，返回最新活动（供 activity bar 用）。 */
  feed(chunk: string): Activity | null {
    if (this.exitState) return this.activity;
    this.lastChunk = chunk;
    this.lastOutputAt = Date.now();
    this.bytes += chunk.length;
    // 扫描真实 token 用量（agent 报告时取累计最大）
    const usage = parseTokenUsage(chunk);
    if (usage) {
      if (!this.reportedUsage || usage.input + usage.output > this.reportedUsage.input + this.reportedUsage.output) {
        this.reportedUsage = usage;
      }
    }
    return this.activity;
  }

  /** 设置当前活动（由外部 activity 分类器推送）。 */
  setActivity(a: Activity | null): void {
    this.activity = a;
    this.onActivity(a);
  }

  /** 进程退出。 */
  onExit(exitCode: number): void {
    this.exitState = exitCode === 0 ? 'finished' : 'ended';
  }

  /** 生成当前快照（调用方定时/变更时取）。 */
  snapshot(): SessionStateSnapshot {
    const pricing = MODEL_PRICING[this.model] ?? MODEL_PRICING.claude;
    let tokens: number;
    let cost: number;
    let contextPercent: number;
    if (this.reportedUsage) {
      // 真实报告：input + output tokens
      tokens = this.reportedUsage.input + this.reportedUsage.output;
      contextPercent = Math.min(100, Math.round((this.reportedUsage.input / REPORTED_CONTEXT_FULL) * 100));
      cost = (this.reportedUsage.input / 1000) * pricing.in + (this.reportedUsage.output / 1000) * pricing.out;
    } else {
      // 回退：字节估算（demo agent 等不报告用量的情况）
      contextPercent = Math.min(100, Math.round((this.bytes / CONTEXT_FULL_BYTES) * 100));
      tokens = Math.round(this.bytes / CHARS_PER_TOKEN);
      cost = (tokens / 2 / 1000) * pricing.in + (tokens / 2 / 1000) * pricing.out;
    }
    let state: AgentState;
    if (this.exitState) {
      state = this.exitState;
    } else if (Date.now() - this.startedAt < 1500) {
      state = 'ready';
    } else {
      const idleFor = Date.now() - this.lastOutputAt;
      if (ATTENTION_RE.test(this.lastChunk)) state = 'needsAttention';
      else if (THINKING_RE.test(this.lastChunk)) state = 'thinking';
      else if (idleFor < 1500) state = 'generating';
      else if (PROMPT_RE.test(this.lastChunk)) state = 'userInput';
      else if (idleFor > 8000) state = 'idle';
      else state = 'userInput';
    }
    return { state, contextPercent, tokens, cost, activity: this.activity };
  }
}
