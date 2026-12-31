import { useCallback, useEffect, useState } from 'react';
import { api, getBridgeConfig } from '../services/apiClient';
import { speakText, stopSpeaking } from '../layer2_logic/voiceSync';
import type {
  AppView,
  ChatMessage,
  Conversation,
  MemoryItem,
  RoutingMode,
  SakuraBridgeConfig,
  SakuraSettings,
  ServerHealth,
} from '../types';

export interface ToastMessage {
  id: string;
  title: string;
  tone: 'info' | 'success' | 'error';
}

export function useUnifiedAssistantSessionController() {
  const [view, setView] = useState<AppView>('chat');
  const [config, setConfig] = useState<SakuraBridgeConfig | null>(null);
  const [health, setHealth] = useState<ServerHealth | null>(null);
  const [settings, setSettings] = useState<SakuraSettings | null>(null);
  const [hasGeminiKey, setHasGeminiKey] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [routingMode, setRoutingMode] = useState<RoutingMode>('auto');
  const [lastMemories, setLastMemories] = useState<MemoryItem[]>([]);
  const [lastEngine, setLastEngine] = useState<'go' | 'node'>('node');
  const [lastRouteReason, setLastRouteReason] = useState<string>('');
  const [lastModelUsed, setLastModelUsed] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [online, setOnline] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  const pushToast = useCallback((title: string, tone: ToastMessage['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await api.health();
      setHealth(h);
      setHasGeminiKey(h.hasGeminiKey);
      setOnline(true);
      setBootError(null);
      return true;
    } catch (err) {
      setOnline(false);
      setBootError(err instanceof Error ? err.message : 'Local server unreachable');
      return false;
    }
  }, []);

  const refreshConversations = useCallback(async () => {
    const res = await api.listConversations();
    setConversations(res.conversations);
    return res.conversations;
  }, []);

  const refreshSettings = useCallback(async () => {
    const res = await api.getSettings();
    setSettings(res.settings);
    setHasGeminiKey(res.hasGeminiKey);
    setRoutingMode(res.settings.routingMode ?? 'auto');
    return res.settings;
  }, []);

  // Bootstrap once
  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      const cfg = await getBridgeConfig();
      if (cancelled) return;
      setConfig(cfg);
      // Retry health briefly in case server is warming up
      let ready = false;
      for (let i = 0; i < 8; i++) {
        ready = await refreshHealth();
        if (ready || cancelled) break;
        await new Promise((r) => setTimeout(r, 400));
      }
      if (!ready || cancelled) return;
      const [, convs] = await Promise.all([refreshSettings(), refreshConversations()]);
      if (!cancelled && convs.length > 0) {
        setActiveConvId(convs[0].id);
      }
    };
    void boot();
    const timer = setInterval(() => void refreshHealth(), 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [refreshConversations, refreshHealth, refreshSettings]);

  // Apply accent theme & reduced motion
  useEffect(() => {
    if (!settings) return;
    document.documentElement.dataset.theme = settings.accentTheme || 'sakura';
    document.documentElement.classList.toggle('reduced-motion', Boolean(settings.reducedMotion));
    void window.sakura?.setClipboardWatcher?.(Boolean(settings.clipboardWatcherEnabled));
  }, [settings]);

  // Global Ctrl+K command palette shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Load messages when active conversation changes
  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    api
      .getMessages(activeConvId)
      .then((res) => {
        if (!cancelled) {
          setMessages(res.messages);
          const lastAssistant = [...res.messages].reverse().find((m) => m.role === 'assistant' && m.model);
          setLastModelUsed(lastAssistant?.model ?? null);
          setLastRouteReason('');
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeConvId]);

  const startNewChat = useCallback(async () => {
    setActiveConvId(null);
    setMessages([]);
    setLastMemories([]);
    setLastRouteReason('');
    setLastModelUsed(null);
    setView('chat');
  }, []);

  const selectConversation = useCallback((id: string) => {
    setActiveConvId(id);
    setView('chat');
  }, []);

  const deleteConversation = useCallback(
    async (id: string) => {
      await api.deleteConversation(id);
      const list = await refreshConversations();
      if (activeConvId === id) {
        setActiveConvId(list[0]?.id ?? null);
        if (!list[0]) setMessages([]);
      }
      pushToast('Conversation deleted', 'info');
    },
    [activeConvId, pushToast, refreshConversations]
  );

  const togglePinConversation = useCallback(
    async (conv: Conversation) => {
      await api.updateConversation(conv.id, { pinned: conv.pinned !== 1 });
      await refreshConversations();
    },
    [refreshConversations]
  );

  const sendMessage = useCallback(
    async (text: string, attachment?: { base64: string; mimeType: string; dataUrl: string }) => {
      const clean = text.trim();
      if ((!clean && !attachment) || sending) return;
      const displayContent = clean
        ? attachment
          ? `[Screenshot attached]\n${clean}`
          : clean
        : '[Screenshot attached] What’s on my screen?';
      setSending(true);
      setView('chat');

      const optimisticUser: ChatMessage = {
        id: `temp-${Date.now()}`,
        conversation_id: activeConvId ?? 'pending',
        role: 'user',
        content: displayContent,
        model: null,
        tokens_in: 0,
        tokens_out: 0,
        created_at: Date.now(),
      };
      setMessages((prev) => [...prev, optimisticUser]);

      try {
        const res = await api.sendChat({
          conversationId: activeConvId ?? undefined,
          message: clean,
          routingMode,
          imageBase64: attachment?.base64,
          mimeType: attachment?.mimeType,
        });
        if (!activeConvId) {
          setActiveConvId(res.conversationId);
        }
        setMessages((prev) => {
          const withoutTemp = prev.filter((m) => m.id !== optimisticUser.id);
          return [
            ...withoutTemp,
            { ...optimisticUser, id: res.userMessageId, conversation_id: res.conversationId },
            res.message,
          ];
        });
        setLastMemories(res.memoriesRetrieved);
        setLastEngine(res.retrievalEngine);
        setLastRouteReason(res.route.reason);
        setLastModelUsed(res.message.model ?? res.route.model);
        if (res.route.reason.includes('fallback from')) {
          pushToast(`Retried with ${res.route.model} after transient API error`, 'info');
        }
        if (res.savedMemoryFacts.length > 0) {
          pushToast(`Remembered ${res.savedMemoryFacts.length} new fact(s)`, 'success');
        }
        void refreshConversations();
        void refreshHealth();

        if (settings?.voiceEnabled) {
          setIsSpeaking(true);
          speakText(res.message.content, {
            voiceName: settings.voiceName,
            rate: settings.voiceRate,
            onEnd: () => setIsSpeaking(false),
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to send message';
        pushToast(msg, 'error');
        setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
      } finally {
        setSending(false);
      }
    },
    [activeConvId, pushToast, refreshConversations, refreshHealth, routingMode, sending, settings]
  );

  const updateSettings = useCallback(
    async (patch: Partial<SakuraSettings>) => {
      const res = await api.updateSettings(patch);
      setSettings(res.settings);
      if (patch.routingMode) setRoutingMode(patch.routingMode);
      pushToast('Settings saved', 'success');
    },
    [pushToast]
  );

  const haltVoice = useCallback(() => {
    stopSpeaking();
    setIsSpeaking(false);
  }, []);

  return {
    view,
    setView,
    config,
    health,
    settings,
    hasGeminiKey,
    setHasGeminiKey,
    online,
    bootError,
    conversations,
    activeConvId,
    messages,
    sending,
    routingMode,
    setRoutingMode,
    lastMemories,
    lastEngine,
    lastRouteReason,
    lastModelUsed,
    isSpeaking,
    haltVoice,
    paletteOpen,
    setPaletteOpen,
    toasts,
    pushToast,
    refreshHealth,
    refreshSettings,
    refreshConversations,
    startNewChat,
    selectConversation,
    deleteConversation,
    togglePinConversation,
    sendMessage,
    updateSettings,
  };
}
