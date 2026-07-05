// src/renderer/src/lib/activity.ts
// 渲染端活动流解析：直接消费 PTY 输出流（已在渲染端），提炼"正在做什么"。
// 与主进程 activity.ts 逻辑对齐，类型来自 @shared/types。
import type { Activity, ActivityKind } from '@shared/types';

const ANSI_RE = /\u001b\[[0-9;?]*[a-zA-Z]|\u001b[\]()][0-9];[^\u0007]*\u0007|\u001b[=>]/g;
const CTRL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;

export function stripAnsi(s: string): string {
  return s.replace(ANSI_RE, '').replace(CTRL_RE, '').replace(/\r/g, '');
}

type Rule = { re: RegExp; kind: ActivityKind; targetGroup?: number };

const RULES: Rule[] = [
  { re: /\b(?:created|create|creating|wrote|write|writing)\b\s*(?:file)?:?\s*([^\s][^\n]+)/i, kind: 'create', targetGroup: 1 },
  { re: /\b(?:committed|commit|committing)\b[:\s]+(.+)/i, kind: 'commit', targetGroup: 1 },
  { re: /\b(?:executing|execute(?:d)?|running|run)\b\s*(?:bash|shell)?[:\s]+(.+)/i, kind: 'command', targetGroup: 1 },
  { re: /\bbash\s+(-c)?\s*[:\s]+(.+)/i, kind: 'command', targetGroup: 2 },
  { re: /\$\s+(.+)/, kind: 'command', targetGroup: 1 },
  { re: /\b(?:running|run)\b.*\btests?\b/i, kind: 'test' },
  { re: /\b(?:searching|search|grep(?:ping)?|finding|find)\b\s*(?:for)?[:\s]*"?([^"\n]+)"?/i, kind: 'search', targetGroup: 1 },
  { re: /\b(?:editing|edit|updated|update|updating|modifying|modify|modified)\b\s*(?:file)?:?\s*([^\s][^\n]+)/i, kind: 'edit', targetGroup: 1 },
  { re: /\b(?:reading|read)\b\s*(?:file)?:?\s*([^\s][^\n]+)/i, kind: 'read', targetGroup: 1 },
  { re: /\b(?:let me|thinking|plan(?:ning)?|consider|approach|analyzing|analysis)\b/i, kind: 'thinking' },
];

function cleanTarget(t: string): string {
  return t.replace(/[.,;:)]+$/g, '').trim().split(/\s{2,}/)[0].trim();
}

/** 解析一段输出，返回识别出的活动（取最后一条作为"当前"）。 */
export function parseActivity(input: string): Activity[] {
  const clean = stripAnsi(input);
  const out: Activity[] = [];
  for (const rawLine of clean.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    for (const rule of RULES) {
      const m = line.match(rule.re);
      if (m) {
        const target = rule.targetGroup != null ? (m[rule.targetGroup] ?? '').trim() : undefined;
        out.push({
          kind: rule.kind,
          target: target ? cleanTarget(target) : undefined,
        });
        break;
      }
    }
  }
  return out;
}

/** 流式分类器：feed 输出，跟踪最新一条活动。 */
export class ActivityClassifier {
  current: Activity | null = null;

  feed(chunk: string): Activity | null {
    const acts = parseActivity(chunk);
    if (acts.length > 0) this.current = acts[acts.length - 1];
    return this.current;
  }

  reset(): void {
    this.current = null;
  }
}

/** 人类可读的活动描述 */
export function describeActivity(a: Activity | null): string {
  if (!a) return '空闲';
  const verb: Record<ActivityKind, string> = {
    read: '读取中',
    edit: '编辑中',
    create: '创建中',
    command: '运行中',
    search: '搜索中',
    thinking: '思考中',
    commit: '已提交',
    test: '测试中',
  };
  return a.target ? `${verb[a.kind]} ${a.target}` : verb[a.kind];
}

/** 活动 kind → 颜色 */
export function activityColor(a: Activity | null): string {
  if (!a) return 'bg-ink-faint';
  const map: Record<ActivityKind, string> = {
    read: 'bg-accent',
    edit: 'bg-warn',
    create: 'bg-ok',
    command: 'bg-accent',
    search: 'bg-accent',
    thinking: 'bg-ink-faint',
    commit: 'bg-ok',
    test: 'bg-warn',
  };
  return map[a.kind];
}
