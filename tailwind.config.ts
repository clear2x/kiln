import type { Config } from 'tailwindcss';

// 配色方案：暗色主题，陶土橙强调色
// 窗口底 #000、面板/终端底 #282A35（冷石板蓝灰，rgb 40,42,53）、边框 #3B3E3F、文字 #EBEBEB。
// 强调/状态色 = 陶土橙 #CA7C5E（rgb 202,124,94）—— terminals.png 头部状态点实测主色，
// 取代先前臆测的冷蓝。终端内底色与面板统一用 #282A35（非近黑 #0B0B0D）。
const config: Config = {
  content: ['./src/renderer/**/*.{ts,tsx,html}'],
  theme: {
    extend: {
      colors: {
        bg: {
          base: '#000000', // 窗口底（截图 outer bg 纯黑）
          panel: '#282A35', // 终端面板/卡片底（rgb 40,42,53）
          elev: '#2E313D', // 略亮的叠层表面
          hover: '#353840', // hover 态
        },
        line: '#3B3E3F', // 边框/分割线（rgb 59,62,63）
        ink: {
          DEFAULT: '#EBEBEB', // 主文字（rgb 235,235,235）
          dim: '#8C8E92', // 次文字（rgb 139,140,146）
          faint: '#5C5E62', // 更弱
        },
        accent: '#CA7C5E', // 陶土橙强调（terminals.png 状态点实测 rgb 202,124,94）
        ok: '#3FB950', // GitHub 绿
        warn: '#D29922',
        err: '#C85050', // 错误态保留红（与活跃态区分）
        active: '#CA7C5E', // 活跃指示（运行中/未保存）—— 与真实状态点同色
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'sans-serif'],
        mono: ['SF Mono', 'Menlo', 'monospace'],
      },
      borderRadius: {
        DEFAULT: '8px',
        sm: '6px',
      },
      fontSize: {
        '2xs': ['11px', '16px'],
        '3xs': ['9px', '12px'],
      },
      animation: {
        // 状态点呼吸：opacity + 微缩放，比纯透明度脉冲更像"心跳"
        'pulse-dot': 'pulse-dot 1.6s ease-in-out infinite',
        'fade-in': 'fade-in 160ms cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-up': 'slide-up 200ms cubic-bezier(0.16, 1, 0.3, 1)',
        'scale-in': 'scale-in 160ms cubic-bezier(0.16, 1, 0.3, 1)',
        shimmer: 'shimmer 1.4s ease infinite',
      },
      keyframes: {
        'pulse-dot': {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%': { opacity: '0.4', transform: 'scale(0.82)' },
        },
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        'slide-up': {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'scale-in': {
          '0%': { opacity: '0', transform: 'scale(0.96)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '100% 0' },
          '100%': { backgroundPosition: '-100% 0' },
        },
      },
      transitionTimingFunction: {
        smooth: 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
    },
  },
  plugins: [],
};
export default config;
