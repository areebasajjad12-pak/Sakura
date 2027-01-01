import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Brain,
  Camera,
  ChevronDown,
  ChevronUp,
  Clipboard,
  FileText,
  Maximize2,
  Mic,
  MicOff,
  Sparkles,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../services/apiClient';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { startAudioRecorder, type AudioRecorderHandle } from '../layer2_logic/voiceSync';
import type { ClipboardHistoryItem, ScreenCapturePayload, ToolCallRecord } from '../types';

export const HudView: React.FC = () => {
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [attachment, setAttachment] = useState<ScreenCapturePayload | null>(null);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [clipHistory, setClipHistory] = useState<ClipboardHistoryItem[]>([]);
  const [activeClip, setActiveClip] = useState<ClipboardHistoryItem | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  const [tools, setTools] = useState<ToolCallRecord[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<AudioRecorderHandle | null>(null);

  // Force fully transparent document background in the floating HUD window
  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';
    inputRef.current?.focus();

    const offShow = window.sakura?.onHudShow?.(() => {
      setTimeout(() => inputRef.current?.focus(), 30);
    });
    const offCap = window.sakura?.onHudCapture?.((cap) => {
      setAttachment(cap);
      setClipboardOpen(false);
      setError(null);
      setTimeout(() => inputRef.current?.focus(), 40);
    });
    const offClip = window.sakura?.onHudClipboard?.((payload) => {
      setClipHistory(payload.history);
      setActiveClip(payload.latest);
      setClipboardOpen(true);
      setError(null);
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (clipboardOpen) setClipboardOpen(false);
        else window.sakura?.hudHide();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      offShow?.();
      offCap?.();
      offClip?.();
      window.removeEventListener('keydown', onKey);
    };
  }, [clipboardOpen]);

  // Auto-resize Electron HUD window to fit content cleanly
  useEffect(() => {
    if (!window.sakura?.hudResize || !rootRef.current) return;
    const measure = () => {
      const h = rootRef.current?.scrollHeight ?? 92;
      void window.sakura?.hudResize(Math.max(88, Math.min(540, h + 16)));
    };
    const id = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(id);
  }, [attachment, clipboardOpen, activeClip, reply, drawerOpen, sending, error]);

  const openClipboardMenu = useCallback(async () => {
    if (clipboardOpen) {
      setClipboardOpen(false);
      return;
    }
    if (window.sakura?.getClipboardHistory) {
      const payload = await window.sakura.getClipboardHistory();
      setClipHistory(payload.history);
      setActiveClip(payload.latest);
    } else {
      const txt = await navigator.clipboard.readText().catch(() => '');
      const item = txt.trim() ? { id: 'web', text: txt.trim(), copiedAt: Date.now() } : null;
      setClipHistory(item ? [item] : []);
      setActiveClip(item);
    }
    setClipboardOpen(true);
  }, [clipboardOpen]);

  const runClipAction = async (kind: 'explain' | 'fix' | 'vault' | 'memory') => {
    if (!activeClip) return;
    const text = activeClip.text;
    setClipboardOpen(false);
    setError(null);
    if (kind === 'vault') {
      const name = `Clip ${new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '-')}.md`;
      await api.saveVaultNote(name, `# Clipboard Snippet\n\n\`\`\`\n${text}\n\`\`\`\n\n#clipboard\n`);
      setReply(`Saved snippet to your local Vault as \`${name}\`.`);
      setModelUsed('sakura-vault');
      setDrawerOpen(true);
      return;
    }
    if (kind === 'memory') {
      await api.addMemory({ content: text.slice(0, 1000), category: 'fact', tags: ['clipboard'], importance: 0.72 });
      setReply(`Got it — remembered that snippet in your local SQLite brain.`);
      setModelUsed('sakura-brain');
      setDrawerOpen(true);
      return;
    }
    const q =
      kind === 'explain'
        ? `Explain this concisely:\n\n${text}`
        : `Diagnose and fix this error or code snippet:\n\n${text}`;
    setSending(true);
    setDrawerOpen(true);
    try {
      const res = await api.sendChat({ message: q, routingMode: 'auto' });
      setReply(res.message.content);
      setModelUsed(res.message.model ?? res.route.model);
      setTools(res.message.toolCalls ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSending(false);
    }
  };

  const capture = useCallback(async () => {
    if (!window.sakura?.captureScreen) {
      setError('Screen capture requires the desktop app.');
      return;
    }
    const cap = await window.sakura.captureScreen();
    if (cap) {
      setAttachment(cap);
      setError(null);
      inputRef.current?.focus();
    } else {
      setError('Could not capture screen.');
    }
  }, []);

  const toggleVoice = async () => {
    if (transcribing) return;
    if (listening && recRef.current) {
      setListening(false);
      setTranscribing(true);
      try {
        const audio = await recRef.current.stop();
        recRef.current = null;
        const res = await api.transcribeAudio(audio.base64, audio.mimeType);
        if (res.text) {
          setPrompt((prev) => (prev.trim() ? `${prev.trim()} ${res.text}` : res.text));
          inputRef.current?.focus();
        } else {
          setError('Didn’t catch any speech — try speaking a bit closer.');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Transcription failed');
      } finally {
        setTranscribing(false);
      }
      return;
    }
    try {
      const handle = await startAudioRecorder();
      recRef.current = handle;
      setListening(true);
      setError(null);
    } catch (err) {
      setListening(false);
      setError(err instanceof Error ? err.message : 'Microphone access denied');
    }
  };

  const submit = async () => {
    if ((!prompt.trim() && !attachment) || sending) return;
    setSending(true);
    setError(null);
    setDrawerOpen(true);
    const sentPrompt = prompt.trim();
    const sentCap = attachment;
    setPrompt('');
    setAttachment(null);

    try {
      const res = await api.sendChat({
        message: sentPrompt,
        routingMode: 'auto',
        imageBase64: sentCap?.base64,
        mimeType: sentCap?.mimeType,
      });
      setReply(res.message.content);
      setModelUsed(res.message.model ?? res.route.model);
      setTools(res.message.toolCalls ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="w-screen p-2 select-none bg-transparent">
      <div
        ref={rootRef}
        className="w-full rounded-[26px] border border-white/[0.14] bg-[#0b0d17]/90 backdrop-blur-2xl shadow-2xl shadow-black/70 overflow-hidden"
      >
        {/* Attached screenshot thumbnail bar */}
        {attachment && (
          <div className="px-3.5 pt-2.5 pb-1 flex items-center gap-2.5">
            <div className="relative group">
              <img
                src={attachment.dataUrl}
                alt="Screen capture"
                className="h-12 w-20 object-cover rounded-lg border border-white/15 shadow"
              />
              <button
                onClick={() => setAttachment(null)}
                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-500 text-white flex items-center justify-center shadow cursor-pointer"
                title="Remove screenshot" aria-label="Remove screenshot"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </div>
            <span className="text-xs font-mono text-slate-400">
              Screen attached · {attachment.width}×{attachment.height}
            </span>
          </div>
        )}

        {/* Glass Pill Input Bar */}
        <div className="h-[62px] px-3 flex items-center gap-2">
          <div
            className={`w-8 h-8 rounded-full accent-bg flex items-center justify-center shrink-0 shadow-md shadow-pink-500/25 ${
              sending ? 'animate-pulse' : ''
            }`}
          >
            <Sparkles className="w-4 h-4 text-white" />
          </div>

          <input
            ref={inputRef}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder={
              listening
                ? 'Listening… click mic to stop & transcribe'
                : transcribing
                  ? 'Transcribing audio…'
                  : attachment
                    ? 'Ask about your screen…'
                    : 'Ask Sakura anything… (Esc to hide)'
            }
            className="flex-1 bg-transparent px-1.5 text-[14px] text-white placeholder-slate-400/80 outline-none min-w-0"
          />

          <button
            onClick={() => void openClipboardMenu()}
            className={`h-8 w-8 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${
              clipboardOpen
                ? 'bg-pink-500/20 text-pink-200 border border-pink-400/35'
                : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white'
            }`}
            title="Clipboard Quick-Capture (Ctrl+Shift+V)" aria-label="Clipboard Quick-Capture (Ctrl+Shift+V)"
          >
            <Clipboard className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => void capture()}
            className="h-8 w-8 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer shrink-0"
            title="Capture screen (Ctrl+Shift+S)" aria-label="Capture screen (Ctrl+Shift+S)"
          >
            <Camera className="w-4 h-4" />
          </button>

          <button
            onClick={() => void toggleVoice()}
            disabled={transcribing}
            className={`h-8 w-8 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 disabled:opacity-45 ${
              listening
                ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40 animate-pulse'
                : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white'
            }`}
            title={listening ? 'Stop & transcribe' : transcribing ? 'Transcribing…' : 'Record voice'} aria-label={listening ? 'Stop and transcribe' : 'Record voice'}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <button
            onClick={() => void submit()}
            disabled={(!prompt.trim() && !attachment) || sending}
            className="h-8 w-8 rounded-xl accent-bg text-white flex items-center justify-center disabled:opacity-35 hover:brightness-110 transition cursor-pointer shrink-0"
            title="Send (Enter)" aria-label="Send (Enter)"
          >
            <ArrowUp className="w-4 h-4" />
          </button>

          <button
            onClick={() => window.sakura?.openMainWindow()}
            className="h-8 w-8 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] text-slate-400 hover:text-white flex items-center justify-center transition cursor-pointer shrink-0"
            title="Open full Sakura app" aria-label="Open full Sakura app"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Clipboard Quick-Capture Bar */}
        {clipboardOpen && (
          <div className="px-3.5 py-2.5 border-t border-white/[0.07] bg-white/[0.025] space-y-2">
            {activeClip ? (
              <>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span className="font-mono uppercase tracking-wider">Clipboard Quick-Capture</span>
                  {clipHistory.length > 1 && (
                    <select
                      value={activeClip.id}
                      onChange={(e) => {
                        const found = clipHistory.find((i) => i.id === e.target.value);
                        if (found) setActiveClip(found);
                      }}
                      className="bg-black/30 border border-white/10 rounded px-1.5 py-0.5 text-xs text-slate-300 max-w-[210px] outline-none"
                    >
                      {clipHistory.map((item, idx) => (
                        <option key={item.id} value={item.id} className="bg-[#0e1019]">
                          #{idx + 1}: {item.text.slice(0, 34).replace(/\s+/g, ' ')}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <pre className="text-xs font-mono text-slate-200 bg-black/30 border border-white/[0.06] rounded-lg px-2.5 py-1.5 max-h-16 overflow-hidden whitespace-pre-wrap break-words">
                  {activeClip.text.slice(0, 260)}
                </pre>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => void runClipAction('explain')}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-xs text-white flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 accent-text" /> Explain
                  </button>
                  <button
                    onClick={() => void runClipAction('fix')}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-xs text-white flex items-center gap-1 cursor-pointer"
                  >
                    <Wrench className="w-3 h-3 text-amber-300" /> Fix Error
                  </button>
                  <button
                    onClick={() => void runClipAction('vault')}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-xs text-white flex items-center gap-1 cursor-pointer"
                  >
                    <FileText className="w-3 h-3 text-sky-300" /> Save to Vault
                  </button>
                  <button
                    onClick={() => void runClipAction('memory')}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-xs text-white flex items-center gap-1 cursor-pointer"
                  >
                    <Brain className="w-3 h-3 text-emerald-300" /> Remember as Fact
                  </button>
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-400">
                No safe text in clipboard yet (secrets & single-token passwords are ignored automatically).
              </div>
            )}
          </div>
        )}

        {/* Error Pill */}
        {error && (
          <div className="px-4 py-2 border-t border-white/[0.06] text-xs text-rose-300 bg-rose-500/10 flex items-center justify-between">
            <span className="truncate">{error}</span>
            <button aria-label="Dismiss error" onClick={() => setError(null)} className="ml-2 text-rose-200 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Collapsible Reply Drawer */}
        {(sending || reply) && (
          <div className="border-t border-white/[0.07]">
            <button
              onClick={() => setDrawerOpen((v) => !v)}
              className="w-full px-4 py-1.5 flex items-center justify-between text-xs font-mono text-slate-400 hover:text-slate-200 cursor-pointer bg-white/[0.02]"
            >
              <span className="flex items-center gap-2">
                <span>{sending ? 'Thinking…' : modelUsed || 'Sakura'}</span>
                {tools.length > 0 && !sending && (
                  <span className="flex items-center gap-1 text-pink-300/80">
                    <Zap className="w-2.5 h-2.5" /> {tools.length} tool{tools.length > 1 ? 's' : ''}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-2">
                {!sending && (
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      setReply(null);
                      setTools([]);
                    }}
                    className="hover:text-white"
                  >
                    Clear
                  </span>
                )}
                {drawerOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </span>
            </button>
            {drawerOpen && (
              <div className="px-4 py-3 max-h-[340px] overflow-y-auto select-text">
                {sending && !reply ? (
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <Sparkles className="w-3.5 h-3.5 accent-text animate-pulse" />
                    <span>Thinking & searching local brain…</span>
                  </div>
                ) : (
                  reply && <MarkdownRenderer content={reply} />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
