// src/main/lib/activity.ts
// 解析 agent 输出流，提炼"正在做什么"。
// 设计：纯函数 stripAnsi / parseActivity + 有状态 ActivityClassifier（流式跟踪最新动作）。
export type ActivityKind =
  | 'read'
  | 'edit'
  | 'create'
  | 'command'
  | 'search'
  | 'thinking'
  | 'commit'
  | 'test';

export type Activity = {
  kind: ActivityKind;
  /** 动作对象（文件路径/命令/搜索词），可能为空 */
  target?: string;
  /** 原始匹配行 */
  raw: string;
};

// ANSI 转义序列（含颜色、光标、擦除、私有序列）
const ANSI_RE = /\u001b\[[0-9;?]*[a-zA-Z]|\u001b[\]()][0-9];[^\u0007]*\u0007|\u001b[=>]/g;
// OSC 等其他控制
const CTRL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;

/** 剥离 ANSI/控制字符，得到纯文本。 */
export function stripAnsi(s: string): string {
  return s.replace(ANSI_RE, '').replace(CTRL_RE, '').replace(/\r/g, '');
}

// 匹配规则：顺序敏感，先匹配更具体的。每条 [正则, kind, 取 target 的组号]
// 在去 ANSI 后、去首尾空后的行上匹配。
type Rule = { re: RegExp; kind: ActivityKind; targetGroup?: number };

const RULES: Rule[] = [
  // 创建文件
  { re: /\b(?:created|create|creating|wrote|write|writing)\b\s*(?:file)?:?\s*([^\s][^\n]+)/i, kind: 'create', targetGroup: 1 },
  // 提交
  { re: /\b(?:committed|commit|committing)\b[:\s]+(.+)/i, kind: 'commit', targetGroup: 1 },
  // 运行命令 / 执行 bash（兼容 "Executing bash: cmd"、"Running: cmd"、"$ cmd"）
  { re: /\b(?:executing|execute(?:d)?|running|run)\b\s*(?:bash|shell)?[:\s]+(.+)/i, kind: 'command', targetGroup: 1 },
  { re: /\bbash\s+(-c)?\s*[:\s]+(.+)/i, kind: 'command', targetGroup: 2 },
  { re: /\$\s+(.+)/, kind: 'command', targetGroup: 1 },
  // 运行测试
  { re: /\b(?:running|run)\b.*\btests?\b/i, kind: 'test' },
  // 搜索
  { re: /\b(?:searching|search|grep|grep(?:ping)?|finding|find)\b\s*(?:for)?[:\s]*"?([^"\n]+)"?/i, kind: 'search', targetGroup: 1 },
  // 编辑文件
  { re: /\b(?:editing|edit|updated|update|updating|modifying|modify|modified)\b\s*(?:file)?:?\s*([^\s][^\n]+)/i, kind: 'edit', targetGroup: 1 },
  // 读取文件
  { re: /\b(?:reading|read)\b\s*(?:file)?:?\s*([^\s][^\n]+)/i, kind: 'read', targetGroup: 1 },
  // 思考/计划
  { re: /\b(?:let me|thinking|plan(?:ning)?|consider|approach|analyzing|analysis)\b/i, kind: 'thinking' },
];

/** 解析一段（可能多行）agent 输出，返回所有识别出的活动。 */
export function parseActivity(input: string): Activity[] {
  const clean = stripAnsi(input);
  const lines = clean.split('\n');
  const out: Activity[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    for (const rule of RULES) {
      const m = line.match(rule.re);
      if (m) {
        const target = rule.targetGroup != null ? (m[rule.targetGroup] ?? '').trim() : undefined;
        out.push({
          kind: rule.kind,
          target: target ? cleanTarget(target) : undefined,
          raw: line,
        });
        break; // 一行只取一个最具体的匹配
      }
    }
  }
  return out;
}

/** 清理 target：去掉尾部标点/多余说明。 */
function cleanTarget(t: string): string {
  return t.replace(/[.,;:)]+$/g, '').trim().split(/\s{2,}/)[0].trim();
}

/**
 * 流式分类器：持续 feed 输出，跟踪"最新一条"活动。
 * 适合挂在每个终端会话上，向 UI 报告当前正在做什么。
 */
export class ActivityClassifier {
  current: Activity | null = null;

  feed(chunk: string): Activity | null {
    const acts = parseActivity(chunk);
    if (acts.length > 0) {
      this.current = acts[acts.length - 1];
    }
    return this.current;
  }

  reset(): void {
    this.current = null;
  }
}
