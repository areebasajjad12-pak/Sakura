export type AppView = 'chat' | 'brain' | 'vault' | 'automations' | 'slides' | 'settings';

export type RoutingMode = 'auto' | 'primary' | 'reasoning' | 'lite';

export interface SakuraBridgeConfig {
  serverUrl: string;
  goUrl: string | null;
  token: string;
  dataDir: string;
  vaultDir: string;
  platform: string;
  appVersion: string;
  hotkey: string;
}

export interface ServerHealth {
  status: string;
  service: string;
  version: string;
  uptimeSec: number;
  hasGeminiKey: boolean;
  dataDir: string;
  vaultDir: string;
  dbPath: string;
  goEngine: {
    online: boolean;
    url: string | null;
    goVersion?: string;
    goroutines?: number;
    heapMB?: number;
    numCPU?: number;
    uptimeSec?: number;
  };
  stats: {
    conversations: number;
    messages: number;
    memories: number;
    automations: number;
    reminders: number;
    vaultTokens: number;
    slides: number;
    dbSizeBytes: number;
  };
}

export interface Conversation {
  id: string;
  title: string;
  pinned: number;
  model: string;
  created_at: number;
  updated_at: number;
  message_count?: number;
}

export interface ToolCallRecord {
  name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  model: string | null;
  memoryIds?: string[];
  toolCalls?: ToolCallRecord[];
  tokens_in: number;
  tokens_out: number;
  created_at: number;
}

export interface MemoryItem {
  id: string;
  content: string;
  summary: string | null;
  category: 'fact' | 'preference' | 'conversation' | 'note' | 'task' | 'system';
  tags: string[];
  source: string;
  importance: number;
  pinned: boolean;
  embeddingKind: string;
  accessCount: number;
  createdAt: number;
  updatedAt: number;
  score: number;
  lexical: number;
  semantic: number;
  recency: number;
  engine: 'go' | 'node';
}

export interface MemoryGraphData {
  nodes: Array<{
    id: string;
    label: string;
    category: string;
    importance: number;
    tags: string[];
    pinned: boolean;
  }>;
  edges: Array<{ source: string; target: string; label: string }>;
}

export interface VaultNoteMeta {
  path: string;
  name: string;
  title: string;
  size: number;
  modified: number;
  wikiLinks: string[];
  tags: string[];
}

export interface AutomationItem {
  id: string;
  name: string;
  description: string;
  trigger_type: 'manual' | 'interval' | 'keyword';
  trigger_value: string;
  action_type:
    | 'notify'
    | 'system_snapshot'
    | 'create_note'
    | 'open_url'
    | 'open_folder'
    | 'launch_command'
    | 'git_status'
    | 'search_memory'
    | 'shell_safe';
  action_payload: string;
  enabled: number;
  last_run_at: number | null;
  run_count: number;
  created_at: number;
}

export interface AutomationRun {
  id: string;
  automation_id: string;
  status: 'ok' | 'error';
  output: string;
  duration_ms: number;
  ran_at: number;
}

export interface ReminderItem {
  id: string;
  title: string;
  due_at: number;
  done: number;
  notified: number;
  created_at: number;
}

export interface VaultTokenMeta {
  key: string;
  label: string;
  category: string;
  masked_preview: string;
  updated_at: number;
}

export type SlideLayout =
  | 'hero'
  | 'bullets'
  | 'two-column'
  | 'stats'
  | 'timeline'
  | 'diagram'
  | 'chart'
  | 'table';

export type SlideThemeId = 'sakura-dark' | 'minimal-light' | 'ocean-slate';

export type SlideChartType = 'bar' | 'line' | 'pie' | 'doughnut';

export interface SlideStat {
  label: string;
  value: string;
}

export interface SlideStep {
  title: string;
  detail: string;
}

export interface SlideChartSeries {
  name: string;
  values: number[];
}

export interface SlideChartData {
  type: SlideChartType;
  title?: string;
  labels: string[];
  series: SlideChartSeries[];
}

export interface SlideTableData {
  headers: string[];
  rows: string[][];
}

export interface SlideItem {
  id: string;
  title: string;
  subtitle: string;
  layout?: SlideLayout;
  bullets: string[];
  leftColumn?: string[];
  rightColumn?: string[];
  stats?: SlideStat[];
  steps?: SlideStep[];
  mermaidCode?: string;
  chartData?: SlideChartData;
  tableData?: SlideTableData;
  speakerNotes: string;
}

export interface SlideDeck {
  id: string;
  title: string;
  theme: SlideThemeId | string;
  slides: SlideItem[];
  created_at: number;
  updated_at: number;
}

export interface SakuraSettings {
  routingMode: RoutingMode;
  primaryModel: string;
  reasoningModel: string;
  liteModel: string;
  embeddingModel: string;
  temperature: number;
  autoExtractMemories: boolean;
  useGoEngine: boolean;
  voiceEnabled: boolean;
  voiceName: string;
  voiceRate: number;
  accentTheme: 'sakura' | 'cyan' | 'emerald';
  reducedMotion: boolean;
  minimizeToTray: boolean;
  clipboardWatcherEnabled?: boolean;
  systemPrompt: string;
  externalVaultPath: string;
}

export interface LogEntry {
  ts: number;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface SystemSnapshot {
  hostname: string;
  platform: string;
  release: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  totalMemGB: number;
  usedMemGB: number;
  memPercent: number;
  uptimeHours: number;
  nodeVersion: string;
  loadAvg: number[];
}

export interface ScreenCapturePayload {
  dataUrl: string;
  base64: string;
  mimeType: string;
  width: number;
  height: number;
}

export interface ClipboardHistoryItem {
  id: string;
  text: string;
  copiedAt: number;
}

export interface ClipboardPayload {
  latest: ClipboardHistoryItem | null;
  history: ClipboardHistoryItem[];
}

export interface SakuraDesktopAPI {
  getConfig: () => Promise<SakuraBridgeConfig>;
  windowControl: (action: 'minimize' | 'maximize' | 'close') => Promise<void>;
  quit: () => Promise<void>;
  notify: (title: string, body: string) => Promise<boolean>;
  openExternal: (url: string) => Promise<boolean>;
  openPath: (targetPath: string) => Promise<boolean>;
  pickFolder: () => Promise<string | null>;
  saveFile: (opts: {
    defaultName: string;
    content: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }) => Promise<string | null>;
  readClipboard: () => Promise<string>;
  writeClipboard: (text: string) => Promise<boolean>;
  getSystemInfo: () => Promise<Record<string, unknown>>;
  setAutoLaunch: (enabled: boolean) => Promise<boolean>;
  captureScreen: () => Promise<ScreenCapturePayload | null>;
  hudResize: (height: number) => Promise<void>;
  hudHide: () => Promise<void>;
  openMainWindow: () => Promise<void>;
  setClipboardWatcher: (enabled: boolean) => Promise<boolean>;
  getClipboardHistory: () => Promise<ClipboardPayload>;
  onWindowState: (cb: (state: { maximized: boolean }) => void) => () => void;
  onHudShow: (cb: () => void) => () => void;
  onHudCapture: (cb: (capture: ScreenCapturePayload) => void) => () => void;
  onHudClipboard: (cb: (payload: ClipboardPayload) => void) => () => void;
}

declare global {
  interface Window {
    sakura?: SakuraDesktopAPI;
  }
}
