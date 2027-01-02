import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import initSqlJs, { Database } from 'sql.js';
import { SAKURA_SELF_MEMORIES, SAKURA_SELF_KNOWLEDGE_VERSION } from './self_knowledge';

export interface ConversationRow {
  id: string;
  title: string;
  pinned: number;
  model: string;
  created_at: number;
  updated_at: number;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  model: string | null;
  memory_ids: string | null; // JSON array
  tool_calls: string | null; // JSON array
  tokens_in: number;
  tokens_out: number;
  created_at: number;
}

export interface MemoryRow {
  id: string;
  content: string;
  summary: string | null;
  category: 'fact' | 'preference' | 'conversation' | 'note' | 'task' | 'system';
  tags: string; // JSON array
  source: string;
  importance: number;
  pinned: number;
  embedding: string | null; // JSON number[]
  embedding_kind: string; // 'gemini' | 'local'
  access_count: number;
  created_at: number;
  updated_at: number;
}

export interface AutomationRow {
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
  action_payload: string; // JSON
  enabled: number;
  last_run_at: number | null;
  run_count: number;
  created_at: number;
}

export interface AutomationRunRow {
  id: string;
  automation_id: string;
  status: 'ok' | 'error';
  output: string;
  duration_ms: number;
  ran_at: number;
}

export interface ReminderRow {
  id: string;
  title: string;
  due_at: number;
  done: number;
  notified: number;
  created_at: number;
}

export interface VaultTokenRow {
  key: string;
  label: string;
  category: string;
  encrypted_value: string;
  masked_preview: string;
  updated_at: number;
}

export interface SlideDeckRow {
  id: string;
  title: string;
  theme: string;
  slides_json: string;
  created_at: number;
  updated_at: number;
}

export class SakuraDB {
  private db!: Database;
  public readonly dbPath: string;
  private persistTimer: NodeJS.Timeout | null = null;
  private dirty = false;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.dbPath = path.join(dataDir, 'sakura.db');
  }

  async init(): Promise<void> {
    const SQL = await initSqlJs();
    if (fs.existsSync(this.dbPath)) {
      const bytes = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(bytes);
    } else {
      this.db = new SQL.Database();
    }
    this.migrate();
    this.seedDefaults();
    this.flush();
  }

  private migrate(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0,
        model TEXT NOT NULL DEFAULT 'auto',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        model TEXT,
        memory_ids TEXT,
        tool_calls TEXT,
        tokens_in INTEGER NOT NULL DEFAULT 0,
        tokens_out INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        summary TEXT,
        category TEXT NOT NULL DEFAULT 'fact',
        tags TEXT NOT NULL DEFAULT '[]',
        source TEXT NOT NULL DEFAULT 'manual',
        importance REAL NOT NULL DEFAULT 0.6,
        pinned INTEGER NOT NULL DEFAULT 0,
        embedding TEXT,
        embedding_kind TEXT NOT NULL DEFAULT 'local',
        access_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS automations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        trigger_type TEXT NOT NULL DEFAULT 'manual',
        trigger_value TEXT NOT NULL DEFAULT '',
        action_type TEXT NOT NULL,
        action_payload TEXT NOT NULL DEFAULT '{}',
        enabled INTEGER NOT NULL DEFAULT 1,
        last_run_at INTEGER,
        run_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS automation_runs (
        id TEXT PRIMARY KEY,
        automation_id TEXT NOT NULL,
        status TEXT NOT NULL,
        output TEXT NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        ran_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        due_at INTEGER NOT NULL,
        done INTEGER NOT NULL DEFAULT 0,
        notified INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS vault_tokens (
        key TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'api',
        encrypted_value TEXT NOT NULL,
        masked_preview TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS slides (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        theme TEXT NOT NULL DEFAULT 'sakura-dark',
        slides_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_memories_cat ON memories(category, updated_at);
      CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(done, due_at);
    `);
  }

  private seedDefaults(): void {
    const memCount = this.get<{ c: number }>('SELECT COUNT(*) AS c FROM memories')?.c ?? 0;
    const now = Date.now();
    // Self-knowledge memories: versioned upsert. When the stored version is
    // older than SAKURA_SELF_KNOWLEDGE_VERSION (including installs seeded
    // before versioning existed), seed rows are refreshed so corrected facts
    // replace stale ones. The ON CONFLICT guard only ever updates rows whose
    // source is 'self-knowledge'; user memories are never touched, and
    // created_at/access_count survive an update.
    const storedSelfVersion = this.getSetting<number>('self_knowledge_version', 0);
    if (storedSelfVersion < SAKURA_SELF_KNOWLEDGE_VERSION) {
      for (const seed of SAKURA_SELF_MEMORIES) {
        this.run(
          `INSERT INTO memories (id, content, summary, category, tags, source, importance, pinned, embedding, embedding_kind, access_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             content = excluded.content,
             summary = excluded.summary,
             category = excluded.category,
             tags = excluded.tags,
             importance = excluded.importance,
             pinned = excluded.pinned,
             embedding = NULL,
             updated_at = excluded.updated_at
           WHERE memories.source = 'self-knowledge'`,
          [
            seed.id,
            seed.content,
            seed.summary,
            'system',
            JSON.stringify(seed.tags),
            'self-knowledge',
            0.95,
            1,
            null,
            'local',
            0,
            now,
            now,
          ]
        );
      }
      this.setSetting('self_knowledge_version', SAKURA_SELF_KNOWLEDGE_VERSION);
    }
    if (memCount === 0) {
      this.run(
        `INSERT INTO memories (id, content, summary, category, tags, source, importance, pinned, embedding, embedding_kind, access_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          'Sakura is my personal ambient AI operating system running locally on this computer with SQLite memory, encrypted vault tokens, Markdown notes, and optional Go engine acceleration.',
          'About Sakura local brain',
          'system',
          JSON.stringify(['sakura', 'system', 'architecture']),
          'system',
          0.95,
          1,
          null,
          'local',
          0,
          now,
          now,
        ]
      );
    }

    const autoCount = this.get<{ c: number }>('SELECT COUNT(*) AS c FROM automations')?.c ?? 0;
    if (autoCount === 0) {
      const seeds: Array<Omit<AutomationRow, 'id' | 'last_run_at' | 'run_count' | 'created_at'>> = [
        {
          name: 'System Health Snapshot',
          description: 'Capture live CPU, RAM usage, uptime, and platform details into the execution log.',
          trigger_type: 'manual',
          trigger_value: '',
          action_type: 'system_snapshot',
          action_payload: JSON.stringify({}),
          enabled: 1,
        },
        {
          name: 'Hydration & Stretch Pulse',
          description: 'Send a gentle desktop reminder every 60 minutes to blink, breathe, and stretch.',
          trigger_type: 'interval',
          trigger_value: '60',
          action_type: 'notify',
          action_payload: JSON.stringify({ title: 'Sakura Wellness Pulse', body: 'Pause for 60 seconds: drop your shoulders, drink water, and look 20ft away.' }),
          enabled: 0,
        },
        {
          name: 'Daily Focus Note',
          description: 'Create or append a fresh daily focus Markdown note inside your local Vault.',
          trigger_type: 'manual',
          trigger_value: '',
          action_type: 'create_note',
          action_payload: JSON.stringify({
            title: 'Daily Focus Log',
            content: '# Daily Focus Log\n\n- Top priority today:\n- Deep work block:\n- Notes & reflections:\n',
          }),
          enabled: 1,
        },
      ];
      for (const s of seeds) {
        this.run(
          `INSERT INTO automations (id, name, description, trigger_type, trigger_value, action_type, action_payload, enabled, last_run_at, run_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)`,
          [crypto.randomUUID(), s.name, s.description, s.trigger_type, s.trigger_value, s.action_type, s.action_payload, s.enabled, now]
        );
      }
    }

    const defaultSettings: Record<string, unknown> = {
      routingMode: 'auto',
      primaryModel: 'gemini-3.5-flash-lite',
      reasoningModel: 'gemini-3.1-pro-preview',
      liteModel: 'gemini-3.5-flash-lite',
      embeddingModel: 'gemini-embedding-001',
      temperature: 0.7,
      autoExtractMemories: true,
      useGoEngine: true,
      voiceEnabled: false,
      voiceName: '',
      voiceRate: 1.0,
      accentTheme: 'sakura',
      reducedMotion: false,
      minimizeToTray: true,
      clipboardWatcherEnabled: false,
      systemPrompt:
        "You are Sakura, a warm, sharp, and genuinely helpful personal AI living on the user's desktop. Talk naturally—friendly, lightly witty when it fits, and never robotic or overly formal. Keep answers clear, concise, and intelligent: lead with the real answer, skip corporate filler, and use your recalled local memories and vault notes naturally without awkwardly announcing 'as saved in your local memory.' When a desktop tool helps, invoke it directly.",
      externalVaultPath: '',
    };
    for (const [k, v] of Object.entries(defaultSettings)) {
      const existing = this.get<{ key: string }>('SELECT key FROM settings WHERE key = ?', [k]);
      if (!existing) {
        this.run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)', [k, JSON.stringify(v), now]);
      }
    }
    // Migrate legacy default primaryModel away from gemini-3.8-flash (frequent HTTP 503)
    const currentPrimary = this.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', ['primaryModel']);
    if (currentPrimary?.value === '"gemini-3.8-flash"') {
      this.run('UPDATE settings SET value = ?, updated_at = ? WHERE key = ?', [
        JSON.stringify('gemini-3.5-flash-lite'),
        now,
        'primaryModel',
      ]);
    }
    // Migrate legacy stiff default persona prompt to the warmer default (leaves custom user prompts untouched)
    const currentPrompt = this.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', ['systemPrompt']);
    if (currentPrompt && currentPrompt.value.includes('calm, sharp, deeply capable personal ambient operating system')) {
      this.run('UPDATE settings SET value = ?, updated_at = ? WHERE key = ?', [
        JSON.stringify(defaultSettings.systemPrompt),
        now,
        'systemPrompt',
      ]);
    }
  }

  private schedulePersist(): void {
    this.dirty = true;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flush();
    }, 250);
  }

  flush(): void {
    if (!this.db) return;
    const data = this.db.export();
    const tmp = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmp, Buffer.from(data));
    fs.renameSync(tmp, this.dbPath);
    this.dirty = false;
  }

  close(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (this.dirty) this.flush();
    this.db?.close();
  }

  run(sql: string, params: unknown[] = []): void {
    this.db.run(sql, params as never[]);
    this.schedulePersist();
  }

  all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params as never[]);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as unknown as T);
    }
    stmt.free();
    return rows;
  }

  get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | undefined {
    const rows = this.all<T>(sql, params);
    return rows[0];
  }

  getSetting<T>(key: string, fallback: T): T {
    const row = this.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
    if (!row) return fallback;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return fallback;
    }
  }

  getAllSettings(): Record<string, unknown> {
    const rows = this.all<{ key: string; value: string }>('SELECT key, value FROM settings');
    const out: Record<string, unknown> = {};
    for (const r of rows) {
      try {
        out[r.key] = JSON.parse(r.value);
      } catch {
        out[r.key] = r.value;
      }
    }
    return out;
  }

  setSetting(key: string, value: unknown): void {
    this.run(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      [key, JSON.stringify(value), Date.now()]
    );
  }

  getStats() {
    return {
      conversations: this.get<{ c: number }>('SELECT COUNT(*) AS c FROM conversations')?.c ?? 0,
      messages: this.get<{ c: number }>('SELECT COUNT(*) AS c FROM messages')?.c ?? 0,
      memories: this.get<{ c: number }>('SELECT COUNT(*) AS c FROM memories')?.c ?? 0,
      automations: this.get<{ c: number }>('SELECT COUNT(*) AS c FROM automations')?.c ?? 0,
      reminders: this.get<{ c: number }>('SELECT COUNT(*) AS c FROM reminders WHERE done = 0')?.c ?? 0,
      vaultTokens: this.get<{ c: number }>('SELECT COUNT(*) AS c FROM vault_tokens')?.c ?? 0,
      slides: this.get<{ c: number }>('SELECT COUNT(*) AS c FROM slides')?.c ?? 0,
      dbSizeBytes: fs.existsSync(this.dbPath) ? fs.statSync(this.dbPath).size : 0,
    };
  }

  exportBackup() {
    return {
      exportedAt: new Date().toISOString(),
      version: '1.0.0',
      conversations: this.all('SELECT * FROM conversations'),
      messages: this.all('SELECT * FROM messages'),
      memories: this.all('SELECT id, content, summary, category, tags, source, importance, pinned, access_count, created_at, updated_at FROM memories'),
      automations: this.all('SELECT * FROM automations'),
      reminders: this.all('SELECT * FROM reminders'),
      slides: this.all('SELECT * FROM slides'),
      settings: this.getAllSettings(),
    };
  }
}
