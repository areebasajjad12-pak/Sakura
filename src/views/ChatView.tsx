import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Brain,
  Camera,
  Check,
  Cpu,
  MessageSquarePlus,
  Mic,
  MicOff,
  Pin,
  Play,
  ShieldAlert,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Activity,
  FileText,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../services/apiClient';
import { AmbientOrb } from '../components/AmbientOrb';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { useAutoModelRouter } from '../hooks/useAutoModelRouter';
import { startAudioRecorder, type AudioRecorderHandle } from '../layer2_logic/voiceSync';
import type {
  ChatMessage,
  Conversation,
  MemoryItem,
  RoutingMode,
  SakuraSettings,
  ScreenCapturePayload,
  ToolCallRecord,
} from '../types';

interface Props {
  conversations: Conversation[];
  activeConvId: string | null;
  messages: ChatMessage[];
  sending: boolean;
  hasGeminiKey: boolean;
  routingMode: RoutingMode;
  setRoutingMode: (m: RoutingMode) => void;
  settings: SakuraSettings | null;
  lastMemories: MemoryItem[];
  lastEngine: 'go' | 'node';
  lastModelUsed: string | null;
  lastRouteReason: string;
  isSpeaking: boolean;
  onHaltVoice: () => void;
  onSelectConv: (id: string) => void;
  onNewChat: () => void;
  onDeleteConv: (id: string) => void;
  onPinConv: (conv: Conversation) => void;
  onSend: (text: string, attachment?: ScreenCapturePayload) => void;
  onOpenSettings: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const STARTER_CARDS = [
  {
    icon: Activity,
    title: 'System Snapshot',
    prompt: 'What is my current system status, CPU cores, and RAM usage?',
  },
  {
    icon: Brain,
    title: 'Teach My Brain',
    prompt: 'Remember that I prefer clean dark ambient interfaces and concise answers.',
  },
  {
    icon: FileText,
    title: 'Vault Knowledge',
    prompt: 'Search my memory for Sakura architecture notes and summarize them.',
  },
  {
    icon: Zap,
    title: 'Daily Focus',
    prompt: 'Help me structure a high-focus 90-minute deep work block for today.',
  },
];

function formatToolLabel(tc: ToolCallRecord): string {
  const res = tc.result ?? {};
  switch (tc.name) {
    case 'search_memories': {
      const engine = typeof res.engine === 'string' ? ` (${res.engine})` : '';
      const count = Array.isArray(res.matches) ? res.matches.length : 0;
      return `Used search_memories${engine} · ${count} ${count === 1 ? 'match' : 'matches'}`;
    }
    case 'get_system_status': {
      const pct = typeof res.memPercent === 'number' ? ` · ${res.memPercent}% RAM` : '';
      return `Checked system status${pct}`;
    }
    case 'remember_fact':
      return 'Saved memory';
    case 'create_reminder':
      return `Scheduled reminder${typeof res.title === 'string' ? ` · ${res.title}` : ''}`;
    case 'save_vault_note':
      return `Saved vault note${typeof res.fileName === 'string' ? ` · ${res.fileName}` : ''}`;
    case 'list_automations': {
      const n = Array.isArray(res.automations) ? res.automations.length : 0;
      return `Listed automations · ${n}`;
    }
    case 'get_git_status':
      return `Checked git status${typeof res.folder === 'string' ? ` · ${res.folder.split(/[\\/]/).pop()}` : ''}`;
    case 'run_saved_automation':
      if (res.confirmationRequired) return `Confirm ${String(res.actionType ?? 'automation')} · ${String(res.name ?? '')}`;
      return `Ran ${String(res.ran ?? 'automation')}`;
    default:
      return `Used ${tc.name}`;
  }
}

const ToolCallPill: React.FC<{ tc: ToolCallRecord }> = ({ tc }) => {
  const [open, setOpen] = useState(false);
  const [runState, setRunState] = useState<'idle' | 'running' | 'done' | 'cancelled' | 'error'>('idle');
  const [runOutput, setRunOutput] = useState<string>('');

  const res = tc.result ?? {};
  const needsConfirm = Boolean(res.confirmationRequired && typeof res.automationId === 'string');

  if (needsConfirm && runState !== 'cancelled') {
    const approve = async () => {
      setRunState('running');
      try {
        const out = await api.runAutomation(String(res.automationId));
        if (out.output.startsWith('OPEN_URL:')) {
          const target = out.output.slice('OPEN_URL:'.length);
          if (window.sakura) void window.sakura.openExternal(target);
          else window.open(target, '_blank', 'noopener,noreferrer');
        } else if (out.output.startsWith('OPEN_FOLDER:')) {
          const folder = out.output.slice('OPEN_FOLDER:'.length);
          if (window.sakura?.openPath) void window.sakura.openPath(folder);
        }
        setRunOutput(out.output);
        setRunState(out.status === 'ok' ? 'done' : 'error');
      } catch (err) {
        setRunOutput(err instanceof Error ? err.message : 'Execution failed');
        setRunState('error');
      }
    };
    return (
      <div className="w-full rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-medium text-amber-200">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            Confirm {String(res.actionType ?? 'automation')}: <strong>{String(res.name ?? 'Automation')}</strong>
          </span>
        </div>
        {(typeof res.detail === 'string' || typeof res.scriptPath === 'string') && (
          <div className="font-mono text-xs text-amber-100/80 break-all bg-black/25 rounded-lg px-2 py-1">
            {String(res.detail ?? res.scriptPath)}
          </div>
        )}
        {runState === 'idle' && (
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => void approve()}
              className="h-7 px-3 rounded-lg bg-amber-400 text-[#0b0d14] text-xs font-semibold flex items-center gap-1 hover:brightness-110 cursor-pointer"
            >
              <Play className="w-3 h-3" /> Approve & Run
            </button>
            <button
              type="button"
              onClick={() => setRunState('cancelled')}
              className="h-7 px-2.5 rounded-lg bg-white/[0.08] text-slate-300 text-xs hover:bg-white/[0.14] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
        {runState === 'running' && (
          <div className="text-xs font-mono text-amber-200">Running…</div>
        )}
        {(runState === 'done' || runState === 'error') && (
          <div className="space-y-1">
            <div className={`text-xs font-mono flex items-center gap-1 ${runState === 'done' ? 'text-emerald-300' : 'text-rose-300'}`}>
              {runState === 'done' && <Check className="w-3 h-3" />}
              {runState === 'done' ? 'Completed' : 'Failed'}
            </div>
            {runOutput && (
              <pre className="text-xs font-mono text-slate-200 bg-black/30 rounded-lg p-2 max-h-36 overflow-auto whitespace-pre-wrap">
                {runOutput}
              </pre>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-white/[0.07] bg-white/[0.03] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] transition cursor-pointer text-left"
      >
        <Zap className="w-3 h-3 text-pink-300/75 shrink-0" />
        <span className="truncate font-mono">{formatToolLabel(tc)}</span>
        {open ? (
          <ChevronDown className="w-3 h-3 ml-auto shrink-0 opacity-60" />
        ) : (
          <ChevronRight className="w-3 h-3 ml-auto shrink-0 opacity-60" />
        )}
      </button>
      {open && (
        <pre className="px-2.5 py-2 border-t border-white/[0.06] bg-black/30 text-xs font-mono text-slate-400 overflow-x-auto max-h-44 whitespace-pre-wrap">
          {JSON.stringify(tc.result, null, 2)}
        </pre>
      )}
    </div>
  );
};

export const ChatView: React.FC<Props> = ({
  conversations,
  activeConvId,
  messages,
  sending,
  hasGeminiKey,
  routingMode,
  setRoutingMode,
  settings,
  lastMemories,
  lastEngine,
  lastModelUsed,
  lastRouteReason,
  isSpeaking,
  onHaltVoice,
  onSelectConv,
  onNewChat,
  onDeleteConv,
  onPinConv,
  onSend,
  onOpenSettings,
  onToast,
}) => {
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [attachment, setAttachment] = useState<ScreenCapturePayload | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [showMemoryDrawer, setShowMemoryDrawer] = useState(false);
  const recRef = useRef<AudioRecorderHandle | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const routePreview = useAutoModelRouter(draft, routingMode, settings);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  const submit = () => {
    if ((!draft.trim() && !attachment) || sending) return;
    const text = draft;
    const cap = attachment ?? undefined;
    setDraft('');
    setAttachment(null);
    onSend(text, cap);
  };

  const captureScreen = async () => {
    if (!window.sakura?.captureScreen) {
      onToast('Screen capture requires the desktop Electron app.', 'info');
      return;
    }
    setCapturing(true);
    try {
      const cap = await window.sakura.captureScreen();
      if (cap) {
        setAttachment(cap);
        onToast(`Captured screen (${cap.width}×${cap.height})`, 'success');
      } else {
        onToast('Unable to capture screen.', 'error');
      }
    } finally {
      setCapturing(false);
    }
  };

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
          setDraft((prev) => (prev.trim() ? `${prev.trim()} ${res.text}` : res.text));
        } else {
          onToast('Didn’t catch any speech — try again.', 'info');
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Transcription failed', 'error');
      } finally {
        setTranscribing(false);
      }
      return;
    }
    try {
      const handle = await startAudioRecorder();
      recRef.current = handle;
      setListening(true);
      onToast('Listening… click mic again to transcribe', 'info');
    } catch (err) {
      setListening(false);
      onToast(err instanceof Error ? err.message : 'Microphone access denied', 'error');
    }
  };

  const orbState = sending ? 'thinking' : listening ? 'listening' : isSpeaking ? 'speaking' : 'idle';

  return (
    <div className="flex h-full min-h-0">
      {/* Conversations Drawer */}
      <aside className="w-60 shrink-0 border-r border-white/[0.06] bg-black/20 flex flex-col min-h-0">
        <div className="p-3">
          <button
            onClick={onNewChat}
            className="w-full flex items-center justify-center gap-2 h-9 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-white transition cursor-pointer"
          >
            <MessageSquarePlus className="w-3.5 h-3.5 accent-text" />
            New Conversation
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-0.5">
          {conversations.length === 0 && (
            <div className="px-3 py-8 text-center text-xs text-slate-400">
              No chats yet. Start speaking with Sakura.
            </div>
          )}
          {conversations.map((conv) => {
            const active = conv.id === activeConvId;
            return (
              <div
                key={conv.id}
                onClick={() => onSelectConv(conv.id)}
                className={`group flex items-center gap-2 px-2.5 py-2 rounded-xl cursor-pointer transition text-xs ${
                  active
                    ? 'bg-white/[0.09] text-white border border-white/[0.08]'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                {conv.pinned === 1 && <Pin className="w-3 h-3 accent-text shrink-0" />}
                <span className="flex-1 truncate">{conv.title}</span>
                <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onPinConv(conv);
                    }}
                    className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-pink-300 cursor-pointer"
                    title="Pin" aria-label="Pin"
                  >
                    <Pin className="w-3 h-3" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteConv(conv.id);
                    }}
                    className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-rose-400 cursor-pointer"
                    title="Delete" aria-label="Delete"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Retrieved Memory Peek */}
        {lastMemories.length > 0 && (
          <div className="border-t border-white/[0.06] p-2.5">
            <button
              onClick={() => setShowMemoryDrawer((v) => !v)}
              className="w-full flex items-center justify-between text-xs text-slate-300 hover:text-white cursor-pointer px-1"
            >
              <span className="flex items-center gap-1.5">
                <Brain className="w-3.5 h-3.5 accent-text" />
                <span>{lastMemories.length} Recalled ({lastEngine.toUpperCase()})</span>
              </span>
              {showMemoryDrawer ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            </button>
            {showMemoryDrawer && (
              <div className="mt-2 space-y-1.5 max-h-40 overflow-y-auto">
                {lastMemories.map((m) => (
                  <div
                    key={m.id}
                    className="p-2 rounded-lg bg-white/[0.04] border border-white/[0.06] text-xs text-slate-300"
                  >
                    <div className="flex items-center justify-between text-xs font-mono text-pink-300 mb-0.5">
                      <span className="uppercase">{m.category}</span>
                      <span>{Math.round(m.score * 100)}%</span>
                    </div>
                    <p className="line-clamp-2 leading-snug">{m.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Main Chat Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {!hasGeminiKey && (
          <div className="mx-5 mt-3 px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25 flex items-center justify-between gap-3 text-xs">
            <span className="text-amber-200/95">
              Offline local mode active — add your <strong>Gemini API key</strong> to unlock full AI intelligence & smart memory extraction.
            </span>
            <button
              onClick={onOpenSettings}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 font-medium transition cursor-pointer"
            >
              Add Key
            </button>
          </div>
        )}

        {/* Messages or Ambient Empty Hero */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-6">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center max-w-2xl mx-auto text-center">
              <AmbientOrb state={orbState} size="lg" />
              <h1 className="mt-6 text-2xl font-semibold tracking-tight text-white">
                Good {getGreeting()}, I’m <span className="accent-text">Sakura</span>
              </h1>
              <p className="mt-2 text-sm text-slate-400 max-w-md leading-relaxed">
                Your personal ambient OS with persistent SQLite memory, Obsidian-compatible vault notes, and local desktop automations.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-8 w-full">
                {STARTER_CARDS.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      onClick={() => onSend(card.prompt)}
                      className="text-left p-3.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.07] hover:border-pink-400/30 transition cursor-pointer group"
                    >
                      <div className="flex items-center gap-2 text-xs font-medium text-slate-200 group-hover:text-white">
                        <Icon className="w-3.5 h-3.5 accent-text" />
                        {card.title}
                      </div>
                      <p className="mt-1 text-[11.5px] text-slate-400 line-clamp-2">{card.prompt}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-5">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div key={msg.id} className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
                    {!isUser && (
                      <div className="mt-1 shrink-0">
                        <AmbientOrb state="idle" size="sm" />
                      </div>
                    )}
                    <div
                      className={`max-w-[82%] rounded-2xl px-4 py-3 ${
                        isUser
                          ? 'accent-bg text-white shadow-lg shadow-pink-500/15'
                          : 'glass-panel text-slate-100'
                      }`}
                    >
                      {isUser ? (
                        <p className="text-[13.5px] whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                      ) : (
                        <>
                          {msg.toolCalls && msg.toolCalls.length > 0 && (
                            <div className="mb-2.5 flex flex-wrap gap-1.5">
                              {msg.toolCalls.map((tc, idx) => (
                                <ToolCallPill key={idx} tc={tc} />
                              ))}
                            </div>
                          )}
                          <MarkdownRenderer content={msg.content} />
                          <div className="mt-2 pt-1.5 border-t border-white/[0.04] flex flex-wrap items-center gap-2.5 text-xs font-mono text-slate-600 opacity-70 hover:opacity-100 transition">
                            {msg.model && (
                              <span className="flex items-center gap-1">
                                <Cpu className="w-2.5 h-2.5" />
                                {msg.model}
                              </span>
                            )}
                            {msg.memoryIds && msg.memoryIds.length > 0 && (
                              <span className="flex items-center gap-1">
                                <Brain className="w-2.5 h-2.5" />
                                {msg.memoryIds.length} mem
                              </span>
                            )}
                            {(msg.tokens_in > 0 || msg.tokens_out > 0) && (
                              <span>
                                {msg.tokens_in}↑ / {msg.tokens_out}↓ tok
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {sending && (
                <div className="flex gap-3 items-center">
                  <AmbientOrb state="thinking" size="sm" />
                  <div className="glass-panel rounded-2xl px-4 py-3 text-xs text-slate-300 flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 accent-text animate-pulse" />
                    <span>Thinking & consulting local brain…</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Composer */}
        <div className="px-6 pb-5 pt-2 shrink-0">
          <div className="max-w-3xl mx-auto glass-panel rounded-2xl p-2.5 shadow-2xl shadow-black/30">
            {attachment && (
              <div className="px-2 pt-1 pb-2 flex items-center gap-2.5">
                <div className="relative">
                  <img
                    src={attachment.dataUrl}
                    alt="Attached screenshot"
                    className="h-14 w-24 object-cover rounded-lg border border-white/15 shadow"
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
                  Screenshot attached · {attachment.width}×{attachment.height}
                </span>
              </div>
            )}
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              rows={2}
              placeholder={
                listening
                  ? 'Listening… click the mic again to stop & transcribe'
                  : transcribing
                    ? 'Transcribing audio with Gemini…'
                    : attachment
                      ? 'Ask Sakura about this screenshot…'
                      : 'Ask Sakura anything, save a memory, or trigger a local tool…'
              }
              className="w-full resize-none bg-transparent px-2 py-1 text-sm text-white placeholder-slate-400 outline-none max-h-40"
            />
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
              <div className="flex items-center gap-2">
                <select
                  value={routingMode}
                  onChange={(e) => setRoutingMode(e.target.value as RoutingMode)}
                  className="h-7 px-2 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-slate-300 outline-none cursor-pointer"
                  title="Model router mode" aria-label="Model router mode"
                >
                  <option value="auto" className="bg-[#0e1019]">Auto Router</option>
                  <option value="primary" className="bg-[#0e1019]">Balanced</option>
                  <option value="reasoning" className="bg-[#0e1019]">Deep Reasoning</option>
                  <option value="lite" className="bg-[#0e1019]">Fast Lite</option>
                </select>
                <span
                  className="hidden sm:inline text-xs font-mono text-slate-400"
                  title={lastRouteReason || `Predicted route: ${routePreview.model}`}
                >
                  {!draft.trim() && lastModelUsed
                    ? `${lastRouteReason.includes('fallback from') ? 'Fallback' : 'Last'} · ${lastModelUsed}`
                    : `${routePreview.label} · ${routePreview.model}`}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {isSpeaking && (
                  <button
                    onClick={onHaltVoice}
                    className="h-8 px-2.5 rounded-xl bg-pink-500/20 text-pink-200 hover:bg-pink-500/30 flex items-center gap-1 text-xs cursor-pointer"
                    title="Stop speaking" aria-label="Stop speaking"
                  >
                    <VolumeX className="w-3.5 h-3.5" />
                    Stop
                  </button>
                )}
                {settings?.voiceEnabled && !isSpeaking && (
                  <span className="p-1.5 text-slate-400" title="Voice reply enabled">
                    <Volume2 className="w-3.5 h-3.5" />
                  </span>
                )}
                <button
                  onClick={() => void captureScreen()}
                  disabled={capturing}
                  className="h-8 w-8 rounded-xl bg-white/[0.05] text-slate-400 hover:text-white hover:bg-white/[0.1] flex items-center justify-center transition cursor-pointer disabled:opacity-40"
                  title="Capture screen (Ctrl+Shift+S)" aria-label="Capture screen (Ctrl+Shift+S)"
                >
                  <Camera className="w-4 h-4" />
                </button>
                <button
                  onClick={() => void toggleVoice()}
                  disabled={transcribing}
                  className={`h-8 w-8 rounded-xl flex items-center justify-center transition cursor-pointer disabled:opacity-45 ${
                    listening
                      ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40 animate-pulse'
                      : 'bg-white/[0.05] text-slate-400 hover:text-white hover:bg-white/[0.1]'
                  }`}
                  title={listening ? 'Stop & transcribe' : transcribing ? 'Transcribing…' : 'Record voice'} aria-label={listening ? 'Stop and transcribe' : 'Record voice'}
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <button
                  onClick={submit}
                  disabled={(!draft.trim() && !attachment) || sending}
                  className="h-8 w-8 rounded-xl accent-bg text-white flex items-center justify-center disabled:opacity-35 hover:brightness-110 transition cursor-pointer"
                  title="Send (Enter)" aria-label="Send (Enter)"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'morning';
  if (h < 18) return 'afternoon';
  return 'evening';
}
