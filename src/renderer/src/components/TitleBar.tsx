// src/renderer/src/components/TitleBar.tsx
// 顶部标题栏：macOS 交通灯留位 + 居中标题 + 右侧面板显隐/通知/命令面板/设置。
// 平台自适应：
//   - macOS: hiddenInset 标题栏，交通灯在左上 (16,16)，左侧按钮必须避让（留出 ~80px）
//   - Windows/Linux: 自绘标题栏，窗口控制按钮在右上角，右侧按钮必须避让（留出 ~140px）
import { Settings, Command, MessageSquare, PanelLeft, PanelRight } from 'lucide-react';
import { useCommandPalette } from '../store/useCommandPalette';
import { useLayout } from '../store/useLayout';
import { NotificationsMenu } from './NotificationsMenu';

// 主进程通过 preload 暴露平台；这里用 navigator.userAgent 兜底（Electron 渲染端可用）。
function detectPlatform(): 'mac' | 'win' | 'linux' {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  if (/Mac/.test(ua)) return 'mac';
  if (/Win/.test(ua)) return 'win';
  return 'linux';
}
const PLATFORM = detectPlatform();
export const IS_MAC = PLATFORM === 'mac';
// macOS 交通灯宽度（三圆点 + 间距）≈ 70px；Windows 控制按钮区 ≈ 138px。
const LEFT_RESERVED = IS_MAC ? 80 : 12; // macOS 左侧避让交通灯；Windows 左侧无控件
const RIGHT_RESERVED = IS_MAC ? 12 : 148; // Windows 右侧避让最小化/最大化/关闭

export function TitleBar({ onToggleChat }: { onToggleChat: () => void }) {
  const openPalette = useCommandPalette((s) => s.openPalette);
  const sidebarVisible = useLayout((s) => s.visible.sidebar);
  const sessionsVisible = useLayout((s) => s.visible.sessions);
  const toggleSidebar = useLayout((s) => s.toggle);
  const toggleSessions = toggleSidebar;

  return (
    <div className="drag-region glass-app-strong relative z-50 flex h-9 shrink-0 items-center justify-between border-b border-line px-3">
      {/* 左侧：面板显隐按钮。macOS 需避让交通灯（留 LEFT_RESERVED）。Windows 控件在右，左侧正常。 */}
      <div className="no-drag flex items-center gap-0.5" style={{ marginLeft: Math.max(0, LEFT_RESERVED - 12), minWidth: 96 }}>
        <button
          className={`rounded p-1 transition-base hover:bg-bg-elev ${sidebarVisible ? 'text-ink-dim' : 'text-ink-faint'}`}
          onClick={() => toggleSidebar('sidebar')}
          title={sidebarVisible ? '隐藏文件树（左）' : '显示文件树（左）'}
          aria-label={sidebarVisible ? '隐藏文件树' : '显示文件树'}
        >
          <PanelLeft size={15} />
        </button>
        <button
          className={`rounded p-1 transition-base hover:bg-bg-elev ${sessionsVisible ? 'text-ink-dim' : 'text-ink-faint'}`}
          onClick={() => toggleSessions('sessions')}
          title={sessionsVisible ? '隐藏会话（右）' : '显示会话（右）'}
          aria-label={sessionsVisible ? '隐藏会话面板' : '显示会话面板'}
        >
          <PanelRight size={15} />
        </button>
      </div>
      <div className="no-drag flex items-center gap-2 text-[13px] font-semibold tracking-tight text-ink-dim">
        <KilnMark />
        Kiln
      </div>
      {/* 右侧：通知/后台频道/命令面板/设置。Windows 需避让窗口控制按钮（留 RIGHT_RESERVED）。 */}
      <div className="no-drag flex items-center justify-end gap-0.5" style={{ marginRight: Math.max(0, RIGHT_RESERVED - 12), minWidth: 96 }}>
        <NotificationsMenu />
        <button className="rounded p-1 text-ink-faint transition-base hover:bg-bg-elev hover:text-ink" onClick={onToggleChat} title="后台频道" aria-label="后台频道">
          <MessageSquare size={15} />
        </button>
        <button className="rounded p-1 text-ink-faint transition-base hover:bg-bg-elev hover:text-ink" onClick={openPalette} title="命令面板（⌘K）" aria-label="命令面板">
          <Command size={15} />
        </button>
        <button className="rounded p-1 text-ink-faint transition-base hover:bg-bg-elev hover:text-ink" onClick={() => window.dispatchEvent(new CustomEvent('kiln:open-settings'))} title="设置（⌘,）" aria-label="设置">
          <Settings size={15} />
        </button>
      </div>
    </div>
  );
}

/** 小 logo 标记：冷色调圆环（极简标记）。 */
function KilnMark() {
  return (
    <span className="relative inline-flex h-3.5 w-3.5 items-center justify-center">
      <span className="absolute inset-0 rounded-full border border-ink-faint" />
      <span className="h-1 w-1 rounded-full bg-accent" />
    </span>
  );
}
