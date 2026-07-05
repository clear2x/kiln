// src/renderer/src/components/NotificationsMenu.tsx
// 会话通知：标题栏铃铛 + 未读徽标 + 下拉列表（完成/失败会话）。
// 下拉用 createPortal 渲染到 document.body + position:fixed——标题栏 glass-app-strong
// 的 backdrop-filter 创建独立 stacking context，absolute 下拉会被锚定/裁切在标题栏内。
import { useRef, useState, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store/useStore';
import { Bell, CheckCircle2, AlertCircle, X } from 'lucide-react';

export function NotificationsMenu() {
  const notifications = useStore((s) => s.sessionNotifications);
  const clear = useStore((s) => s.clearSessionNotifications);
  const [open, setOpen] = useState(false);
  const unread = notifications.length;
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState({ right: 8, top: 36 });
  // 打开时根据铃铛按钮位置定位下拉（右对齐铃铛、紧贴标题栏下方）
  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    setPos({ right: window.innerWidth - r.right, top: r.bottom + 4 });
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={btnRef}
        className="relative rounded p-1 text-ink-faint transition-base hover:bg-bg-elev hover:text-ink"
        onClick={() => setOpen((o) => !o)}
        title="Notifications"
        aria-label={unread > 0 ? `通知（${unread} 条未读）` : '通知'}
      >
        <Bell size={15} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 animate-scale-in items-center justify-center rounded-full bg-err px-0.5 text-[9px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && createPortal(
        <>
          <div className="fixed inset-0 z-[60]" onClick={() => setOpen(false)} />
          <div className="fixed z-[61] w-72 origin-top-right overflow-hidden rounded-lg border border-line bg-bg-panel shadow-2xl animate-scale-in" style={{ right: pos.right, top: pos.top }}>
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <span className="text-xs font-semibold text-ink">通知</span>
              {unread > 0 && (
                <button
                  className="text-2xs text-ink-faint hover:text-ink"
                  onClick={() => clear()}
                >
                  Clear all
                </button>
              )}
            </div>
            <div className="max-h-72 overflow-y-auto">
              {notifications.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-ink-faint">暂无通知</p>
              ) : (
                [...notifications].reverse().map((n) => {
                  const ok = n.exitCode === 0;
                  return (
                    <div
                      key={`${n.id}-${n.ts}`}
                      className="flex items-start gap-2 border-b border-line/50 px-3 py-2 last:border-0"
                    >
                      {ok ? (
                        <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-ok" />
                      ) : (
                        <AlertCircle size={14} className="mt-0.5 shrink-0 text-err" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs text-ink">
                          {ok ? 'Completed' : 'Failed'}: {n.label}
                        </p>
                        <p className="text-2xs text-ink-faint">
                          {ok ? 'Agent finished' : `Exit code ${n.exitCode}`} ·{' '}
                          {timeAgo(n.ts)}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}

function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}
