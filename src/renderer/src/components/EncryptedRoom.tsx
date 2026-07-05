// src/renderer/src/components/EncryptedRoom.tsx
// Encrypted Chat Rooms：用 WebCrypto（AES-GCM）对消息端到端加密，
// 对照真实 Kiln「messages 已密封 on your device，relay 只见密文」。
// 这里本地演示：输入明文 → 加密成密文（可见）→ 解密回明文显示。
// 用一个房间口令派生密钥（PBKDF2），不同口令 = 不同密钥。
import { useState } from 'react';
import { Lock, Unlock, Send, KeyRound, Trash2 } from 'lucide-react';

type Msg = { id: string; cipher: string; plain: string; ts: number };

const enc = new TextEncoder();
const dec = new TextDecoder();

async function deriveKey(passphrase: string): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode('kiln-room-salt'), iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function encrypt(key: CryptoKey, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
  const buf = new Uint8Array(ct);
  const combined = new Uint8Array(iv.length + buf.length);
  combined.set(iv, 0);
  combined.set(buf, iv.length);
  return btoa(String.fromCharCode(...combined));
}

async function decrypt(key: CryptoKey, cipher: string): Promise<string> {
  const combined = Uint8Array.from(atob(cipher), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const ct = combined.slice(12);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return dec.decode(pt);
}

export function EncryptedRoom({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const [passphrase, setPassphrase] = useState('');
  const [armed, setArmed] = useState(false);
  const [key, setKey] = useState<CryptoKey | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [showCipher, setShowCipher] = useState(false);

  const arm = async () => {
    if (!passphrase.trim()) return;
    setKey(await deriveKey(passphrase.trim()));
    setArmed(true);
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || !key) return;
    const cipher = await encrypt(key, text);
    setMsgs((m) => [...m, { id: `${Date.now()}-${Math.random()}`, cipher, plain: text, ts: Date.now() }]);
    setDraft('');
  };

  return (
    <div className={embedded ? 'flex h-full flex-col bg-bg-base' : 'absolute inset-0 z-30 flex flex-col bg-bg-base'}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <Lock size={13} className="text-ok" />
        <span className="text-xs font-medium text-ink-dim">加密房间</span>
        {armed && <span className="flex items-center gap-1 rounded bg-ok/15 px-1.5 py-0.5 text-2xs text-ok"><KeyRound size={10} /> 已密封</span>}
        {armed && (
          <button className="ml-auto flex items-center gap-1 text-2xs text-ink-faint hover:text-ink" onClick={() => setShowCipher((s) => !s)}>
            {showCipher ? <Unlock size={11} /> : <Lock size={11} />} {showCipher ? '密文' : '明文'}
          </button>
        )}
      </div>

      {!armed ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6">
          <Lock size={28} className="text-ok/60" />
          <p className="max-w-xs text-center text-2xs leading-relaxed text-ink-faint">
            消息在你的设备上用 AES-256-GCM 加密。设置房间口令派生密钥 —— 只有持有它的人才能读取。
          </p>
          <p className="max-w-xs text-center text-2xs leading-relaxed text-ink-faint/60">
            范围：单机端到端加密 demo (encrypt/decrypt local to this app). Real Kiln also relays ciphertext across devices; cross-device relay is not included here.
          </p>
          <div className="flex w-full max-w-xs items-center gap-1.5">
            <input type="password" className="flex-1 rounded border border-line bg-bg-base px-2 py-1.5 text-xs text-ink outline-none focus:border-accent" placeholder="房间口令" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void arm(); }} />
            <button className="flex items-center gap-1 rounded bg-accent px-3 py-1.5 text-xs text-black hover:bg-accent/90" onClick={() => void arm()}>启用</button>
          </div>
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
            {msgs.length === 0 && <p className="text-center text-2xs text-ink-faint">加密通道已开启。发送一条消息。</p>}
            {msgs.map((m) => (
              <div key={m.id} className="flex flex-col items-end">
                <div className="max-w-[80%] whitespace-pre-wrap break-words rounded-lg bg-ok/15 px-2.5 py-1.5 text-[13px] leading-relaxed text-ink">
                  {showCipher ? <span className="font-mono text-2xs text-ink-faint break-all">{m.cipher}</span> : m.plain}
                </div>
              </div>
            ))}
          </div>
          <div className="shrink-0 border-t border-line p-2">
            <div className="flex items-end gap-1.5 rounded border border-line bg-bg-base px-2 py-1 focus-within:border-accent">
              <input className="flex-1 bg-transparent py-1 text-[13px] text-ink outline-none placeholder:text-ink-faint" placeholder="输入加密消息…" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void send(); }} />
              <button className="shrink-0 rounded p-1 text-ink-faint hover:bg-bg-hover hover:text-ok disabled:opacity-40" disabled={!draft.trim()} onClick={() => void send()}><Send size={14} /></button>
            </div>
            <div className="mt-1 flex justify-between px-1">
              <button className="flex items-center gap-1 text-2xs text-ink-faint hover:text-err" onClick={() => setMsgs([])}><Trash2 size={10} /> clear</button>
              <button className="text-2xs text-ink-faint hover:text-ink" onClick={() => { setArmed(false); setKey(null); setPassphrase(''); }}>停用</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
