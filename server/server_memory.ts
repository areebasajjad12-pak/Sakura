import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MemoryRow, SakuraDB } from './server_db';

export interface ScoredMemory {
  id: string;
  content: string;
  summary: string | null;
  category: MemoryRow['category'];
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

const LOCAL_DIM = 192;

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []).filter(
    (t) => !STOP_WORDS.has(t)
  );
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her',
  'was', 'one', 'our', 'out', 'has', 'have', 'been', 'with', 'that', 'this',
  'from', 'they', 'will', 'would', 'there', 'their', 'what', 'about', 'which',
  'when', 'make', 'like', 'just', 'know', 'take', 'into', 'your', 'some', 'could',
]);

// Deterministic local hashed n-gram embedding (zero dependencies, works 100% offline!)
export function computeLocalEmbedding(text: string): number[] {
  const vec = new Float64Array(LOCAL_DIM);
  const clean = text.toLowerCase().trim();
  const tokens = tokenize(clean);

  // Word unigrams + character trigrams capture both exact terms and morphological similarity
  const features: string[] = [];
  for (const t of tokens) {
    features.push(`w:${t}`);
    for (let i = 0; i <= t.length - 3; i++) {
      features.push(`c:${t.slice(i, i + 3)}`);
    }
  }
  for (let i = 0; i < tokens.length - 1; i++) {
    features.push(`b:${tokens[i]}_${tokens[i + 1]}`);
  }

  for (const f of features) {
    let h = 2166136261;
    for (let i = 0; i < f.length; i++) {
      h ^= f.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = (h >>> 0) % LOCAL_DIM;
    const sign = ((h >>> 16) & 1) === 0 ? 1 : -1;
    const weight = f.startsWith('w:') ? 1.8 : f.startsWith('b:') ? 1.3 : 0.6;
    vec[idx] += sign * weight;
  }

  let norm = 0;
  for (let i = 0; i < LOCAL_DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < LOCAL_DIM; i++) vec[i] = Math.round((vec[i] / norm) * 10000) / 10000;
  }
  return Array.from(vec);
}

export function cosineSimilarity(a: number[] | null, b: number[] | null): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(na) * Math.sqrt(nb))));
}

function parseJsonArray<T>(raw: string | null, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export class ServerMemoryEngine {
  constructor(
    private db: SakuraDB,
    private getGoUrl: () => string | null,
    private getToken: () => string,
    private embedWithGemini: (text: string) => Promise<number[] | null>
  ) {}

  rowToClient(row: MemoryRow, scores?: { score: number; lexical: number; semantic: number; recency: number; engine: 'go' | 'node' }): ScoredMemory {
    return {
      id: row.id,
      content: row.content,
      summary: row.summary,
      category: row.category,
      tags: parseJsonArray<string>(row.tags, []),
      source: row.source,
      importance: row.importance,
      pinned: row.pinned === 1,
      embeddingKind: row.embedding_kind,
      accessCount: row.access_count,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      score: scores?.score ?? row.importance,
      lexical: scores?.lexical ?? 0,
      semantic: scores?.semantic ?? 0,
      recency: scores?.recency ?? 1,
      engine: scores?.engine ?? 'node',
    };
  }

  async addMemory(input: {
    content: string;
    summary?: string | null;
    category?: MemoryRow['category'];
    tags?: string[];
    source?: string;
    importance?: number;
    pinned?: boolean;
    useGeminiEmbedding?: boolean;
  }): Promise<ScoredMemory> {
    const now = Date.now();
    const id = crypto.randomUUID();
    const clean = input.content.trim();

    let embedding: number[] | null = null;
    let embeddingKind: 'gemini' | 'local' = 'local';
    if (input.useGeminiEmbedding !== false) {
      embedding = await this.embedWithGemini(clean).catch(() => null);
      if (embedding && embedding.length > 0) {
        embeddingKind = 'gemini';
      }
    }
    if (!embedding) {
      embedding = computeLocalEmbedding(clean);
      embeddingKind = 'local';
    }

    const row: MemoryRow = {
      id,
      content: clean,
      summary: input.summary ?? (clean.length > 90 ? clean.slice(0, 87) + '…' : null),
      category: input.category ?? 'fact',
      tags: JSON.stringify((input.tags ?? []).map((t) => t.toLowerCase().trim()).filter(Boolean)),
      source: input.source ?? 'manual',
      importance: Math.max(0.1, Math.min(1.0, input.importance ?? 0.65)),
      pinned: input.pinned ? 1 : 0,
      embedding: JSON.stringify(embedding),
      embedding_kind: embeddingKind,
      access_count: 0,
      created_at: now,
      updated_at: now,
    };

    // Deduplicate near-exact matches by content hash/normalized prefix
    const existing = this.db.get<MemoryRow>(
      'SELECT * FROM memories WHERE lower(trim(content)) = lower(trim(?)) LIMIT 1',
      [clean]
    );
    if (existing) {
      this.db.run(
        'UPDATE memories SET updated_at = ?, importance = MAX(importance, ?), access_count = access_count + 1 WHERE id = ?',
        [now, row.importance, existing.id]
      );
      const updated = this.db.get<MemoryRow>('SELECT * FROM memories WHERE id = ?', [existing.id])!;
      return this.rowToClient(updated);
    }

    this.db.run(
      `INSERT INTO memories (id, content, summary, category, tags, source, importance, pinned, embedding, embedding_kind, access_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.content,
        row.summary,
        row.category,
        row.tags,
        row.source,
        row.importance,
        row.pinned,
        row.embedding,
        row.embedding_kind,
        row.access_count,
        row.created_at,
        row.updated_at,
      ]
    );
    return this.rowToClient(row);
  }

  async search(query: string, opts?: { limit?: number; category?: string; recordAccess?: boolean }): Promise<{ results: ScoredMemory[]; engine: 'go' | 'node'; elapsedMs: number }> {
    const start = Date.now();
    const limit = Math.min(50, Math.max(1, opts?.limit ?? 8));
    const rows = opts?.category && opts.category !== 'all'
      ? this.db.all<MemoryRow>('SELECT * FROM memories WHERE category = ? ORDER BY pinned DESC, updated_at DESC', [opts.category])
      : this.db.all<MemoryRow>('SELECT * FROM memories ORDER BY pinned DESC, updated_at DESC');

    const q = query.trim();
    if (!q) {
      const top = rows.slice(0, limit).map((r) => this.rowToClient(r));
      return { results: top, engine: 'node', elapsedMs: Date.now() - start };
    }

    const useGemini = rows.some((r) => r.embedding_kind === 'gemini');
    const geminiVec = useGemini ? await this.embedWithGemini(q).catch(() => null) : null;
    const localVec = computeLocalEmbedding(q);

    // Optional acceleration through Go engine if enabled and running
    const goUrl = this.db.getSetting<boolean>('useGoEngine', true) ? this.getGoUrl() : null;
    if (goUrl && rows.length > 0) {
      try {
        const candidates = rows.map((r) => {
          const emb = parseJsonArray<number>(r.embedding, []);
          const matchesGemini = Boolean(geminiVec && r.embedding_kind === 'gemini' && emb.length === geminiVec.length);
          const matchesLocal = emb.length === localVec.length;
          return {
            id: r.id,
            text: `${r.content} ${parseJsonArray<string>(r.tags, []).join(' ')} ${r.category}`,
            embedding: matchesGemini || matchesLocal ? emb : undefined,
            importance: r.importance,
            updatedAt: r.updated_at,
          };
        });
        const resp = await fetch(`${goUrl}/api/search/rank`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Sakura-Token': this.getToken(),
          },
          body: JSON.stringify({
            query: q,
            queryEmbedding: geminiVec ?? localVec,
            candidates,
            limit,
          }),
          signal: AbortSignal.timeout(1800),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            results: Array<{ id: string; score: number; lexical: number; semantic: number; recency: number }>;
            elapsedMs: number;
          };
          const rowMap = new Map(rows.map((r) => [r.id, r]));
          const results: ScoredMemory[] = [];
          for (const hit of data.results) {
            const row = rowMap.get(hit.id);
            if (!row) continue;
            if (opts?.recordAccess) {
              this.db.run('UPDATE memories SET access_count = access_count + 1 WHERE id = ?', [row.id]);
            }
            results.push(this.rowToClient(row, { ...hit, engine: 'go' }));
          }
          return { results, engine: 'go', elapsedMs: data.elapsedMs ?? Date.now() - start };
        }
      } catch {
        // Fallback transparently to local Node hybrid scorer
      }
    }

    // Pure Node BM25 + cosine vector + recency + importance
    const qTokens = tokenize(q);
    const qSet = new Set(qTokens);
    const qLower = q.toLowerCase();
    const docCount = rows.length || 1;
    const docToks = rows.map((r) => tokenize(`${r.content} ${parseJsonArray<string>(r.tags, []).join(' ')} ${r.category}`));
    const docTFs = docToks.map((toks) => {
      const m = new Map<string, number>();
      for (const t of toks) m.set(t, (m.get(t) ?? 0) + 1);
      return m;
    });
    const avgLen = docToks.reduce((s, t) => s + t.length, 0) / docCount || 1;
    const df = new Map<string, number>();
    for (const qt of qSet) {
      let c = 0;
      for (const tf of docTFs) if (tf.has(qt)) c++;
      df.set(qt, c);
    }

    const k1 = 1.5;
    const b = 0.75;
    const rawLex = rows.map((r, i) => {
      let lex = 0;
      const dl = docToks[i].length;
      for (const qt of qSet) {
        const tf = docTFs[i].get(qt) ?? 0;
        if (tf === 0) continue;
        const n = df.get(qt) ?? 0;
        const idf = Math.log(1 + (docCount - n + 0.5) / (n + 0.5));
        lex += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / avgLen))));
      }
      if (r.content.toLowerCase().includes(qLower)) lex += 1.5;
      return lex;
    });
    const maxLex = Math.max(0, ...rawLex);
    const now = Date.now();

    const scored = rows.map((r, i) => {
      const lexNorm = maxLex > 0 ? rawLex[i] / maxLex : 0;
      const storedEmb = parseJsonArray<number>(r.embedding, []);
      const queryVec = r.embedding_kind === 'gemini' && geminiVec ? geminiVec : localVec;
      const sem = storedEmb.length === queryVec.length
        ? cosineSimilarity(queryVec, storedEmb)
        : cosineSimilarity(localVec, computeLocalEmbedding(r.content));
      const ageDays = Math.max(0, (now - r.updated_at) / 86_400_000);
      const recency = Math.exp(-ageDays / 45);
      const pinnedBoost = r.pinned === 1 ? 0.08 : 0;
      const score = Math.min(1, sem * 0.45 + lexNorm * 0.35 + recency * 0.1 + r.importance * 0.1 + pinnedBoost);
      return this.rowToClient(r, {
        score: Math.round(score * 10000) / 10000,
        lexical: Math.round(lexNorm * 10000) / 10000,
        semantic: Math.round(sem * 10000) / 10000,
        recency: Math.round(recency * 10000) / 10000,
        engine: 'node',
      });
    });

    const filtered = scored
      .filter((s) => s.score > 0.14 || s.lexical > 0 || s.semantic > 0.25)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    if (opts?.recordAccess) {
      for (const hit of filtered) {
        this.db.run('UPDATE memories SET access_count = access_count + 1 WHERE id = ?', [hit.id]);
      }
    }

    return { results: filtered, engine: 'node', elapsedMs: Date.now() - start };
  }

  // Deterministic offline extraction for explicit user memory statements
  extractHeuristicFacts(userMessage: string): Array<{ content: string; category: MemoryRow['category']; tags: string[]; importance: number }> {
    const out: Array<{ content: string; category: MemoryRow['category']; tags: string[]; importance: number }> = [];
    const text = userMessage.trim();
    const patterns: Array<{ re: RegExp; category: MemoryRow['category']; tag: string; imp: number; fmt: (m: RegExpMatchArray) => string }> = [
      { re: /\bremember that\s+([^.!?\n]{4,220})/i, category: 'fact', tag: 'explicit', imp: 0.9, fmt: (m) => m[1].trim() },
      { re: /\bmy name is\s+([A-Z][a-zA-Z\s'-]{1,40})/i, category: 'preference', tag: 'identity', imp: 0.95, fmt: (m) => `User's name is ${m[1].trim()}` },
      { re: /\bcall me\s+([A-Z][a-zA-Z\s'-]{1,30})/i, category: 'preference', tag: 'identity', imp: 0.9, fmt: (m) => `User prefers to be called ${m[1].trim()}` },
      { re: /\bi (?:really )?(?:prefer|love|like using)\s+([^.!?\n]{3,140})/i, category: 'preference', tag: 'preference', imp: 0.72, fmt: (m) => `User preference: ${m[0].trim()}` },
      { re: /\bi am working on\s+([^.!?\n]{3,160})/i, category: 'task', tag: 'project', imp: 0.8, fmt: (m) => `Current project: ${m[1].trim()}` },
      { re: /\bmy (?:favorite|go-to)\s+([^.!?\n]{3,120})/i, category: 'preference', tag: 'preference', imp: 0.7, fmt: (m) => `User fact: ${m[0].trim()}` },
    ];
    for (const p of patterns) {
      const m = text.match(p.re);
      if (m) {
        const formatted = p.fmt(m);
        // Avoid duplicating overlapping substring facts from the same sentence
        const dup = out.some(
          (existing) =>
            existing.content.toLowerCase().includes(m[1].trim().toLowerCase()) ||
            formatted.toLowerCase().includes(existing.content.toLowerCase())
        );
        if (!dup) {
          out.push({ content: formatted, category: p.category, tags: [p.tag], importance: p.imp });
        }
      }
    }
    return out;
  }

  async syncVaultToMemory(vaultDir: string): Promise<{ indexed: number; skipped: number }> {
    if (!fs.existsSync(vaultDir)) return { indexed: 0, skipped: 0 };
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const full = path.join(dir, entry.name);
        if (entry.isSymbolicLink()) continue; // never index files outside the vault via links
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) files.push(full);
      }
    };
    walk(vaultDir);

    let indexed = 0;
    let skipped = 0;
    for (const file of files.slice(0, 200)) {
      const content = fs.readFileSync(file, 'utf8').trim();
      if (!content || content.length < 10) {
        skipped++;
        continue;
      }
      const rel = path.relative(vaultDir, file).replace(/\\/g, '/');
      const titleMatch = content.match(/^#\s+(.+)$/m);
      const title = titleMatch ? titleMatch[1].trim() : path.basename(file, '.md');
      const tags = Array.from(new Set((content.match(/(?:^|\s)#([a-zA-Z][a-zA-Z0-9_-]{1,28})/g) ?? []).map((t) => t.trim().slice(1).toLowerCase())));
      const snippet = content.slice(0, 1200);
      const sourceKey = `vault:${rel}`;

      // Update existing vault memory in-place so re-syncing stays clean
      const existing = this.db.get<MemoryRow>('SELECT id FROM memories WHERE source = ? LIMIT 1', [sourceKey]);
      const emb = computeLocalEmbedding(`${title}\n${snippet}`);
      const now = Date.now();
      if (existing) {
        this.db.run(
          'UPDATE memories SET content = ?, summary = ?, tags = ?, embedding = ?, updated_at = ? WHERE id = ?',
          [snippet, `Vault note: ${title}`, JSON.stringify(['vault', ...tags]), JSON.stringify(emb), now, existing.id]
        );
      } else {
        await this.addMemory({
          content: snippet,
          summary: `Vault note: ${title}`,
          category: 'note',
          tags: ['vault', ...tags],
          source: sourceKey,
          importance: 0.72,
          useGeminiEmbedding: false,
        });
      }
      indexed++;
    }
    return { indexed, skipped };
  }
}
