// src/renderer/src/components/EmptyState.tsx
// 首启空状态：参考欢迎页风格——
// 中心径向渐变（四角纯黑 #000 → 中心微亮 #1A1A1A），居中 Kiln mark + 标题 + 副标题 + 主按钮 + 快捷键提示。
import { useStore } from '../store/useStore';
import { FolderPlus } from 'lucide-react';

export function EmptyState() {
  const addRepo = useStore((s) => s.addRepoFromPicker);
  return (
    <main
      className="relative flex flex-1 flex-col items-center justify-center gap-6 overflow-hidden"
      style={{
        background:
          'radial-gradient(120% 90% at 50% 45%, #1A1A1A 0%, #0B0B0B 45%, #000000 100%)',
      }}
    >
      {/* 居中 mark */}
      <div className="animate-fade-in">
        <KilnMark />
      </div>

      <div className="animate-slide-up flex flex-col items-center gap-2 text-center">
        <h1 className="text-xl font-semibold tracking-tight text-ink">
          并行运行智能体
        </h1>
        <p className="max-w-sm text-sm leading-relaxed text-ink-dim">
          打开一个 git 仓库，创建独立的工作树，并在每个工作树中同时运行编码智能体。
        </p>
      </div>

      <button
        className="flex animate-slide-up cursor-pointer items-center gap-2 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-black transition-base hover:bg-white"
        onClick={() => void addRepo()}
      >
        <FolderPlus size={16} /> 打开仓库
      </button>

      <p className="animate-fade-in text-2xs text-ink-faint">
        或按 <kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-ink-dim">⌘K</kbd> 查看命令
      </p>
    </main>
  );
}

/** Kiln mark：极简标记——同心圆环 + 中心陶土橙点。 */
function KilnMark() {
  return (
    <span className="relative inline-flex h-12 w-12 items-center justify-center">
      {/* 外环：弱光晕 */}
      <span className="absolute inset-0 rounded-full bg-accent/10 blur-md" />
      {/* 主环 */}
      <span className="absolute inset-[3px] rounded-full border border-ink-faint/60" />
      {/* 内环 */}
      <span className="absolute inset-[10px] rounded-full border border-ink-faint/30" />
      {/* 中心点 */}
      <span className="h-2 w-2 rounded-full bg-accent" />
    </span>
  );
}
