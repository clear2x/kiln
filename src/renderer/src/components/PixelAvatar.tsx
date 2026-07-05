// src/renderer/src/components/PixelAvatar.tsx
// 参数化像素风机器人头像：对照真实 Kiln 的 avatarTraits 系统。
// trait 维度（从 RobotAvatar bundle 还原）：
//   bg(背景) / metal(金属主色) / accent(强调色) / head(square|round) /
//   antenna(ball|fork|mono|none) / shoulders / accessory / cloth(外壳)
// 由 name（avatarSeed）hash 出确定性组合。纯 inline SVG，无外部依赖。
import type { AgentState } from '@shared/types';

/** 名字 → 32-bit hash（确定性）。 */
function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 金属主色调色板（机身高对比亮色，确保在深色背景上可见）。 */
const METALS = ['#94a3b8', '#a8b1bf', '#cbd5e1', '#7dd3fc', '#fca5a5', '#c4b5fd', '#6ee7b7', '#fdba74'];
/** 强强调色调色板（眼睛/天线/细节亮色，高饱和）。 */
const ACCENTS = ['#fde047', '#fb7185', '#22d3ee', '#4ade80', '#fb923c', '#c084fc', '#38bdf8', '#facc15'];
/** 背景色（机身底色块，半透明叠加可见）。 */
const BGS = ['#475569', '#64748b', '#7c8aa0', '#5b6577'];

/** 8 维 trait 集。 */
interface AvatarTraits {
  bg: number;
  metal: number;
  accent: number;
  head: 'square' | 'round';
  antenna: 'ball' | 'fork' | 'mono' | 'none';
  shoulders: 'wide' | 'narrow';
  accessory: 'none' | 'earpiece' | 'visor';
  cloth: number;
}

function traitsFor(seed: string): AvatarTraits {
  const h = hash32(seed);
  return {
    bg: h % BGS.length,
    metal: h % METALS.length,
    accent: (h >>> 3) % ACCENTS.length,
    head: (h >>> 6) & 1 ? 'square' : 'round',
    antenna: (['ball', 'fork', 'mono', 'none'] as const)[(h >>> 9) % 4],
    shoulders: (h >>> 12) & 1 ? 'wide' : 'narrow',
    accessory: (['none', 'earpiece', 'visor'] as const)[(h >>> 15) % 3],
    cloth: (h >>> 18) % 3,
  };
}

/**
 * 12x12 像素机器人。1=机身(metal) 2=眼睛/强调(accent) 3=深机身 0=透明。
 * head/shoulders/antenna 通过遮罩变体实现。
 */
export function PixelAvatar({ name, size = 28, status }: { name: string; size?: number; status?: AgentState }) {
  const t = traitsFor(name);
  const metal = METALS[t.metal];
  const metalDark = shade(metal, -18);
  const accent = ACCENTS[t.accent];
  const bg = BGS[t.bg];
  const px = size / 12;
  const r = t.head === 'round' ? 3 : 1; // 头部圆角像素半径（用 mask 近似）

  // 基础身体位图（12x12）
  const body: number[][] = [];
  for (let y = 0; y < 12; y++) body.push(new Array(12).fill(0));

  // 天线（y=0-1）
  if (t.antenna === 'ball') {
    setPx(body, 6, 0, 2);
    setPx(body, 6, 1, 1);
  } else if (t.antenna === 'fork') {
    setPx(body, 5, 0, 1); setPx(body, 7, 0, 1); setPx(body, 6, 0, 2);
    setPx(body, 6, 1, 1);
  } else if (t.antenna === 'mono') {
    setPx(body, 6, 0, 1); setPx(body, 6, 1, 1);
  }
  // 头（y=2-6, x=3-8）
  for (let y = 2; y <= 6; y++) for (let x = 3; x <= 8; x++) {
    // 圆头：削角
    if (t.head === 'round' && ((y === 2 || y === 6) && (x === 3 || x === 8))) continue;
    setPx(body, x, y, 1);
  }
  // 眼睛（y=4, x=4 和 x=7）
  setPx(body, 4, 4, 2);
  setPx(body, 7, 4, 2);
  // 嘴/胸前指示灯（y=6, x=5-6）—— 用强调色
  if (t.cloth === 0) { setPx(body, 5, 6, 2); setPx(body, 6, 6, 2); }
  // 颈部空一行 y=7
  // 肩/身（y=8-10）
  const x0 = t.shoulders === 'wide' ? 2 : 3;
  const x1 = t.shoulders === 'wide' ? 9 : 8;
  for (let y = 8; y <= 10; y++) for (let x = x0; x <= x1; x++) setPx(body, x, y, y >= 9 ? 3 : 1);
  // 胸口强调条（y=9）
  setPx(body, 5, 9, 2); setPx(body, 6, 9, 2);
  // 配件
  if (t.accessory === 'earpiece') { setPx(body, 8, 4, 2); setPx(body, 9, 4, 2); }
  if (t.accessory === 'visor') { setPx(body, 3, 4, 0); setPx(body, 4, 4, 2); setPx(body, 5, 4, 2); setPx(body, 6, 4, 2); setPx(body, 7, 4, 2); setPx(body, 8, 4, 0); }

  const rects: React.ReactNode[] = [];
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < 12; x++) {
      const v = body[y][x];
      if (!v) continue;
      const fill = v === 1 ? metal : v === 3 ? metalDark : accent;
      rects.push(<rect key={`${x}-${y}`} x={x * px} y={y * px} width={px} height={px} fill={fill} />);
    }
  }

  // 状态指示环（可选）：运行中显示 accent 光晕
  const ring = status === 'generating' || status === 'thinking';

  return (
    <span className="relative inline-block" style={{ width: size, height: size }}>
      {ring && (
        <span
          className="absolute inset-0 rounded-full blur-[3px]"
          style={{ background: accent, opacity: 0.35 }}
        />
      )}
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        style={{ imageRendering: 'pixelated', position: 'relative' }}
        aria-label={`${name} avatar`}
      >
        {/* 背景圆角块 */}
        <rect x={0} y={0} width={size} height={size} rx={px * r} fill={bg} opacity={0.18} />
        {rects}
      </svg>
    </span>
  );
}

function setPx(g: number[][], x: number, y: number, v: number) {
  if (y >= 0 && y < g.length && x >= 0 && x < g[0].length) g[y][x] = v;
}

/** 调整 hex 颜色亮度（百分比）。 */
function shade(hex: string, pct: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = Math.max(0, Math.min(255, r + Math.round((r * pct) / 100)));
  g = Math.max(0, Math.min(255, g + Math.round((g * pct) / 100)));
  b = Math.max(0, Math.min(255, b + Math.round((b * pct) / 100)));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
