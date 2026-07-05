// src/main/ipc/voice.ts
// Voice 转写：优先用本地 whisper.cpp（whisper-cli / whisper-cpp），不可用时由渲染端回退到 Web Speech。
// 提供：
//   voice:status —— 探测 whisper 二进制 + 模型是否可用，返回 {available, engine, binary, model, hint}
//   voice:transcribe —— 给定一个 wav 路径，跑 whisper 转写，返回文本
// 本地、无网络往返（对照真实 Kiln 的本地 whisper 模型）。
import { ipcMain, app } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const execFileAsync = promisify(execFile);

/** 候选 whisper 二进制名（whisper.cpp 项目常发布的名字）。 */
const WHISPER_BINARIES = ['whisper-cli', 'whisper-cpp', 'whisper'];
/** 候选模型路径（ggml-* .bin）。 */
function modelCandidates(): string[] {
  const home = homedir();
  const userData = app.getPath('userData');
  return [
    join(userData, 'models', 'ggml-base.en.bin'),
    join(userData, 'models', 'ggml-small.en.bin'),
    join(home, '.kiln', 'models', 'ggml-base.en.bin'),
    join(home, 'models', 'ggml-base.en.bin'),
    '/usr/local/share/whisper/ggml-base.en.bin',
    '/opt/homebrew/share/whisper/ggml-base.en.bin',
  ];
}

async function findWhisperBinary(): Promise<string | null> {
  for (const bin of WHISPER_BINARIES) {
    try {
      // 用 command -v 解析
      const r = await execFileAsync('sh', ['-c', `command -v ${JSON.stringify(bin)}`], { timeout: 3000, encoding: 'utf8' });
      const p = r.stdout.trim();
      if (p && existsSync(p)) return p;
    } catch {
      // 该二进制不存在，继续
    }
  }
  return null;
}

function findModel(): string | null {
  return modelCandidates().find((p) => existsSync(p)) ?? null;
}

let initialized = false;
export function registerVoiceIpc(): void {
  if (initialized) return;
  initialized = true;

  ipcMain.handle('voice:status', async (): Promise<{ available: boolean; engine: string; binary: string | null; model: string | null; ffmpeg: boolean; hint?: string }> => {
    const binary = await findWhisperBinary();
    const model = findModel();
    let ffmpeg = false;
    try {
      const r = await execFileAsync('sh', ['-c', 'command -v ffmpeg'], { timeout: 3000, encoding: 'utf8' });
      ffmpeg = !!r.stdout.trim();
    } catch {
      ffmpeg = false;
    }
    if (binary && model && ffmpeg) return { available: true, engine: 'whisper.cpp', binary, model, ffmpeg };
    const hints: string[] = [];
    if (!binary) hints.push('安装 whisper.cpp（brew install whisper-cpp）。');
    if (!model) hints.push('添加模型（ggml-base.en.bin）到 ~/Library/Application Support/Kiln/models/。');
    if (!ffmpeg) hints.push('安装 ffmpeg（brew install ffmpeg）用于音频转换。');
    if (hints.length) hints.push('已回退到浏览器语音引擎。');
    return { available: false, engine: 'webspeech', binary, model, ffmpeg, hint: hints.join(' ') };
  });

  ipcMain.handle('voice:transcribe', async (_e, payload: { wavPath: string }): Promise<{ ok: boolean; text?: string; error?: string }> => {
    const binary = await findWhisperBinary();
    const model = findModel();
    if (!binary || !model) {
      return { ok: false, error: 'whisper not available' };
    }
    try {
      // whisper-cli -m <model> -f <wav> --no-timestamps
      const r = await execFileAsync(binary, ['-m', model, '-f', payload.wavPath, '--no-timestamps'], {
        timeout: 60_000,
        encoding: 'utf8',
        maxBuffer: 4 * 1024 * 1024,
      });
      // whisper 输出里混了 stderr 日志，文本在 stdout，按行清理掉 [转写] 标记
      const text = r.stdout
        .split('\n')
        .map((l) => l.replace(/^\[\d+:\d+:\d+\.\d+ --> \d+:\d+:\d+\.\d+\]\s*/, '').trim())
        .filter(Boolean)
        .join(' ');
      return { ok: true, text };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

  ipcMain.handle(
    'voice:transcribeBlob',
    async (_e, payload: { base64: string; mime: string }): Promise<{ ok: boolean; text?: string; error?: string }> => {
      const binary = await findWhisperBinary();
      const model = findModel();
      if (!binary || !model) return { ok: false, error: 'whisper not available' };
      const { writeFile, rm, mkdir } = await import('node:fs/promises');
      const tmpDir = join(app.getPath('userData'), 'voice-tmp');
      await mkdir(tmpDir, { recursive: true });
      const inPath = join(tmpDir, `in-${Date.now()}.${payload.mime.includes('webm') ? 'webm' : 'm4a'}`);
      const wavPath = join(tmpDir, `out-${Date.now()}.wav`);
      try {
        await writeFile(inPath, Buffer.from(payload.base64, 'base64'));
        // 用 ffmpeg 转成 16kHz 单声道 wav（whisper.cpp 要求）。无 ffmpeg 则失败回退。
        await execFileAsync('ffmpeg', ['-y', '-i', inPath, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath], {
          timeout: 30_000,
          encoding: 'utf8',
        });
        const r = await execFileAsync(binary, ['-m', model, '-f', wavPath, '--no-timestamps'], {
          timeout: 60_000,
          encoding: 'utf8',
          maxBuffer: 4 * 1024 * 1024,
        });
        const text = r.stdout
          .split('\n')
          .map((l) => l.replace(/^\[\d+:\d+:\d+\.\d+ --> \d+:\d+:\d+\.\d+\]\s*/, '').trim())
          .filter(Boolean)
          .join(' ');
        return { ok: true, text };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      } finally {
        await rm(inPath, { force: true }).catch(() => {});
        await rm(wavPath, { force: true }).catch(() => {});
      }
    },
  );
}
