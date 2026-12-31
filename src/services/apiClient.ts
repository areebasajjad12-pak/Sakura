import type {
  AutomationItem,
  AutomationRun,
  ChatMessage,
  Conversation,
  LogEntry,
  MemoryGraphData,
  MemoryItem,
  ReminderItem,
  RoutingMode,
  SakuraBridgeConfig,
  SakuraSettings,
  ServerHealth,
  SlideDeck,
  SlideItem,
  SystemSnapshot,
  VaultNoteMeta,
  VaultTokenMeta,
} from '../types';

let cachedConfig: SakuraBridgeConfig | null = null;

export async function getBridgeConfig(): Promise<SakuraBridgeConfig> {
  if (cachedConfig) return cachedConfig;
  if (window.sakura) {
    cachedConfig = await window.sakura.getConfig();
    return cachedConfig;
  }
  cachedConfig = {
    serverUrl: 'http://127.0.0.1:4177',
    goUrl: null,
    token: '',
    dataDir: '~/.sakura-os',
    vaultDir: '~/.sakura-os/vault',
    platform: 'web',
    appVersion: '1.0.0',
    hotkey: 'Alt+Space',
  };
  return cachedConfig;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const cfg = await getBridgeConfig();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (cfg.token) {
    headers['X-Sakura-Token'] = cfg.token;
  }
  const res = await fetch(`${cfg.serverUrl}${path}`, { ...init, headers });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(errBody.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<ServerHealth>('/health'),
  logs: () => request<{ logs: LogEntry[] }>('/api/logs'),
  systemSnapshot: () => request<SystemSnapshot>('/api/system/snapshot'),

  getSettings: () =>
    request<{
      settings: SakuraSettings;
      hasGeminiKey: boolean;
      dataDir: string;
      vaultDir: string;
      dbPath: string;
      stats: ServerHealth['stats'];
    }>('/api/settings'),
  updateSettings: (patch: Partial<SakuraSettings>) =>
    request<{ settings: SakuraSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  listGeminiModels: () => request<{ models: string[] }>('/api/gemini/models'),
  testGemini: () =>
    request<{ ok: boolean; model: string; latencyMs: number; message: string }>('/api/gemini/test', {
      method: 'POST',
    }),
  transcribeAudio: (audioBase64: string, mimeType = 'audio/webm') =>
    request<{ text: string; modelUsed: string }>('/api/audio/transcribe', {
      method: 'POST',
      body: JSON.stringify({ audioBase64, mimeType }),
    }),

  listConversations: () => request<{ conversations: Conversation[] }>('/api/conversations'),
  createConversation: (title?: string, model?: RoutingMode) =>
    request<{ conversation: Conversation }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ title, model }),
    }),
  updateConversation: (id: string, patch: { title?: string; pinned?: boolean }) =>
    request<{ conversation: Conversation }>(`/api/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteConversation: (id: string) =>
    request<{ ok: boolean }>(`/api/conversations/${id}`, { method: 'DELETE' }),
  getMessages: (convId: string) =>
    request<{ messages: ChatMessage[] }>(`/api/conversations/${convId}/messages`),
  sendChat: (payload: {
    conversationId?: string;
    message: string;
    routingMode?: RoutingMode;
    imageBase64?: string;
    mimeType?: string;
  }) =>
    request<{
      conversationId: string;
      route: { model: string; tier: string; reason: string };
      userMessageId: string;
      message: ChatMessage;
      memoriesRetrieved: MemoryItem[];
      retrievalEngine: 'go' | 'node';
      retrievalMs: number;
      savedMemoryFacts: string[];
    }>('/api/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listMemories: (category = 'all') =>
    request<{ memories: MemoryItem[] }>(`/api/memories?category=${encodeURIComponent(category)}`),
  searchMemories: (query: string, category = 'all', limit = 20) =>
    request<{ results: MemoryItem[]; engine: 'go' | 'node'; elapsedMs: number }>('/api/memories/search', {
      method: 'POST',
      body: JSON.stringify({ query, category, limit }),
    }),
  addMemory: (payload: {
    content: string;
    category?: MemoryItem['category'];
    tags?: string[];
    importance?: number;
    pinned?: boolean;
  }) =>
    request<{ memory: MemoryItem }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMemory: (
    id: string,
    patch: Partial<Pick<MemoryItem, 'content' | 'category' | 'tags' | 'importance' | 'pinned'>>
  ) =>
    request<{ memory: MemoryItem }>(`/api/memories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteMemory: (id: string) =>
    request<{ ok: boolean }>(`/api/memories/${id}`, { method: 'DELETE' }),
  memoryGraph: () => request<MemoryGraphData>('/api/memories/graph'),

  listVaultNotes: () =>
    request<{ notes: VaultNoteMeta[]; vaultDir: string; indexer: 'go' | 'node'; elapsedMs: number }>(
      '/api/vault/notes'
    ),
  readVaultNote: (notePath: string) =>
    request<{ path: string; content: string; modified: number }>(
      `/api/vault/note?path=${encodeURIComponent(notePath)}`
    ),
  saveVaultNote: (notePath: string, content: string) =>
    request<{ ok: boolean; path: string; modified: number }>('/api/vault/note', {
      method: 'PUT',
      body: JSON.stringify({ path: notePath, content }),
    }),
  deleteVaultNote: (notePath: string) =>
    request<{ ok: boolean }>(`/api/vault/note?path=${encodeURIComponent(notePath)}`, {
      method: 'DELETE',
    }),
  syncVault: () => request<{ indexed: number; skipped: number }>('/api/vault/sync', { method: 'POST' }),

  listAutomations: () =>
    request<{ automations: AutomationItem[]; runs: AutomationRun[] }>('/api/automations'),
  createAutomation: (payload: {
    name: string;
    description?: string;
    trigger_type: AutomationItem['trigger_type'];
    trigger_value?: string;
    action_type: AutomationItem['action_type'];
    action_payload?: Record<string, unknown>;
    enabled?: boolean;
  }) =>
    request<{ automation: AutomationItem }>('/api/automations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  toggleAutomation: (id: string, enabled: boolean) =>
    request<{ automation: AutomationItem }>(`/api/automations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  deleteAutomation: (id: string) =>
    request<{ ok: boolean }>(`/api/automations/${id}`, { method: 'DELETE' }),
  runAutomation: (id: string) =>
    request<{ status: 'ok' | 'error'; output: string; durationMs: number }>(`/api/automations/${id}/run`, {
      method: 'POST',
    }),

  listReminders: () => request<{ reminders: ReminderItem[] }>('/api/reminders'),
  createReminder: (title: string, dueAt: number) =>
    request<{ reminder: ReminderItem }>('/api/reminders', {
      method: 'POST',
      body: JSON.stringify({ title, dueAt }),
    }),
  toggleReminder: (id: string, done: boolean) =>
    request<{ reminder: ReminderItem }>(`/api/reminders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ done }),
    }),
  deleteReminder: (id: string) =>
    request<{ ok: boolean }>(`/api/reminders/${id}`, { method: 'DELETE' }),

  listTokens: () => request<{ tokens: VaultTokenMeta[] }>('/api/vault/tokens'),
  saveToken: (payload: { key: string; label: string; category: string; value: string }) =>
    request<{ token: VaultTokenMeta; hasGeminiKey: boolean }>('/api/vault/tokens', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteToken: (key: string) =>
    request<{ ok: boolean; hasGeminiKey: boolean }>(`/api/vault/tokens/${encodeURIComponent(key)}`, {
      method: 'DELETE',
    }),

  listSlides: () => request<{ decks: SlideDeck[] }>('/api/slides'),
  generateSlides: (topic: string, count = 6, theme = 'sakura-dark') =>
    request<{ deck: SlideDeck }>('/api/slides/generate', {
      method: 'POST',
      body: JSON.stringify({ topic, count, theme }),
    }),
  slideAction: (payload: {
    deckTitle: string;
    slide: SlideItem;
    action: 'concise' | 'diagram' | 'notes';
  }) =>
    request<{ slide: SlideItem; modelUsed: string }>('/api/slides/action', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  saveSlides: (id: string, payload: { title?: string; theme?: string; slides?: SlideItem[] }) =>
    request<{ deck: SlideDeck }>(`/api/slides/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteSlides: (id: string) =>
    request<{ ok: boolean }>(`/api/slides/${id}`, { method: 'DELETE' }),

  exportBackup: () => request<Record<string, unknown>>('/api/backup/export'),
  pingGo: () =>
    request<{ online: boolean; latencyMs?: number; metrics?: Record<string, unknown>; message?: string }>(
      '/api/go/ping',
      { method: 'POST' }
    ),
};
