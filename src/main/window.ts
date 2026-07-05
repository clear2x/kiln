// src/main/window.ts
import { BrowserWindow, shell, app } from 'electron';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { is } from '@electron-toolkit/utils';

interface WindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
}

const DEFAULT_BOUNDS: WindowBounds = { width: 1280, height: 800 };

function boundsFile(): string {
  return join(app.getPath('userData'), 'window-bounds.json');
}

async function loadBounds(): Promise<WindowBounds> {
  try {
    const raw = await readFile(boundsFile(), 'utf8');
    const b = JSON.parse(raw);
    return { ...DEFAULT_BOUNDS, ...b };
  } catch {
    return DEFAULT_BOUNDS;
  }
}

async function saveBounds(b: WindowBounds): Promise<void> {
  try {
    await writeFile(boundsFile(), JSON.stringify(b), 'utf8');
  } catch {
    // ignore
  }
}

export function createMainWindow(): BrowserWindow {
  // 同步读取上次保存的尺寸（createMainWindow 在 app ready 后调用，但 readFile 是异步；
  // 这里用默认值创建，ready 后异步恢复位置）
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';
  const win = new BrowserWindow({
    width: DEFAULT_BOUNDS.width,
    height: DEFAULT_BOUNDS.height,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    // macOS: 隐藏标题栏但保留交通灯（左上三圆点）。
    // Windows: hidden 让我们自绘整条标题栏；系统最小化/最大化/关闭按钮仍由系统绘制在右上。
    // Linux: 用 hidden 同样自绘。
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    // Windows 新版支持 overlay 控件（更可控），老版回退到 hidden。
    // overlay color 配合 mica 半透明背景：用接近 app 面板的深石板色，mica 会再染色。
    titleBarOverlay: isWin
      ? { color: '#14151B', symbolColor: '#ebebeb', height: 36 }
      : undefined,
    frame: true,
    // 原生磨砂材质：mac 用 vibrancy（桌面壁纸被 OS 模糊透出），需透明 backgroundColor 才生效；
    // Win11 用 mica（淡磨砂、壁纸微染色，最贴「淡磨砂」质感）；其他平台保持不透明黑作降级。
    backgroundColor: isMac ? '#00000000' : '#000000',
    vibrancy: isMac ? 'under-window' : undefined,
    backgroundMaterial: isWin ? 'mica' : undefined,
    // 交通灯垂直对齐标题栏按钮：标题栏 h-9（36px）用 items-center 居中按钮，
    // 按钮中心在 y=18。每个圆点约 12px 高，中心 = y + 6，所以 y=12 时中心=18，与按钮齐平。
    // （原来 y=16 → 中心 22，比按钮低 4px，明显靠下）
    trafficLightPosition: isMac ? { x: 16, y: 12 } : undefined,
    // 应用图标：dev 模式下给窗口设图标（macOS 来自 Info.plist，此处主要影响 Win/Linux 任务栏）。
    icon: existsSync(join(__dirname, '../../resources/icon.png')) ? join(__dirname, '../../resources/icon.png') : undefined,
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // 异步恢复上次的尺寸/位置
  void loadBounds().then((b) => {
    if (win.isDestroyed()) return;
    const safe = { ...b };
    // 确保窗口在可见屏幕内
    if (safe.x !== undefined && safe.y !== undefined) {
      win.setBounds({
        x: safe.x,
        y: safe.y,
        width: safe.width,
        height: safe.height,
      });
    } else {
      win.setSize(safe.width, safe.height);
    }
  });

  win.on('ready-to-show', () => win.show());

  // 防抖保存尺寸/位置
  let saveTimer: NodeJS.Timeout | null = null;
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (win.isDestroyed()) return;
      const [width, height] = win.getSize();
      const [x, y] = win.getPosition();
      void saveBounds({ width, height, x, y });
    }, 400);
  };
  win.on('resize', scheduleSave);
  win.on('move', scheduleSave);

  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url);
    return { action: 'deny' };
  });

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'));
  }

  return win;
}
