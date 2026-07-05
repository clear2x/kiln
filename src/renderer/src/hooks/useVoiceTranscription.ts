// src/renderer/src/hooks/useVoiceTranscription.ts
// 语音转写：优先用本地 whisper.cpp（MediaRecorder 录音 → base64 → voice:transcribeBlob），
// whisper/ffmpeg/模型任一缺失时自动回退到浏览器 Web Speech API。
// 对照真实 Kiln 的本地 whisper 模型（本地、无网络往返）。
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../ipc';

interface SpeechRecognitionResultLike {
  0: { transcript: string };
  isFinal: boolean;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: { length: number; [i: number]: SpeechRecognitionResultLike };
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export type VoiceEngine = 'whisper.cpp' | 'webspeech' | 'checking' | 'unavailable';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      // data:<mime>;base64,<data>
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function useVoiceTranscription() {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [engine, setEngine] = useState<VoiceEngine>('checking');
  const [hint, setHint] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    let alive = true;
    api.voice
      .status()
      .then((s) => {
        if (!alive) return;
        setEngine(s.available ? 'whisper.cpp' : 'webspeech');
        setHint(s.hint);
      })
      .catch(() => alive && setEngine('webspeech'));
    const Ctor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;
    if (Ctor) {
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (e) => {
        let txt = '';
        for (let i = e.resultIndex; i < e.results.length; i++) txt += e.results[i][0].transcript;
        setTranscript((prev) => prev + txt);
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recRef.current = rec;
    }
    return () => {
      alive = false;
      try { recRef.current?.abort(); } catch { /* ignore */ }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const start = useCallback(() => {
    setTranscript('');
    if (engine === 'whisper.cpp') {
      chunksRef.current = [];
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((stream) => {
          streamRef.current = stream;
          const mr = new MediaRecorder(stream);
          mr.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data);
          mr.onstop = async () => {
            stream.getTracks().forEach((t) => t.stop());
            const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
            setBusy(true);
            try {
              const base64 = await blobToBase64(blob);
              const res = await api.voice.transcribeBlob(base64, blob.type);
              if (res.ok && res.text) setTranscript(res.text);
              else setHint(res.error || 'Transcription failed');
            } catch (e) {
              setHint(String(e));
            } finally {
              setBusy(false);
            }
          };
          mr.start();
          mediaRecRef.current = mr;
          setListening(true);
        })
        .catch(() => setListening(false));
      return;
    }
    try { recRef.current?.start(); setListening(true); } catch { /* already started */ }
  }, [engine]);

  const stop = useCallback(() => {
    if (engine === 'whisper.cpp' && mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      mediaRecRef.current.stop();
    } else {
      try { recRef.current?.stop(); } catch { /* ignore */ }
    }
    setListening(false);
  }, [engine]);

  const clear = useCallback(() => setTranscript(''), []);

  return { listening, transcript, engine, hint, busy, supported: engine !== 'unavailable', start, stop, clear };
}
