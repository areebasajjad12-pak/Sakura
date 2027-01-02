import { SakuraDB } from './server_db';
import { CryptoVault } from './crypto_vault';
import { SAKURA_VISION_SELF_NOTE } from './self_knowledge';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_FLASH_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_PERSONA_PROMPT =
  "You are Sakura, a warm, sharp, and genuinely helpful personal AI living on the user's desktop. Talk naturally—friendly, lightly witty when it fits, and never robotic or overly formal. Keep answers clear, concise, and intelligent: lead with the real answer, skip corporate filler, and use your recalled local memories and vault notes naturally without awkwardly announcing 'as saved in your local memory.' When a desktop tool helps, invoke it directly.";
const RETRY_STATUS_CODES = new Set([429, 503]);

export interface GeminiToolDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export const SAKURA_TOOL_DECLARATIONS: GeminiToolDeclaration[] = [
  {
    name: 'get_system_status',
    description:
      'Inspect live local computer telemetry including CPU cores, RAM usage, OS platform, hostname, and uptime. Always quote the exact numeric values (usedMemGB, totalMemGB, memPercent) or summary returned — never output placeholder braces like {usedMemGB}.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'remember_fact',
    description: 'Save an important fact, preference, or project detail into Sakura persistent local brain memory.',
    parameters: {
      type: 'OBJECT',
      properties: {
        content: { type: 'STRING', description: 'The concise fact or preference to remember.' },
        category: {
          type: 'STRING',
          enum: ['fact', 'preference', 'task', 'note'],
          description: 'Category of memory.',
        },
        tags: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'Short lowercase keyword tags.',
        },
        importance: { type: 'NUMBER', description: 'Importance from 0.1 to 1.0' },
      },
      required: ['content'],
    },
  },
  {
    name: 'search_memories',
    description: 'Search Sakura local brain and indexed vault notes using hybrid BM25 + vector similarity.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Search query to look up in local memory.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'create_reminder',
    description: 'Schedule a local desktop reminder notification for the user.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Reminder message.' },
        minutesFromNow: { type: 'NUMBER', description: 'Delay in minutes from right now.' },
      },
      required: ['title', 'minutesFromNow'],
    },
  },
  {
    name: 'save_vault_note',
    description: 'Create or overwrite a Markdown note inside the user’s local Sakura Obsidian-compatible Vault.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Note title (also used for filename).' },
        content: { type: 'STRING', description: 'Markdown body of the note.' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'list_automations',
    description: 'List the user’s configured local Sakura desktop automations.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'run_saved_automation',
    description:
      'Run a saved local Sakura automation by its EXACT name or ID (partial names are rejected). Consequential actions (launch_command, open_url, open_folder, create_note, git_status) only request user confirmation in the UI; they do not run until the user approves.',
    parameters: {
      type: 'OBJECT',
      properties: {
        nameOrId: { type: 'STRING', description: 'Exact name or ID of the saved automation, copied verbatim from list_automations.' },
      },
      required: ['nameOrId'],
    },
  },
  {
    name: 'get_git_status',
    description: 'Run safe read-only `git status -s` in a local project directory path and return changed files.',
    parameters: {
      type: 'OBJECT',
      properties: {
        folderPath: { type: 'STRING', description: 'Absolute path to the local git repository folder.' },
      },
      required: ['folderPath'],
    },
  },
];

export interface ChatTurn {
  role: 'user' | 'model';
  parts: Array<Record<string, unknown>>;
}

export class GeminiProxy {
  constructor(
    private db: SakuraDB,
    private vault: CryptoVault
  ) {}

  getApiKey(): string | null {
    const envKey = process.env.GEMINI_API_KEY?.trim();
    if (envKey) return envKey;
    const row = this.db.get<{ encrypted_value: string }>('SELECT encrypted_value FROM vault_tokens WHERE key = ?', ['GEMINI_API_KEY']);
    if (!row) return null;
    try {
      return this.vault.decrypt(row.encrypted_value);
    } catch {
      return null;
    }
  }

  hasApiKey(): boolean {
    return Boolean(this.getApiKey());
  }

  async embedText(text: string): Promise<number[] | null> {
    const key = this.getApiKey();
    if (!key) return null;
    const model = this.db.getSetting<string>('embeddingModel', 'gemini-embedding-001');
    const url = `${GEMINI_BASE}/models/${encodeURIComponent(model)}:embedContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        content: { parts: [{ text: text.slice(0, 2000) }] },
        outputDimensionality: 256,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { embedding?: { values?: number[] } };
    return data.embedding?.values ?? null;
  }

  async listModels(): Promise<string[]> {
    const key = this.getApiKey();
    if (!key) return [];
    const res = await fetch(`${GEMINI_BASE}/models?pageSize=100`, {
      headers: { 'x-goog-api-key': key },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      throw new Error(`Gemini models API returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      models?: Array<{ name: string; supportedGenerationMethods?: string[] }>;
    };
    return (data.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''))
      .filter((name) => name.includes('gemini'));
  }

  async testConnection(): Promise<{ ok: boolean; model: string; latencyMs: number; message: string }> {
    const key = this.getApiKey();
    if (!key) {
      return { ok: false, model: '', latencyMs: 0, message: 'No Gemini API key stored yet.' };
    }
    const model = this.db.getSetting<string>('primaryModel', DEFAULT_FLASH_MODEL);
    const t0 = Date.now();
    try {
      const models = await this.listModels();
      const latencyMs = Date.now() - t0;
      const found = models.includes(model);
      return {
        ok: true,
        model: found ? model : models[0] ?? model,
        latencyMs,
        message: found
          ? `Connected to Gemini (${models.length} models available; ${model} ready).`
          : `Connected (${models.length} models available). Tip: pick a listed model if "${model}" differs from your account tier.`,
      };
    } catch (err) {
      return {
        ok: false,
        model,
        latencyMs: Date.now() - t0,
        message: err instanceof Error ? err.message : 'Failed to reach Gemini API.',
      };
    }
  }

  async generateWithTools(opts: {
    model: string;
    systemInstruction: string;
    contents: ChatTurn[];
    temperature: number;
    enableTools?: boolean;
    imageBase64?: string;
    mimeType?: string;
  }): Promise<{
    text: string;
    functionCalls: Array<{ name: string; args: Record<string, unknown> }>;
    tokensIn: number;
    tokensOut: number;
    rawContent?: ChatTurn;
    modelUsed: string;
    fellBackFrom?: string;
  }> {
    const key = this.getApiKey();
    if (!key) {
      throw new Error('NO_API_KEY');
    }

    // Attach optional image payload to the latest user turn as inline_data if not already present
    const normalizedContents = opts.imageBase64
      ? opts.contents.map((turn, idx) => {
          if (idx === opts.contents.length - 1 && turn.role === 'user') {
            const hasInline = turn.parts.some((p) => Boolean(p.inline_data));
            if (!hasInline) {
              return {
                ...turn,
                parts: [
                  ...turn.parts,
                  {
                    inline_data: {
                      mime_type: opts.mimeType || 'image/jpeg',
                      data: opts.imageBase64,
                    },
                  },
                ],
              };
            }
          }
          return turn;
        })
      : opts.contents;

    // Vision note goes BEFORE the changelog final-word block so the
    // changelog stays last (recency) even on screenshot turns.
    const visionNote = `The user has attached a live screenshot of their screen. Focus your answer directly on what is visible in the screenshot right now. Only mention recalled local memories if they directly relate to what is on screen. ${SAKURA_VISION_SELF_NOTE}`;
    const changelogMarker = '--- YOUR CHANGELOG (FINAL WORD';
    const systemInstruction = !opts.imageBase64
      ? opts.systemInstruction
      : opts.systemInstruction.includes(changelogMarker)
        ? opts.systemInstruction.replace(changelogMarker, `${visionNote}\n\n${changelogMarker}`)
        : `${opts.systemInstruction}\n\n${visionNote}`;

    const sendOnce = async (modelId: string) => {
      const url = `${GEMINI_BASE}/models/${encodeURIComponent(modelId)}:generateContent`;
      const body: Record<string, unknown> = {
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: normalizedContents,
        generationConfig: {
          temperature: Math.max(0, Math.min(2, opts.temperature)),
        },
      };
      if (opts.enableTools !== false) {
        body.tools = [{ functionDeclarations: SAKURA_TOOL_DECLARATIONS }];
      }
      return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(25000),
      });
    };

    let activeModel = opts.model;
    let fellBackFrom: string | undefined;
    let res = await sendOnce(activeModel);

    // Automatic single fallback on transient 503/429 errors if not already using Flash-Lite
    if (!res.ok && RETRY_STATUS_CODES.has(res.status) && activeModel !== DEFAULT_FLASH_MODEL) {
      const primaryStatus = res.status;
      await res.body?.cancel().catch(() => {});
      fellBackFrom = `${activeModel} (HTTP ${primaryStatus})`;
      activeModel = DEFAULT_FLASH_MODEL;
      res = await sendOnce(activeModel);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const hint = fellBackFrom ? ` [fallback from ${fellBackFrom}]` : '';
      throw new Error(`Gemini HTTP ${res.status}${hint}: ${errText.slice(0, 300)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { role?: string; parts?: Array<Record<string, unknown>> };
      }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const texts: string[] = [];
    const functionCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
    for (const part of parts) {
      if (typeof part.text === 'string' && !part.thought) {
        texts.push(part.text);
      } else if (part.functionCall && typeof part.functionCall === 'object') {
        const fc = part.functionCall as { name?: string; args?: Record<string, unknown> };
        if (fc.name) {
          functionCalls.push({ name: fc.name, args: fc.args ?? {} });
        }
      }
    }

    return {
      text: texts.join('\n').trim(),
      functionCalls,
      tokensIn: data.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: data.usageMetadata?.candidatesTokenCount ?? 0,
      rawContent: parts.length > 0 ? { role: 'model', parts } : undefined,
      modelUsed: activeModel,
      fellBackFrom,
    };
  }

  async extractMemoriesWithGemini(userText: string, assistantText: string): Promise<Array<{ content: string; category: 'fact' | 'preference' | 'task' | 'note'; tags: string[]; importance: number }>> {
    const key = this.getApiKey();
    if (!key) return [];
    const model = this.db.getSetting<string>('liteModel', 'gemini-3.5-flash-lite');
    const prompt = `Extract ONLY durable, useful facts, user preferences, ongoing projects, or important details worth remembering across future conversations from the exchange below.
Ignore greetings, transient small talk, or already obvious statements.
Return a strict JSON array (or [] if nothing durable). Each item: {"content":"...","category":"fact|preference|task|note","tags":["tag1"],"importance":0.1-1.0}.

USER: ${userText.slice(0, 1200)}
ASSISTANT: ${assistantText.slice(0, 1200)}`;
    try {
      const res = await this.generateWithTools({
        model,
        systemInstruction: 'Return only a valid JSON array. No markdown fences or prose.',
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        temperature: 0.1,
        enableTools: false,
      });
      const cleaned = res.text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((x) => x && typeof x.content === 'string' && x.content.trim().length > 5)
        .slice(0, 3)
        .map((x) => ({
          content: String(x.content).trim().slice(0, 400),
          category: ['fact', 'preference', 'task', 'note'].includes(x.category) ? x.category : 'fact',
          tags: Array.isArray(x.tags) ? x.tags.slice(0, 5).map((t: unknown) => String(t).toLowerCase()) : [],
          importance: typeof x.importance === 'number' ? Math.max(0.2, Math.min(1, x.importance)) : 0.65,
        }));
    } catch {
      return [];
    }
  }

  async generateSlides(topic: string, slideCount: number): Promise<SlidePayload[]> {
    const key = this.getApiKey();
    if (!key) throw new Error('NO_API_KEY');
    const model = this.db.getSetting<string>('primaryModel', DEFAULT_FLASH_MODEL);
    const mustIncludeRich = slideCount >= 5
      ? 'Follow a natural narrative arc mixing layouts: Hero → Bullets or Two-Column → Stats, Chart, or Table → Diagram (valid Mermaid) → Timeline or Summary. Include at least ONE "diagram" slide AND at least ONE data-driven slide ("stats", "chart", or "table").'
      : 'Mix layouts naturally (Hero first, then varied layouts; do not repeat "bullets" consecutively).';

    const prompt = `Create a crisp, specific, domain-expert ${slideCount}-slide presentation deck about: "${topic}".

Available layouts (slide 1 MUST be "hero"):
- "hero": Title slide with title, subtitle, and 2-3 short highlight bullets (rendered as rounded pill chips).
- "bullets": Focused slide with 3-5 concrete, punchy bullets (no filler).
- "two-column": Comparison / Pros & Cons / Before & After with leftColumn (3-4 items) and rightColumn (3-4 items).
- "stats": Key metrics or facts with stats: [{"label":"...","value":"..."}] (3-4 concise items) plus 1-2 optional takeaway bullets.
- "chart": Real data visualization with chartData: {"type":"bar|line|pie|doughnut","title":"...","labels":["A","B","C","D"],"series":[{"name":"Metric","values":[12,28,45,60]}]} plus 1-2 takeaway bullets. Keep values numeric and labels/values arrays equal length.
- "table": Clean structured comparison or matrix with tableData: {"headers":["Col1","Col2","Col3"],"rows":[["...","...","..."],["...","...","..."]]} (3-4 columns, 3-5 rows).
- "timeline": Ordered process, roadmap, or phases with steps: [{"title":"...","detail":"..."}] (3-5 steps).
- "diagram": Architecture, workflow, or concept map with mermaidCode (valid Mermaid syntax starting with flowchart LR, flowchart TD, or sequenceDiagram; quote labels containing parentheses or special characters; avoid HTML tags).

Rules:
- ${mustIncludeRich}
- NEVER use generic filler like "Core problem we are solving", "Elaborate on X", or "Key Metrics". Every word must be specific to "${topic}".
- Write concise, natural presenter speakerNotes (2-3 sentences each) tailored to that exact slide.
- Return ONLY a valid JSON array with no markdown code fences.

Schema per slide:
{"layout":"hero|bullets|two-column|stats|timeline|diagram|chart|table","title":"...","subtitle":"...","bullets":["..."],"leftColumn":["..."],"rightColumn":["..."],"stats":[{"label":"...","value":"..."}],"steps":[{"title":"...","detail":"..."}],"chartData":{"type":"bar","title":"...","labels":["..."],"series":[{"name":"...","values":[1]}]},"tableData":{"headers":["..."],"rows":[["..."]]},"mermaidCode":"...","speakerNotes":"..."}`;

    const res = await this.generateWithTools({
      model,
      systemInstruction: 'Return ONLY a valid JSON array of slide objects. No markdown fences or prose.',
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      temperature: 0.65,
      enableTools: false,
    });
    const cleaned = res.text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    if (!Array.isArray(parsed)) throw new Error('Unexpected slide output format');
    return parsed.map((s, idx) => normalizeSlidePayload(s, idx));
  }

  async enhanceSlide(
    deckTitle: string,
    slide: SlidePayload,
    action: 'concise' | 'diagram' | 'notes'
  ): Promise<{ slide: SlidePayload; modelUsed: string }> {
    const key = this.getApiKey();
    if (!key) throw new Error('NO_API_KEY');
    const model = this.db.getSetting<string>('primaryModel', DEFAULT_FLASH_MODEL);

    let instruction = '';
    if (action === 'concise') {
      instruction = `Rewrite this slide to be sharper, punchier, and executive-ready (max 10 words per bullet, strong verbs, keep the exact same layout "${slide.layout ?? 'bullets'}" and preserve its structured fields including stats/steps/chartData/tableData). Return ONLY the updated slide JSON object.`;
    } else if (action === 'diagram') {
      instruction = `Convert this slide into layout "diagram" with clean, valid Mermaid syntax in "mermaidCode" (use flowchart LR, flowchart TD, or sequenceDiagram; quote node labels containing parentheses or special characters; NO HTML tags). Keep 1-2 short takeaway bullets too. Return ONLY the updated slide JSON object.`;
    } else {
      instruction = `Write crisp, natural, ready-to-speak presenter notes (3-4 sentences with a smooth transition) specifically for this slide inside "speakerNotes". Keep all other fields intact. Return ONLY the updated slide JSON object.`;
    }

    const res = await this.generateWithTools({
      model,
      systemInstruction: 'Return ONLY a single valid JSON object representing the updated slide. No markdown fences or prose.',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Deck topic: "${deckTitle}"\nCurrent slide JSON:\n${JSON.stringify(slide)}\n\nTask: ${instruction}`,
            },
          ],
        },
      ],
      temperature: 0.45,
      enableTools: false,
    });

    const cleaned = res.text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const updated = normalizeSlidePayload({ ...slide, ...parsed, id: slide.id }, 0);
    if (action === 'diagram') updated.layout = 'diagram';
    return { slide: updated, modelUsed: res.modelUsed };
  }

  async transcribeAudio(
    audioBase64: string,
    mimeType = 'audio/webm'
  ): Promise<{ text: string; modelUsed: string }> {
    const key = this.getApiKey();
    if (!key) throw new Error('NO_API_KEY');
    const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
    const res = await this.generateWithTools({
      model: DEFAULT_FLASH_MODEL,
      systemInstruction:
        'Transcribe the user speech accurately and concisely. Return ONLY the spoken transcript text with no quotes, labels, or commentary. If silent or unintelligible, return an empty string.',
      contents: [
        {
          role: 'user',
          parts: [
            { text: 'Transcribe this audio clip verbatim.' },
            {
              inline_data: {
                mime_type: mimeType,
                data: cleanBase64,
              },
            },
          ],
        },
      ],
      temperature: 0.0,
      enableTools: false,
    });
    return { text: res.text.trim(), modelUsed: res.modelUsed };
  }
}

export type SlideLayoutType =
  | 'hero'
  | 'bullets'
  | 'two-column'
  | 'stats'
  | 'timeline'
  | 'diagram'
  | 'chart'
  | 'table';

export interface SlideChartPayload {
  type: 'bar' | 'line' | 'pie' | 'doughnut';
  title?: string;
  labels: string[];
  series: Array<{ name: string; values: number[] }>;
}

export interface SlideTablePayload {
  headers: string[];
  rows: string[][];
}

export interface SlidePayload {
  id: string;
  title: string;
  subtitle: string;
  layout: SlideLayoutType;
  bullets: string[];
  leftColumn?: string[];
  rightColumn?: string[];
  stats?: Array<{ label: string; value: string }>;
  steps?: Array<{ title: string; detail: string }>;
  mermaidCode?: string;
  chartData?: SlideChartPayload;
  tableData?: SlideTablePayload;
  speakerNotes: string;
}

const VALID_LAYOUTS = new Set<SlideLayoutType>([
  'hero',
  'bullets',
  'two-column',
  'stats',
  'timeline',
  'diagram',
  'chart',
  'table',
]);

const VALID_CHART_TYPES = new Set<SlideChartPayload['type']>(['bar', 'line', 'pie', 'doughnut']);

function cleanMermaidCode(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(/^```mermaid\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  return cleaned || undefined;
}

function normalizeChartData(raw: unknown): SlideChartPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const c = raw as Record<string, unknown>;
  const rawType = String(c.type ?? 'bar').toLowerCase() as SlideChartPayload['type'];
  const type = VALID_CHART_TYPES.has(rawType) ? rawType : 'bar';
  const labels = Array.isArray(c.labels)
    ? c.labels.map((l) => String(l).trim()).filter(Boolean).slice(0, 10)
    : [];
  const rawSeries = Array.isArray(c.series) ? c.series : [];
  const series = rawSeries
    .filter((s) => s && typeof s === 'object')
    .map((s, idx) => {
      const obj = s as Record<string, unknown>;
      const values = Array.isArray(obj.values)
        ? obj.values.map((v) => {
            const n = Number(v);
            return Number.isFinite(n) ? n : 0;
          })
        : [];
      return {
        name: String(obj.name ?? `Series ${idx + 1}`).trim(),
        values: labels.length > 0 ? values.slice(0, labels.length) : values.slice(0, 10),
      };
    })
    .filter((s) => s.values.length > 0)
    .slice(0, 4);

  if (labels.length === 0 || series.length === 0) return undefined;
  // Pad values if shorter than labels
  for (const s of series) {
    while (s.values.length < labels.length) s.values.push(0);
  }
  return {
    type,
    title: typeof c.title === 'string' && c.title.trim() ? c.title.trim() : undefined,
    labels,
    series,
  };
}

function normalizeTableData(raw: unknown): SlideTablePayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Record<string, unknown>;
  const headers = Array.isArray(t.headers)
    ? t.headers.map((h) => String(h).trim()).filter(Boolean).slice(0, 6)
    : [];
  const rows = Array.isArray(t.rows)
    ? t.rows
        .filter((r) => Array.isArray(r))
        .map((r) => (r as unknown[]).map((cell) => String(cell ?? '').trim()))
        .filter((r) => r.some(Boolean))
        .slice(0, 8)
    : [];
  if (headers.length === 0 || rows.length === 0) return undefined;
  const normRows = rows.map((r) => {
    const copy = r.slice(0, headers.length);
    while (copy.length < headers.length) copy.push('');
    return copy;
  });
  return { headers, rows: normRows };
}

function normalizeSlidePayload(raw: unknown, idx: number): SlidePayload {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawLayout = String(s.layout ?? (idx === 0 ? 'hero' : 'bullets')) as SlideLayoutType;
  const layout: SlideLayoutType = VALID_LAYOUTS.has(rawLayout) ? rawLayout : idx === 0 ? 'hero' : 'bullets';

  const toStrings = (v: unknown, max = 6) =>
    Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, max) : [];

  const stats = Array.isArray(s.stats)
    ? s.stats
        .filter((x) => x && typeof x === 'object')
        .map((x) => {
          const obj = x as Record<string, unknown>;
          return { label: String(obj.label ?? '').trim(), value: String(obj.value ?? '').trim() };
        })
        .filter((x) => x.label && x.value)
        .slice(0, 4)
    : undefined;

  const steps = Array.isArray(s.steps)
    ? s.steps
        .filter((x) => x && typeof x === 'object')
        .map((x) => {
          const obj = x as Record<string, unknown>;
          return { title: String(obj.title ?? '').trim(), detail: String(obj.detail ?? '').trim() };
        })
        .filter((x) => x.title)
        .slice(0, 6)
    : undefined;

  return {
    id: typeof s.id === 'string' && s.id ? s.id : `s-${Date.now()}-${idx}`,
    title: String(s.title ?? `Slide ${idx + 1}`).trim(),
    subtitle: String(s.subtitle ?? '').trim(),
    layout,
    bullets: toStrings(s.bullets, 6),
    leftColumn: toStrings(s.leftColumn, 5).length ? toStrings(s.leftColumn, 5) : undefined,
    rightColumn: toStrings(s.rightColumn, 5).length ? toStrings(s.rightColumn, 5) : undefined,
    stats: stats && stats.length ? stats : undefined,
    steps: steps && steps.length ? steps : undefined,
    mermaidCode: cleanMermaidCode(s.mermaidCode),
    chartData: normalizeChartData(s.chartData),
    tableData: normalizeTableData(s.tableData),
    speakerNotes: String(s.speakerNotes ?? '').trim(),
  };
}
