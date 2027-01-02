import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const ALLOWED_SCRIPT_EXTS = new Set(['.py', '.ps1', '.bat', '.sh']);

/**
 * Args for a read-only `git status` in a folder Sakura does not control.
 * A malicious repository must not turn a status check into code execution:
 * repo config can point core.fsmonitor / hooks / pager / external diff /
 * credential helpers / ssh at arbitrary commands, so every such knob is
 * overridden on the command line (highest precedence) and system/global
 * config is disabled via the environment below. --no-optional-locks also
 * stops git refreshing (writing) the index.
 */
export function buildGitStatusArgs(): string[] {
  return [
    '--no-optional-locks',
    '-c', 'core.fsmonitor=false',
    '-c', 'core.untrackedCache=false',
    '-c', `core.hooksPath=${os.devNull}`,
    '-c', 'core.pager=cat',
    '-c', 'core.attributesFile=',
    '-c', 'core.excludesFile=',
    '-c', 'diff.external=',
    '-c', 'core.sshCommand=',
    '-c', 'credential.helper=',
    '-c', 'protocol.allow=never',
    'status', '--porcelain=v1', '--untracked-files=normal', '--ignore-submodules=all',
  ];
}

/**
 * Clean/smudge/process filter drivers and textconv/merge drivers are named
 * by the repo, so they cannot be neutralised with a fixed `-c` override,
 * and `include.path` could import such definitions from another file.
 * Refuse to run git at all when the repo config defines them (the standard
 * git-lfs driver commands are the one allowlisted exception).
 */
export function assertGitConfigSafe(folderPath: string): void {
  const dotGit = path.join(folderPath, '.git');
  let gitDir = dotGit;
  try {
    const st = fs.lstatSync(dotGit);
    if (st.isFile()) {
      const m = fs.readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+)$/m);
      if (!m) return;
      gitDir = path.resolve(folderPath, m[1].trim());
    } else if (!st.isDirectory()) {
      return;
    }
  } catch {
    return; // Not a repo (or unreadable): git itself will report that.
  }
  for (const name of ['config', 'config.worktree']) {
    const cfgPath = path.join(gitDir, name);
    if (!fs.existsSync(cfgPath)) continue;
    let section = '';
    for (const rawLine of fs.readFileSync(cfgPath, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      const sec = line.match(/^\[([a-zA-Z0-9.-]+)(?:\s+"([^"]*)")?\]/);
      if (sec) {
        section = sec[1].toLowerCase() + (sec[2] ? ` "${sec[2]}"` : '');
        if (section.startsWith('include')) {
          throw new Error('Blocked git status: repository config uses include/includeIf, which can import executable driver definitions.');
        }
        continue;
      }
      const kv = line.match(/^([a-zA-Z][a-zA-Z0-9-]*)\s*=\s*(.*)$/);
      if (!kv) continue;
      const key = kv[1].toLowerCase();
      const value = kv[2].trim();
      const isDriver =
        (section.startsWith('filter') && ['clean', 'smudge', 'process'].includes(key)) ||
        (section.startsWith('diff') && ['textconv', 'command'].includes(key)) ||
        (section.startsWith('merge') && key === 'driver');
      if (isDriver && !/^git-lfs (clean|smudge|filter-process)( -- %f)?$/.test(value)) {
        throw new Error(`Blocked git status: repository config defines an executable ${section} ${key} driver. Remove it or run git status manually in a terminal you trust.`);
      }
    }
  }
}

export async function runGitStatusSafe(folderPath: string): Promise<string> {
  const resolved = path.resolve(folderPath.trim());
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Folder does not exist: ${resolved}`);
  }
  assertGitConfigSafe(resolved);
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Inherited GIT_* vars could redirect git at a different repo/index.
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_EXTERNAL_DIFF', 'GIT_SSH_COMMAND', 'GIT_ASKPASS', 'SSH_ASKPASS']) {
    delete env[k];
  }
  env.GIT_CONFIG_NOSYSTEM = '1';
  env.GIT_CONFIG_SYSTEM = os.devNull;
  env.GIT_CONFIG_GLOBAL = os.devNull;
  env.GIT_TERMINAL_PROMPT = '0';
  env.GIT_PAGER = 'cat';
  const { stdout, stderr } = await execFileAsync('git', buildGitStatusArgs(), {
    cwd: resolved,
    timeout: 8000,
    windowsHide: true,
    env,
  });
  const out = `${stdout}${stderr ? `\n${stderr}` : ''}`.trim();
  return out || 'Clean working tree (no uncommitted changes).';
}

const CMD_METACHARS = /[&|<>^%"'\r\n\0]/;

/** cmd.exe re-parses its command line; refuse args it could reinterpret. */
export function assertSafeBatArgs(args: string[]): void {
  for (const arg of args) {
    if (CMD_METACHARS.test(arg)) {
      throw new Error('Blocked .bat argument containing shell metacharacters (& | < > ^ % " \' or newline).');
    }
  }
}

async function runWhitelistedScript(scriptPath: string, args: string[] = []): Promise<string> {
  const resolved = path.resolve(scriptPath.trim());
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`Script file not found: ${resolved}`);
  }
  const ext = path.extname(resolved).toLowerCase();
  if (!ALLOWED_SCRIPT_EXTS.has(ext)) {
    throw new Error(`Blocked extension "${ext}". Only ${Array.from(ALLOWED_SCRIPT_EXTS).join(', ')} scripts are allowed.`);
  }
  let bin: string;
  let cmdArgs: string[];
  if (ext === '.py') {
    bin = process.platform === 'win32' ? 'python' : 'python3';
    cmdArgs = [resolved, ...args];
  } else if (ext === '.ps1') {
    bin = 'powershell.exe';
    cmdArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolved, ...args];
  } else if (ext === '.bat') {
    assertSafeBatArgs([resolved, ...args]);
    bin = 'cmd.exe';
    cmdArgs = ['/c', resolved, ...args];
  } else {
    bin = 'bash';
    cmdArgs = [resolved, ...args];
  }
  const { stdout, stderr } = await execFileAsync(bin, cmdArgs, {
    cwd: path.dirname(resolved),
    timeout: 15000,
    windowsHide: true,
  });
  return `${stdout}${stderr ? `\n[stderr] ${stderr}` : ''}`.trim() || `Executed ${path.basename(resolved)} successfully.`;
}
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { z } from 'zod';
import { SakuraDB, ConversationRow, MessageRow, MemoryRow, AutomationRow, AutomationRunRow, ReminderRow, VaultTokenRow, SlideDeckRow } from './server_db';
import { CryptoVault, VaultKeyProtector } from './crypto_vault';
import { ServerMemoryEngine } from './server_memory';
import { GeminiProxy, ChatTurn, DEFAULT_PERSONA_PROMPT } from './gemini_proxy';
import { buildSystemInstruction, SAKURA_VISION_SELF_NOTE } from './self_knowledge';

export interface SakuraServerHandle {
  port: number;
  url: string;
  token: string;
  dataDir: string;
  vaultDir: string;
  close: () => Promise<void>;
  setGoUrl: (url: string | null) => void;
}

interface LogEntry {
  ts: number;
  level: 'info' | 'warn' | 'error';
  message: string;
}

function safeSlug(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9\s-_]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return cleaned || `note-${Date.now()}`;
}

export function isValidToken(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Canonicalise a path, resolving symlinks/junctions in every existing
 * component (including a dangling final symlink, whose target a later
 * write would otherwise create outside the vault). Non-existing tail
 * components are appended to the canonicalised ancestor.
 */
function canonicalizePath(p: string, depth = 0): string {
  if (depth > 40) throw new Error('Too many levels of symbolic links');
  const suffix: string[] = [];
  let cur = p;
  for (;;) {
    let st: fs.Stats;
    try {
      st = fs.lstatSync(cur);
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return path.join(cur, ...suffix);
      suffix.unshift(path.basename(cur));
      cur = parent;
      continue;
    }
    if (st.isSymbolicLink()) {
      const target = fs.readlinkSync(cur);
      return canonicalizePath(path.resolve(path.dirname(cur), target, ...suffix), depth + 1);
    }
    return path.join(fs.realpathSync(cur), ...suffix);
  }
}

export function resolveSafePath(rootDir: string, relativePath: string): string | null {
  if (typeof relativePath !== 'string' || relativePath.includes('\0')) return null;
  const normalized = relativePath.replace(/\\/g, '/');
  // Absolute paths (POSIX, UNC, or Windows drive) are never vault-relative.
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return null;
  const absRoot = path.resolve(rootDir);
  const full = path.resolve(absRoot, normalized);
  if (full !== absRoot && !full.startsWith(absRoot + path.sep)) {
    return null;
  }
  // Lexical containment is not enough: a symlink inside the vault must not
  // redirect reads/writes/deletes outside it. Compare canonical paths.
  try {
    const realRoot = canonicalizePath(absRoot);
    const realFull = canonicalizePath(full);
    if (realFull !== realRoot && !realFull.startsWith(realRoot + path.sep)) {
      return null;
    }
    return realFull;
  } catch {
    return null;
  }
}

/** Vault notes are Markdown files only — never arbitrary files in the folder. */
export function resolveSafeVaultNotePath(rootDir: string, relativePath: string): string | null {
  if (typeof relativePath !== 'string' || !/\.md$/i.test(relativePath.trim())) return null;
  return resolveSafePath(rootDir, relativePath.trim());
}

/**
 * Automations Gemini may ask for by name: exact ID or exact (case-insensitive)
 * name only. Substring matching let a vague/empty key silently pick the first
 * automation whose name contained it.
 */
export function findAutomationExact<T extends { id: string; name: string }>(
  rows: T[],
  nameOrId: string
): T | null {
  const key = String(nameOrId ?? '').trim().toLowerCase();
  if (!key) return null;
  return (
    rows.find((r) => r.id.toLowerCase() === key) ??
    rows.find((r) => r.name.trim().toLowerCase() === key) ??
    null
  );
}

/**
 * Saved-automation actions with effects beyond Sakura's own read-only state.
 * When Gemini (which reads untrusted memories/notes/screen text) requests
 * one, a human must confirm in the UI before it runs.
 */
export const CONFIRMATION_REQUIRED_ACTIONS: ReadonlySet<string> = new Set([
  'launch_command',
  'open_url',
  'open_folder',
  'create_note',
  'git_status',
  'shell_safe',
]);

export function automationRequiresConfirmation(actionType: string): boolean {
  return CONFIRMATION_REQUIRED_ACTIONS.has(actionType);
}

function getSystemSnapshot() {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const totalMemGB = Math.round((totalMem / 1024 ** 3) * 100) / 100;
  const usedMemGB = Math.round((usedMem / 1024 ** 3) * 100) / 100;
  const memPercent = Math.round((usedMem / totalMem) * 100);
  const uptimeHours = Math.round((os.uptime() / 3600) * 10) / 10;
  return {
    hostname: os.hostname(),
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
    cpuModel: cpus[0]?.model ?? 'Unknown CPU',
    cpuCores: cpus.length,
    totalMemGB,
    usedMemGB,
    memPercent,
    uptimeHours,
    nodeVersion: process.version,
    loadAvg: os.loadavg().map((n) => Math.round(n * 100) / 100),
    summary: `RAM Usage: ${memPercent}% (${usedMemGB} GB / ${totalMemGB} GB) · CPU: ${cpus.length} cores (${cpus[0]?.model ?? 'Unknown CPU'}) · Uptime: ${uptimeHours} hours`,
  };
}

function interpolateToolPlaceholders(
  text: string,
  tools: Array<{ name: string; result: Record<string, unknown> }>
): string {
  if (!tools.length || !text.includes('{')) return text;
  const values: Record<string, string> = {};
  for (const t of tools) {
    for (const [k, v] of Object.entries(t.result)) {
      if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
        values[k] = String(v);
      }
    }
  }
  return text.replace(/\{\{?([a-zA-Z0-9_]+)\}?\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key] : match
  );
}

function chooseAutoModel(prompt: string, primary: string, reasoning: string, lite: string, mode: string): { model: string; tier: string; reason: string } {
  if (mode === 'primary') return { model: primary, tier: 'balanced', reason: 'Manual balanced selection' };
  if (mode === 'reasoning') return { model: reasoning, tier: 'reasoning', reason: 'Manual deep reasoning selection' };
  if (mode === 'lite') return { model: lite, tier: 'lite', reason: 'Manual fast lite selection' };

  const p = prompt.toLowerCase();
  const words = prompt.trim().split(/\s+/).length;
  const heavySignals = [
    'architect', 'refactor', 'debug', 'algorithm', 'proof', 'analyze', 'compare',
    'design a', 'step by step', 'write code', 'typescript', 'rust', 'golang', 'sql',
    'plan', 'strategy', 'tradeoff', 'deep dive', 'optimize',
  ];
  const liteSignals = ['hi', 'hello', 'hey', 'thanks', 'thank you', 'remind me', 'status', 'ram', 'cpu', 'time', 'ping', 'ok'];

  if (words <= 8 && liteSignals.some((s) => p.includes(s))) {
    return { model: lite, tier: 'lite', reason: 'Short utility/greeting prompt routed to fast lite model' };
  }
  if (words > 55 || prompt.includes('```') || heavySignals.some((s) => p.includes(s))) {
    return { model: reasoning, tier: 'reasoning', reason: 'Complex technical/analytical prompt routed to reasoning model' };
  }
  return { model: primary, tier: 'balanced', reason: 'Standard request routed to primary balanced model' };
}

export async function startSakuraServer(opts?: {
  port?: number;
  dataDir?: string;
  token?: string;
  goUrl?: string | null;
  onNotify?: (title: string, body: string) => void;
  vaultKeyProtector?: VaultKeyProtector | null;
}): Promise<SakuraServerHandle> {
  const port = opts?.port ?? Number(process.env.SAKURA_PORT || 4177);
  const dataDir = opts?.dataDir ?? process.env.SAKURA_DATA_DIR ?? path.join(os.homedir(), '.sakura-os');
  const defaultVaultDir = path.join(dataDir, 'vault');
  const token = opts?.token ?? process.env.SAKURA_API_TOKEN ?? crypto.randomBytes(24).toString('hex');
  let goUrl: string | null = opts?.goUrl ?? process.env.SAKURA_GO_URL ?? null;

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(defaultVaultDir, { recursive: true });

  // Seed welcome vault note if empty
  const existingMd = fs.readdirSync(defaultVaultDir).filter((f) => f.endsWith('.md'));
  if (existingMd.length === 0) {
    fs.writeFileSync(
      path.join(defaultVaultDir, 'Welcome to Sakura Vault.md'),
      `# Welcome to Sakura Vault\n\nThis is your local **Markdown brain** — completely Obsidian-compatible and stored right on your computer.\n\n## How it works\n- Every note you write here is saved as a plain \`.md\` file inside your Sakura data folder.\n- Use \`[[Wiki Links]]\` to connect thoughts and ideas.\n- Use \`#tags\` like #sakura #ideas #workflow to organize notes.\n- Click **Sync to Brain** to index your notes into Sakura's hybrid memory engine so Gemini can recall them naturally in chat.\n\nSee also: [[Architecture Notes]]\n`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(defaultVaultDir, 'Architecture Notes.md'),
      `# Architecture Notes\n\nSakura runs as a local ambient desktop OS with four clean layers:\n\n1. **Desktop Shell (Electron + React)** — frameless glass UI, global hotkey, native tray & notifications.\n2. **Intelligence Layer** — auto-routing to Gemini models, hybrid vector search, voice sync, and tool calling.\n3. **Local Server (Express + SQLite)** — chat history, persistent brain, encrypted AES-256-GCM vault tokens, automations.\n4. **Optional Go Engine** — high-speed BM25/cosine re-ranker and concurrent vault indexer.\n\nBack to [[Welcome to Sakura Vault]]. #sakura #architecture\n`,
      'utf8'
    );
  }

  const logs: LogEntry[] = [];
  const pushLog = (level: LogEntry['level'], message: string) => {
    logs.push({ ts: Date.now(), level, message });
    if (logs.length > 200) logs.shift();
  };

  const db = new SakuraDB(dataDir);
  await db.init();
  const cryptoVault = new CryptoVault(dataDir, opts?.vaultKeyProtector ?? null);
  console.log(`[sakura] Vault key source: ${cryptoVault.keySource}`);
  const gemini = new GeminiProxy(db, cryptoVault);
  const memory = new ServerMemoryEngine(
    db,
    () => goUrl,
    () => token,
    (text) => gemini.embedText(text)
  );

  // Ensure initial vault notes are indexed once if no vault memories exist
  const vaultMemCount = db.get<{ c: number }>("SELECT COUNT(*) AS c FROM memories WHERE source LIKE 'vault:%'")?.c ?? 0;
  if (vaultMemCount === 0) {
    await memory.syncVaultToMemory(defaultVaultDir).catch(() => {});
  }

  const getActiveVaultDir = () => {
    const ext = db.getSetting<string>('externalVaultPath', '');
    if (ext && fs.existsSync(ext)) return ext;
    return defaultVaultDir;
  };

  const executeAutomation = async (auto: AutomationRow): Promise<{ status: 'ok' | 'error'; output: string; durationMs: number }> => {
    const start = Date.now();
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(auto.action_payload || '{}');
    } catch {
      payload = {};
    }
    try {
      let output = '';
      if (auto.action_type === 'system_snapshot') {
        const snap = getSystemSnapshot();
        output = `${snap.hostname} (${snap.platform}/${snap.arch}) · CPU: ${snap.cpuCores} cores · RAM: ${snap.usedMemGB}/${snap.totalMemGB} GB (${snap.memPercent}%) · Uptime: ${snap.uptimeHours}h`;
      } else if (auto.action_type === 'notify') {
        const title = String(payload.title ?? auto.name);
        const body = String(payload.body ?? 'Automation triggered.');
        opts?.onNotify?.(title, body);
        output = `Notification sent: "${title}" — ${body}`;
      } else if (auto.action_type === 'create_note') {
        const title = String(payload.title ?? auto.name);
        const content = String(payload.content ?? `# ${title}\n\nCreated by Sakura automation at ${new Date().toLocaleString()}.\n`);
        const fileName = `${safeSlug(title)}.md`;
        const full = resolveSafePath(getActiveVaultDir(), fileName);
        if (!full) throw new Error('Invalid note path');
        fs.writeFileSync(full, content, 'utf8');
        output = `Saved note "${fileName}" to local Vault.`;
      } else if (auto.action_type === 'search_memory') {
        const q = String(payload.query ?? '');
        const res = await memory.search(q, { limit: 5 });
        output = res.results.length
          ? res.results.map((r) => `• [${Math.round(r.score * 100)}%] ${r.content.slice(0, 100)}`).join('\n')
          : 'No matching memories found.';
      } else if (auto.action_type === 'open_url') {
        const target = String(payload.url ?? '');
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(target);
        } catch {
          throw new Error('Only http/https URLs are permitted.');
        }
        if (!/^https?:$/.test(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) {
          throw new Error('Only http/https URLs without embedded credentials are permitted.');
        }
        output = `OPEN_URL:${target}`;
      } else if (auto.action_type === 'open_folder') {
        const folder = path.resolve(String(payload.path ?? payload.folder ?? '').trim());
        if (!folder || !fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) {
          throw new Error(`Folder does not exist: ${folder}`);
        }
        output = `OPEN_FOLDER:${folder}`;
      } else if (auto.action_type === 'git_status') {
        const folder = String(payload.path ?? payload.folder ?? '').trim();
        output = await runGitStatusSafe(folder);
      } else if (auto.action_type === 'launch_command') {
        const scriptPath = String(payload.scriptPath ?? payload.command ?? '').trim();
        const extraArgs = Array.isArray(payload.args) ? payload.args.map(String) : [];
        output = await runWhitelistedScript(scriptPath, extraArgs);
      } else {
        output = `Completed safe action "${auto.action_type}".`;
      }
      const durationMs = Date.now() - start;
      db.run(
        'UPDATE automations SET last_run_at = ?, run_count = run_count + 1 WHERE id = ?',
        [Date.now(), auto.id]
      );
      db.run(
        'INSERT INTO automation_runs (id, automation_id, status, output, duration_ms, ran_at) VALUES (?, ?, ?, ?, ?, ?)',
        [crypto.randomUUID(), auto.id, 'ok', output, durationMs, Date.now()]
      );
      pushLog('info', `Automation "${auto.name}" completed in ${durationMs}ms`);
      return { status: 'ok', output, durationMs };
    } catch (err) {
      const durationMs = Date.now() - start;
      const msg = err instanceof Error ? err.message : String(err);
      db.run(
        'INSERT INTO automation_runs (id, automation_id, status, output, duration_ms, ran_at) VALUES (?, ?, ?, ?, ?, ?)',
        [crypto.randomUUID(), auto.id, 'error', msg, durationMs, Date.now()]
      );
      pushLog('error', `Automation "${auto.name}" failed: ${msg}`);
      return { status: 'error', output: msg, durationMs };
    }
  };

  // Tool dispatcher for Gemini function calling
  const runAssistantTool = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    switch (name) {
      case 'get_system_status':
        return getSystemSnapshot();
      case 'remember_fact': {
        const content = String(args.content ?? '').trim();
        if (!content) return { error: 'content required' };
        const created = await memory.addMemory({
          content,
          category: (['fact', 'preference', 'task', 'note'].includes(String(args.category)) ? String(args.category) : 'fact') as MemoryRow['category'],
          tags: Array.isArray(args.tags) ? args.tags.map(String) : ['assistant'],
          source: 'assistant-tool',
          importance: typeof args.importance === 'number' ? args.importance : 0.78,
        });
        return { saved: true, id: created.id, content: created.content };
      }
      case 'search_memories': {
        const query = String(args.query ?? '');
        const res = await memory.search(query, { limit: 6, recordAccess: true });
        return {
          engine: res.engine,
          matches: res.results.map((r) => ({ id: r.id, score: r.score, category: r.category, content: r.content, source: r.source })),
        };
      }
      case 'create_reminder': {
        const title = String(args.title ?? 'Reminder').trim();
        const mins = Math.max(0.1, Number(args.minutesFromNow ?? 5));
        const dueAt = Date.now() + Math.round(mins * 60_000);
        const id = crypto.randomUUID();
        db.run('INSERT INTO reminders (id, title, due_at, done, notified, created_at) VALUES (?, ?, ?, 0, 0, ?)', [id, title, dueAt, Date.now()]);
        return { scheduled: true, id, title, dueAt: new Date(dueAt).toISOString() };
      }
      case 'save_vault_note': {
        const title = String(args.title ?? 'Untitled Note').trim();
        const content = String(args.content ?? '');
        const fileName = `${safeSlug(title)}.md`;
        const full = resolveSafePath(getActiveVaultDir(), fileName);
        if (!full) return { error: 'Invalid path' };
        fs.writeFileSync(full, content.startsWith('#') ? content : `# ${title}\n\n${content}`, 'utf8');
        await memory.syncVaultToMemory(getActiveVaultDir()).catch(() => {});
        return { saved: true, fileName, title };
      }
      case 'list_automations': {
        const rows = db.all<AutomationRow>('SELECT id, name, trigger_type, action_type, enabled, run_count FROM automations');
        return { automations: rows };
      }
      case 'get_git_status': {
        const folder = String(args.folderPath ?? '').trim();
        if (!folder) return { error: 'folderPath required' };
        try {
          const status = await runGitStatusSafe(folder);
          return { folder, status };
        } catch (err) {
          return { error: err instanceof Error ? err.message : String(err) };
        }
      }
      case 'run_saved_automation': {
        const rows = db.all<AutomationRow>('SELECT * FROM automations');
        const match = findAutomationExact(rows, String(args.nameOrId ?? ''));
        if (!match) {
          return {
            error: `No saved automation with the exact name or ID "${args.nameOrId}". Ask the user which one they mean; do not guess.`,
            available: rows.map((r) => r.name),
          };
        }
        // SAFETY GATE: consequential actions (scripts, opening URLs/folders,
        // writing notes, running git in a folder) never run straight from
        // Gemini — the user confirms the exact target in the UI first.
        if (automationRequiresConfirmation(match.action_type)) {
          let payload: Record<string, unknown> = {};
          try {
            payload = JSON.parse(match.action_payload || '{}');
          } catch {
            payload = {};
          }
          const detail =
            match.action_type === 'launch_command'
              ? String(payload.scriptPath ?? payload.command ?? '')
              : match.action_type === 'open_url'
                ? String(payload.url ?? '')
                : match.action_type === 'create_note'
                  ? `Create vault note "${String(payload.title ?? match.name)}"`
                  : String(payload.path ?? payload.folder ?? '');
          return {
            confirmationRequired: true,
            automationId: match.id,
            name: match.name,
            actionType: match.action_type,
            detail,
            ...(match.action_type === 'launch_command' ? { scriptPath: detail } : {}),
            message: `Waiting for your confirmation to run "${match.name}" (${match.action_type}).`,
          };
        }
        const result = await executeAutomation(match);
        return { ran: match.name, actionType: match.action_type, ...result };
      }
      default:
        return { error: `Unknown tool: ${name}` };
    }
  };

  // Interval automation ticker & reminder check every 30s
  const ticker = setInterval(() => {
    const now = Date.now();
    // Due reminders
    const dueReminders = db.all<ReminderRow>('SELECT * FROM reminders WHERE done = 0 AND notified = 0 AND due_at <= ?', [now]);
    for (const rem of dueReminders) {
      db.run('UPDATE reminders SET notified = 1 WHERE id = ?', [rem.id]);
      opts?.onNotify?.('Sakura Reminder', rem.title);
      pushLog('info', `Reminder fired: ${rem.title}`);
    }
    // Interval automations
    const autos = db.all<AutomationRow>("SELECT * FROM automations WHERE enabled = 1 AND trigger_type = 'interval'");
    for (const a of autos) {
      const mins = Math.max(1, Number(a.trigger_value) || 60);
      const last = a.last_run_at ?? a.created_at;
      if (now - last >= mins * 60_000) {
        void executeAutomation(a);
      }
    }
  }, 15_000);

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || origin === 'null' || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) {
          cb(null, true);
        } else {
          cb(null, false);
        }
      },
      allowedHeaders: ['Content-Type', 'X-Sakura-Token'],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    })
  );

  // Health endpoint: minimal readiness probe unauthenticated; detailed
  // status (paths, stats, key presence) only with the session token.
  app.get('/health', async (req, res) => {
    if (!isValidToken(String(req.headers['x-sakura-token'] ?? ''), token)) {
      res.json({ status: 'ok', ok: true });
      return;
    }
    let goStatus: Record<string, unknown> | null = null;
    if (goUrl) {
      try {
        const r = await fetch(`${goUrl}/health`, { headers: { 'X-Sakura-Token': token }, signal: AbortSignal.timeout(800) });
        if (r.ok) goStatus = (await r.json()) as Record<string, unknown>;
      } catch {
        goStatus = null;
      }
    }
    res.json({
      status: 'ok',
      service: 'sakura-express-server',
      version: '1.0.0',
      uptimeSec: Math.round(process.uptime() * 100) / 100,
      hasGeminiKey: gemini.hasApiKey(),
      dataDir,
      vaultDir: getActiveVaultDir(),
      dbPath: db.dbPath,
      goEngine: goStatus ? { online: true, url: goUrl, ...goStatus } : { online: false, url: goUrl },
      stats: db.getStats(),
    });
  });

  // Auth guard for all /api/* routes
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const provided = String(req.headers['x-sakura-token'] ?? '');
    if (!isValidToken(provided, token)) {
      res.status(401).json({ error: 'Unauthorized local session token' });
      return;
    }
    next();
  });

  app.get('/api/logs', (_req, res) => {
    res.json({ logs: logs.slice(-100).reverse() });
  });

  app.get('/api/system/snapshot', (_req, res) => {
    res.json(getSystemSnapshot());
  });

  // ---------- Settings & Models ----------
  app.get('/api/settings', (_req, res) => {
    res.json({
      settings: db.getAllSettings(),
      hasGeminiKey: gemini.hasApiKey(),
      dataDir,
      vaultDir: getActiveVaultDir(),
      dbPath: db.dbPath,
      stats: db.getStats(),
    });
  });

  app.patch('/api/settings', (req, res) => {
    const body = req.body as Record<string, unknown>;
    const allowed = new Set([
      'routingMode', 'primaryModel', 'reasoningModel', 'liteModel', 'embeddingModel',
      'temperature', 'autoExtractMemories', 'useGoEngine', 'voiceEnabled', 'voiceName',
      'voiceRate', 'accentTheme', 'reducedMotion', 'minimizeToTray', 'clipboardWatcherEnabled', 'systemPrompt',
      'externalVaultPath',
    ]);
    for (const [k, v] of Object.entries(body)) {
      if (allowed.has(k)) db.setSetting(k, v);
    }
    pushLog('info', 'Settings updated');
    res.json({ settings: db.getAllSettings() });
  });

  app.get('/api/gemini/models', async (_req, res) => {
    try {
      const models = await gemini.listModels();
      res.json({ models });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to list models', models: [] });
    }
  });

  app.post('/api/gemini/test', async (_req, res) => {
    const result = await gemini.testConnection();
    res.json(result);
  });

  app.post('/api/audio/transcribe', async (req, res) => {
    const schema = z.object({
      audioBase64: z.string().min(10).max(12_000_000),
      mimeType: z.string().max(64).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid audio payload' });
      return;
    }
    if (!gemini.hasApiKey()) {
      res.status(400).json({ error: 'Add a Gemini API key in Settings to enable voice transcription.' });
      return;
    }
    try {
      const result = await gemini.transcribeAudio(parsed.data.audioBase64, parsed.data.mimeType || 'audio/webm');
      res.json(result);
    } catch (err) {
      pushLog('error', `Audio transcription failed: ${err instanceof Error ? err.message : String(err)}`);
      res.status(502).json({ error: err instanceof Error ? err.message : 'Transcription failed' });
    }
  });

  // ---------- Conversations & Chat ----------
  app.get('/api/conversations', (_req, res) => {
    const rows = db.all<ConversationRow & { message_count: number }>(
      `SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
       FROM conversations c ORDER BY c.pinned DESC, c.updated_at DESC`
    );
    res.json({ conversations: rows });
  });

  app.post('/api/conversations', (req, res) => {
    const id = crypto.randomUUID();
    const now = Date.now();
    const title = String(req.body?.title ?? 'New Conversation').slice(0, 120);
    const model = String(req.body?.model ?? 'auto');
    db.run(
      'INSERT INTO conversations (id, title, pinned, model, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)',
      [id, title, model, now, now]
    );
    const conv = db.get<ConversationRow>('SELECT * FROM conversations WHERE id = ?', [id]);
    res.status(201).json({ conversation: conv });
  });

  app.patch('/api/conversations/:id', (req, res) => {
    const { id } = req.params;
    const existing = db.get<ConversationRow>('SELECT * FROM conversations WHERE id = ?', [id]);
    if (!existing) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }
    if (typeof req.body?.title === 'string') {
      db.run('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?', [req.body.title.trim().slice(0, 120), Date.now(), id]);
    }
    if (typeof req.body?.pinned === 'boolean') {
      db.run('UPDATE conversations SET pinned = ? WHERE id = ?', [req.body.pinned ? 1 : 0, id]);
    }
    res.json({ conversation: db.get<ConversationRow>('SELECT * FROM conversations WHERE id = ?', [id]) });
  });

  app.delete('/api/conversations/:id', (req, res) => {
    db.run('DELETE FROM messages WHERE conversation_id = ?', [req.params.id]);
    db.run('DELETE FROM conversations WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  });

  app.get('/api/conversations/:id/messages', (req, res) => {
    const rows = db.all<MessageRow>('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC', [req.params.id]);
    const messages = rows.map((r) => ({
      ...r,
      memoryIds: r.memory_ids ? JSON.parse(r.memory_ids) : [],
      toolCalls: r.tool_calls ? JSON.parse(r.tool_calls) : [],
    }));
    res.json({ messages });
  });

  app.post('/api/chat', async (req, res) => {
    const schema = z.object({
      conversationId: z.string().optional(),
      message: z.string().max(20000).default(''),
      routingMode: z.enum(['auto', 'primary', 'reasoning', 'lite']).optional(),
      imageBase64: z.string().max(8_000_000).optional(),
      mimeType: z.string().max(64).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid message payload' });
      return;
    }

    const imageBase64 = parsed.data.imageBase64?.replace(/^data:[^;]+;base64,/, '').trim() || undefined;
    const mimeType = parsed.data.mimeType?.trim() || 'image/jpeg';
    const message = parsed.data.message.trim() || (imageBase64 ? "What's on my screen? Help me with anything relevant here." : '');
    if (!message) {
      res.status(400).json({ error: 'Message or screenshot required' });
      return;
    }
    const storedUserText = imageBase64 ? `[Screenshot attached]\n${message}` : message;
    const now = Date.now();
    let conversationId = parsed.data.conversationId;
    if (!conversationId || !db.get('SELECT id FROM conversations WHERE id = ?', [conversationId])) {
      conversationId = crypto.randomUUID();
      const autoTitle = message.trim().replace(/\s+/g, ' ').slice(0, 48) + (message.length > 48 ? '…' : '');
      db.run(
        'INSERT INTO conversations (id, title, pinned, model, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)',
        [conversationId, autoTitle, parsed.data.routingMode ?? 'auto', now, now]
      );
    } else {
      const conv = db.get<ConversationRow>('SELECT * FROM conversations WHERE id = ?', [conversationId]);
      if (conv && conv.title === 'New Conversation') {
        const autoTitle = message.trim().replace(/\s+/g, ' ').slice(0, 48) + (message.length > 48 ? '…' : '');
        db.run('UPDATE conversations SET title = ? WHERE id = ?', [autoTitle, conversationId]);
      }
    }

    // Save user message
    const userMsgId = crypto.randomUUID();
    db.run(
      'INSERT INTO messages (id, conversation_id, role, content, model, memory_ids, tool_calls, tokens_in, tokens_out, created_at) VALUES (?, ?, ?, ?, NULL, NULL, NULL, 0, 0, ?)',
      [userMsgId, conversationId, 'user', storedUserText, now]
    );
    db.run('UPDATE conversations SET updated_at = ? WHERE id = ?', [now, conversationId]);

    // 1. Retrieve relevant memories from local brain
    const recall = await memory.search(message, { limit: 6, recordAccess: true });
    const memoryContext = recall.results.length
      ? recall.results.map((m, i) => `[M${i + 1} | ${m.category} | score=${m.score.toFixed(2)}] ${m.content}`).join('\n')
      : 'No relevant local memories matched this query.';

    // 2. Always run deterministic explicit memory extraction ("remember that...", "my name is...")
    const heuristicFacts = memory.extractHeuristicFacts(message);
    const savedMemoryFacts: string[] = [];
    for (const f of heuristicFacts) {
      const saved = await memory.addMemory({ ...f, source: `conv:${conversationId}`, useGeminiEmbedding: false });
      savedMemoryFacts.push(saved.content);
    }

    // 3. Determine optimal model via Auto Model Router
    const mode = parsed.data.routingMode ?? db.getSetting<string>('routingMode', 'auto');
    const primaryModel = db.getSetting<string>('primaryModel', 'gemini-3.5-flash-lite');
    const reasoningModel = db.getSetting<string>('reasoningModel', 'gemini-3.1-pro-preview');
    const liteModel = db.getSetting<string>('liteModel', 'gemini-3.5-flash-lite');
    const route = chooseAutoModel(message, primaryModel, reasoningModel, liteModel, mode);

    const baseSystem = db.getSetting<string>('systemPrompt', DEFAULT_PERSONA_PROMPT);
    const visionFocusNote = imageBase64
      ? `\n\nIMPORTANT: The user has attached a live screenshot of their screen. Focus your answer directly on what is visible in the screenshot right now. Only mention recalled local memories if they directly relate to what is on screen. ${SAKURA_VISION_SELF_NOTE}`
      : '';
    // Self-knowledge always applies, even over a customised persona.
    // Changelog block goes LAST (recency): retrieved memories previously sat
    // at the end and outranked it, so Sakura claimed a voice memory as a
    // recent change. Memories are labelled not-changelog, lower priority.
    const systemInstruction = buildSystemInstruction({
      baseSystem,
      visionFocusNote,
      now: new Date().toString(),
      platform: `${os.platform()} (${os.arch()})`,
      memoryContext,
    });

    // Build recent turn history (exclude current user msg which we append explicitly)
    const histRows = db.all<MessageRow>(
      'SELECT role, content FROM messages WHERE conversation_id = ? AND id != ? ORDER BY created_at DESC LIMIT 16',
      [conversationId, userMsgId]
    ).reverse();

    const contents: ChatTurn[] = histRows
      .filter((r) => r.role === 'user' || r.role === 'assistant')
      .map((r) => ({
        role: r.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: r.content }],
      }));
    const userParts: Array<Record<string, unknown>> = [{ text: message }];
    if (imageBase64) {
      userParts.push({
        inline_data: {
          mime_type: mimeType,
          data: imageBase64,
        },
      });
    }
    contents.push({ role: 'user', parts: userParts });

    let replyText = '';
    let tokensIn = 0;
    let tokensOut = 0;
    let modelUsed = route.model;
    const executedTools: Array<{ name: string; args: Record<string, unknown>; result: Record<string, unknown> }> = [];

    if (!gemini.hasApiKey()) {
      // Helpful local-first response when Gemini isn't configured yet
      const p = message.toLowerCase();
      if (imageBase64) {
        replyText = `I captured your screenshot cleanly, though **Vision analysis** needs a **Gemini API key** in **System → Gemini Intelligence & API Key** to inspect images.`;
      } else if (p.includes('ram') || p.includes('memory usage') || p.includes('cpu') || p.includes('system status')) {
        const snap = getSystemSnapshot();
        executedTools.push({ name: 'get_system_status', args: {}, result: snap });
        replyText = `Here is your live local system snapshot (running directly offline):\n\n- **Host:** \`${snap.hostname}\` (${snap.platform}/${snap.arch})\n- **CPU:** ${snap.cpuCores} cores — ${snap.cpuModel}\n- **RAM:** **${snap.usedMemGB} GB / ${snap.totalMemGB} GB** (${snap.memPercent}%)\n- **Uptime:** ${snap.uptimeHours} hours\n\n> Add your **Gemini API key** in **Settings → Intelligence & API** to unlock full AI conversations, function calling, and smart memory extraction.`;
      } else if (savedMemoryFacts.length > 0) {
        replyText = `Got it — I stored that directly in my **local SQLite brain**:\n\n${savedMemoryFacts.map((f) => `- ${f}`).join('\n')}\n\nYou can inspect or search it anytime in the **Brain** tab. Add your Gemini API key in **Settings** whenever you want full AI chat unlocked!`;
      } else if (recall.results.length > 0 && (p.includes('recall') || p.includes('what do you remember') || p.includes('search') || p.includes('find'))) {
        replyText = `Here’s what I found in your **local brain** (via ${recall.engine.toUpperCase()} hybrid engine in ${recall.elapsedMs}ms):\n\n${recall.results.slice(0, 4).map((r) => `- **[${r.category} · ${Math.round(r.score * 100)}%]** ${r.content.slice(0, 220)}`).join('\n')}\n\n> Add your **Gemini API key** in **Settings** for full conversational reasoning over these memories.`;
      } else {
        replyText = `Sakura’s local OS services are live (**SQLite Brain**, **Vault**, **Automations**${goUrl ? ', and **Go Engine**' : ''}), and I’ve retrieved **${recall.results.length}** relevant memory item(s) locally.\n\nTo activate full Gemini intelligence, open **Settings → AI & Model Routing** and save your **Gemini API key** into Sakura’s AES-256-GCM encrypted vault.\n\nIn the meantime, you can already try:\n- *"What's my system status?"* (live CPU/RAM tool)\n- *"Remember that I prefer dark glass UI"* (saves to local brain)\n- Writing notes in **Vault** or creating rules in **Automations**.`;
      }
      modelUsed = 'sakura-local-fallback';
    } else {
      try {
        const temp = db.getSetting<number>('temperature', 0.7);
        let activeModel = route.model;
        let turn = await gemini.generateWithTools({
          model: activeModel,
          systemInstruction,
          contents,
          temperature: temp,
          enableTools: true,
        });
        activeModel = turn.modelUsed;
        modelUsed = turn.modelUsed;
        if (turn.fellBackFrom) {
          pushLog('warn', `Model fallback: ${turn.fellBackFrom} → ${turn.modelUsed}`);
          route.model = turn.modelUsed;
          route.reason = `${route.reason} (fallback from ${turn.fellBackFrom})`;
        }
        tokensIn += turn.tokensIn;
        tokensOut += turn.tokensOut;

        // Tool calling loop (max 3 rounds for safety)
        let rounds = 0;
        const loopContents = [...contents];
        while (turn.functionCalls.length > 0 && rounds < 3) {
          rounds++;
          if (turn.rawContent) loopContents.push(turn.rawContent);
          const responseParts: Array<Record<string, unknown>> = [];
          for (const fc of turn.functionCalls) {
            const toolResult = await runAssistantTool(fc.name, fc.args);
            executedTools.push({ name: fc.name, args: fc.args, result: toolResult });
            responseParts.push({
              functionResponse: {
                name: fc.name,
                response: { result: toolResult },
              },
            });
          }
          loopContents.push({ role: 'user', parts: responseParts });
          turn = await gemini.generateWithTools({
            model: activeModel,
            systemInstruction,
            contents: loopContents,
            temperature: temp,
            enableTools: true,
          });
          activeModel = turn.modelUsed;
          modelUsed = turn.modelUsed;
          if (turn.fellBackFrom) {
            pushLog('warn', `Model fallback during tool round: ${turn.fellBackFrom} → ${turn.modelUsed}`);
            route.model = turn.modelUsed;
            route.reason = `${route.reason} (fallback from ${turn.fellBackFrom})`;
          }
          tokensIn += turn.tokensIn;
          tokensOut += turn.tokensOut;
        }
        const rawReply = turn.text || (executedTools.length > 0 ? 'Done — I executed the requested local actions.' : 'No response generated.');
        replyText = interpolateToolPlaceholders(rawReply, executedTools);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        pushLog('error', `Gemini call failed (${route.model}): ${errMsg}`);
        replyText = `I couldn’t reach Gemini with model \`${route.model}\`: **${errMsg}**\n\nTip: Open **Settings → AI & Model Routing** and click **Test Connection** or **Fetch Models** to pick a model enabled for your API key.`;
        modelUsed = 'error';
      }
    }

    const assistantMsgId = crypto.randomUUID();
    const replyTime = Date.now();
    const memoryIds = recall.results.map((r) => r.id);
    db.run(
      'INSERT INTO messages (id, conversation_id, role, content, model, memory_ids, tool_calls, tokens_in, tokens_out, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        assistantMsgId,
        conversationId,
        'assistant',
        replyText,
        modelUsed,
        JSON.stringify(memoryIds),
        JSON.stringify(executedTools),
        tokensIn,
        tokensOut,
        replyTime,
      ]
    );
    db.run('UPDATE conversations SET updated_at = ? WHERE id = ?', [replyTime, conversationId]);

    // Background async memory extraction via Gemini (non-blocking)
    if (gemini.hasApiKey() && db.getSetting<boolean>('autoExtractMemories', true) && modelUsed !== 'error') {
      void gemini.extractMemoriesWithGemini(message, replyText).then(async (facts) => {
        for (const f of facts) {
          await memory.addMemory({ ...f, source: `conv:${conversationId}` }).catch(() => {});
        }
        if (facts.length > 0) pushLog('info', `Extracted ${facts.length} new memory fact(s) from chat`);
      });
    }

    res.json({
      conversationId,
      route,
      userMessageId: userMsgId,
      message: {
        id: assistantMsgId,
        conversation_id: conversationId,
        role: 'assistant',
        content: replyText,
        model: modelUsed,
        memoryIds,
        toolCalls: executedTools,
        tokens_in: tokensIn,
        tokens_out: tokensOut,
        created_at: replyTime,
      },
      memoriesRetrieved: recall.results,
      retrievalEngine: recall.engine,
      retrievalMs: recall.elapsedMs,
      savedMemoryFacts,
    });
  });

  // ---------- Memory / Local Brain ----------
  app.get('/api/memories', (req, res) => {
    const category = String(req.query.category ?? 'all');
    const rows = category !== 'all'
      ? db.all<MemoryRow>('SELECT * FROM memories WHERE category = ? ORDER BY pinned DESC, updated_at DESC', [category])
      : db.all<MemoryRow>('SELECT * FROM memories ORDER BY pinned DESC, updated_at DESC');
    res.json({ memories: rows.map((r) => memory.rowToClient(r)) });
  });

  app.post('/api/memories/search', async (req, res) => {
    const q = String(req.body?.query ?? '');
    const category = String(req.body?.category ?? 'all');
    const limit = Number(req.body?.limit ?? 15);
    const result = await memory.search(q, { category, limit });
    res.json(result);
  });

  app.post('/api/memories', async (req, res) => {
    const schema = z.object({
      content: z.string().min(2).max(4000),
      category: z.enum(['fact', 'preference', 'conversation', 'note', 'task', 'system']).optional(),
      tags: z.array(z.string()).optional(),
      importance: z.number().min(0.1).max(1).optional(),
      pinned: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid memory payload' });
      return;
    }
    const created = await memory.addMemory({ ...parsed.data, source: 'manual' });
    pushLog('info', `Memory saved (${created.category})`);
    res.status(201).json({ memory: created });
  });

  app.patch('/api/memories/:id', (req, res) => {
    const existing = db.get<MemoryRow>('SELECT * FROM memories WHERE id = ?', [req.params.id]);
    if (!existing) {
      res.status(404).json({ error: 'Memory not found' });
      return;
    }
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : existing.content;
    const category = typeof req.body?.category === 'string' ? req.body.category : existing.category;
    const importance = typeof req.body?.importance === 'number' ? Math.max(0.1, Math.min(1, req.body.importance)) : existing.importance;
    const pinned = typeof req.body?.pinned === 'boolean' ? (req.body.pinned ? 1 : 0) : existing.pinned;
    const tags = Array.isArray(req.body?.tags) ? JSON.stringify(req.body.tags.map((t: unknown) => String(t).toLowerCase())) : existing.tags;
    db.run(
      'UPDATE memories SET content = ?, category = ?, importance = ?, pinned = ?, tags = ?, updated_at = ? WHERE id = ?',
      [content, category, importance, pinned, tags, Date.now(), req.params.id]
    );
    const updated = db.get<MemoryRow>('SELECT * FROM memories WHERE id = ?', [req.params.id])!;
    res.json({ memory: memory.rowToClient(updated) });
  });

  app.delete('/api/memories/:id', (req, res) => {
    db.run('DELETE FROM memories WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  });

  app.get('/api/memories/graph', (_req, res) => {
    const rows = db.all<MemoryRow>('SELECT id, content, summary, category, tags, importance, pinned, source FROM memories LIMIT 80');
    const nodes = rows.map((r) => ({
      id: r.id,
      label: (r.summary || r.content).slice(0, 34),
      category: r.category,
      importance: r.importance,
      tags: JSON.parse(r.tags || '[]') as string[],
      pinned: r.pinned === 1,
    }));
    const edges: Array<{ source: string; target: string; label: string }> = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const shared = nodes[i].tags.filter((t) => nodes[j].tags.includes(t));
        if (shared.length > 0) {
          edges.push({ source: nodes[i].id, target: nodes[j].id, label: shared[0] });
        }
      }
    }
    res.json({ nodes, edges: edges.slice(0, 140) });
  });

  // ---------- Obsidian-compatible Local Markdown Vault ----------
  app.get('/api/vault/notes', async (_req, res) => {
    const vaultDir = getActiveVaultDir();
    // Try Go engine fast concurrent indexer first if online
    if (goUrl && db.getSetting<boolean>('useGoEngine', true)) {
      try {
        const r = await fetch(`${goUrl}/api/vault/index?dir=${encodeURIComponent(vaultDir)}`, {
          headers: { 'X-Sakura-Token': token },
          signal: AbortSignal.timeout(1500),
        });
        if (r.ok) {
          const data = (await r.json()) as { files: unknown[]; count: number; elapsedMs: number; root: string };
          res.json({ notes: data.files, vaultDir: data.root, indexer: 'go', elapsedMs: data.elapsedMs });
          return;
        }
      } catch {
        // fallback below
      }
    }
    const start = Date.now();
    const notes: Array<{ path: string; name: string; title: string; size: number; modified: number; wikiLinks: string[]; tags: string[] }> = [];
    const walk = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const full = path.join(dir, entry.name);
        if (entry.isSymbolicLink()) continue; // never follow links out of the vault
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
          const stat = fs.statSync(full);
          const content = fs.readFileSync(full, 'utf8');
          const rel = path.relative(vaultDir, full).replace(/\\/g, '/');
          const base = path.basename(full, '.md');
          const title = content.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? base;
          const wikiLinks = Array.from(new Set(Array.from(content.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g), (m) => m[1].trim())));
          const tags = Array.from(new Set(Array.from(content.matchAll(/(?:^|\s)#([a-zA-Z][a-zA-Z0-9_-]{1,30})/g), (m) => m[1].toLowerCase())));
          notes.push({ path: rel, name: base, title, size: stat.size, modified: stat.mtimeMs, wikiLinks, tags });
        }
      }
    };
    walk(vaultDir);
    notes.sort((a, b) => b.modified - a.modified);
    res.json({ notes, vaultDir, indexer: 'node', elapsedMs: Date.now() - start });
  });

  app.get('/api/vault/note', (req, res) => {
    const rel = String(req.query.path ?? '');
    const full = resolveSafeVaultNotePath(getActiveVaultDir(), rel);
    if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.status(404).json({ error: 'Note not found' });
      return;
    }
    res.json({ path: rel, content: fs.readFileSync(full, 'utf8'), modified: fs.statSync(full).mtimeMs });
  });

  app.put('/api/vault/note', (req, res) => {
    const rel = String(req.body?.path ?? '').trim();
    const content = String(req.body?.content ?? '');
    if (!rel) {
      res.status(400).json({ error: 'path required' });
      return;
    }
    const finalRel = rel.toLowerCase().endsWith('.md') ? rel : `${rel}.md`;
    const full = resolveSafeVaultNotePath(getActiveVaultDir(), finalRel);
    if (!full || (fs.existsSync(full) && !fs.statSync(full).isFile())) {
      res.status(400).json({ error: 'Invalid note path' });
      return;
    }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    res.json({ ok: true, path: finalRel, modified: fs.statSync(full).mtimeMs });
  });

  app.delete('/api/vault/note', (req, res) => {
    const rel = String(req.query.path ?? '');
    const full = resolveSafeVaultNotePath(getActiveVaultDir(), rel);
    if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.status(404).json({ error: 'Note not found' });
      return;
    }
    fs.unlinkSync(full);
    db.run('DELETE FROM memories WHERE source = ?', [`vault:${rel.replace(/\\/g, '/')}`]);
    res.json({ ok: true });
  });

  app.post('/api/vault/sync', async (_req, res) => {
    const result = await memory.syncVaultToMemory(getActiveVaultDir());
    pushLog('info', `Vault synced to local brain: ${result.indexed} indexed`);
    res.json(result);
  });

  // ---------- Automations & Reminders ----------
  app.get('/api/automations', (_req, res) => {
    const automations = db.all<AutomationRow>('SELECT * FROM automations ORDER BY created_at DESC');
    const runs = db.all<AutomationRunRow>('SELECT * FROM automation_runs ORDER BY ran_at DESC LIMIT 40');
    res.json({ automations, runs });
  });

  app.post('/api/automations', (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(100),
      description: z.string().max(400).optional(),
      trigger_type: z.enum(['manual', 'interval', 'keyword']),
      trigger_value: z.string().max(120).optional(),
      action_type: z.enum([
        'notify',
        'system_snapshot',
        'create_note',
        'open_url',
        'open_folder',
        'launch_command',
        'git_status',
        'search_memory',
        'shell_safe',
      ]),
      action_payload: z.record(z.unknown()).optional(),
      enabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid automation payload' });
      return;
    }
    const id = crypto.randomUUID();
    db.run(
      `INSERT INTO automations (id, name, description, trigger_type, trigger_value, action_type, action_payload, enabled, last_run_at, run_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)`,
      [
        id,
        parsed.data.name,
        parsed.data.description ?? '',
        parsed.data.trigger_type,
        parsed.data.trigger_value ?? '',
        parsed.data.action_type,
        JSON.stringify(parsed.data.action_payload ?? {}),
        parsed.data.enabled === false ? 0 : 1,
        Date.now(),
      ]
    );
    res.status(201).json({ automation: db.get<AutomationRow>('SELECT * FROM automations WHERE id = ?', [id]) });
  });

  app.patch('/api/automations/:id', (req, res) => {
    const existing = db.get<AutomationRow>('SELECT * FROM automations WHERE id = ?', [req.params.id]);
    if (!existing) {
      res.status(404).json({ error: 'Automation not found' });
      return;
    }
    const enabled = typeof req.body?.enabled === 'boolean' ? (req.body.enabled ? 1 : 0) : existing.enabled;
    db.run('UPDATE automations SET enabled = ? WHERE id = ?', [enabled, req.params.id]);
    res.json({ automation: db.get<AutomationRow>('SELECT * FROM automations WHERE id = ?', [req.params.id]) });
  });

  app.delete('/api/automations/:id', (req, res) => {
    db.run('DELETE FROM automations WHERE id = ?', [req.params.id]);
    db.run('DELETE FROM automation_runs WHERE automation_id = ?', [req.params.id]);
    res.json({ ok: true });
  });

  app.post('/api/automations/:id/run', async (req, res) => {
    const auto = db.get<AutomationRow>('SELECT * FROM automations WHERE id = ?', [req.params.id]);
    if (!auto) {
      res.status(404).json({ error: 'Automation not found' });
      return;
    }
    const result = await executeAutomation(auto);
    res.json(result);
  });

  app.get('/api/reminders', (_req, res) => {
    const reminders = db.all<ReminderRow>('SELECT * FROM reminders ORDER BY done ASC, due_at ASC');
    res.json({ reminders });
  });

  app.post('/api/reminders', (req, res) => {
    const title = String(req.body?.title ?? '').trim();
    const dueAt = Number(req.body?.dueAt ?? Date.now() + 5 * 60_000);
    if (!title) {
      res.status(400).json({ error: 'title required' });
      return;
    }
    const id = crypto.randomUUID();
    db.run('INSERT INTO reminders (id, title, due_at, done, notified, created_at) VALUES (?, ?, ?, 0, 0, ?)', [id, title, dueAt, Date.now()]);
    res.status(201).json({ reminder: db.get<ReminderRow>('SELECT * FROM reminders WHERE id = ?', [id]) });
  });

  app.patch('/api/reminders/:id', (req, res) => {
    const done = req.body?.done ? 1 : 0;
    db.run('UPDATE reminders SET done = ? WHERE id = ?', [done, req.params.id]);
    res.json({ reminder: db.get<ReminderRow>('SELECT * FROM reminders WHERE id = ?', [req.params.id]) });
  });

  app.delete('/api/reminders/:id', (req, res) => {
    db.run('DELETE FROM reminders WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  });

  // ---------- Encrypted Token Vault ----------
  app.get('/api/vault/tokens', (_req, res) => {
    const rows = db.all<VaultTokenRow>('SELECT key, label, category, masked_preview, updated_at FROM vault_tokens ORDER BY updated_at DESC');
    res.json({ tokens: rows });
  });

  app.post('/api/vault/tokens', (req, res) => {
    const key = String(req.body?.key ?? '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const label = String(req.body?.label ?? key).trim();
    const category = String(req.body?.category ?? 'api').trim();
    const value = String(req.body?.value ?? '').trim();
    if (!key || !value) {
      res.status(400).json({ error: 'key and value required' });
      return;
    }
    const encrypted = cryptoVault.encrypt(value);
    const masked = cryptoVault.mask(value);
    db.run(
      `INSERT INTO vault_tokens (key, label, category, encrypted_value, masked_preview, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET label = excluded.label, category = excluded.category, encrypted_value = excluded.encrypted_value, masked_preview = excluded.masked_preview, updated_at = excluded.updated_at`,
      [key, label, category, encrypted, masked, Date.now()]
    );
    pushLog('info', `Stored encrypted vault token: ${key}`);
    res.json({ token: { key, label, category, masked_preview: masked, updated_at: Date.now() }, hasGeminiKey: gemini.hasApiKey() });
  });

  app.delete('/api/vault/tokens/:key', (req, res) => {
    db.run('DELETE FROM vault_tokens WHERE key = ?', [req.params.key]);
    pushLog('info', `Deleted vault token: ${req.params.key}`);
    res.json({ ok: true, hasGeminiKey: gemini.hasApiKey() });
  });

  // ---------- Slide Studio ----------
  app.get('/api/slides', (_req, res) => {
    const rows = db.all<SlideDeckRow>('SELECT * FROM slides ORDER BY updated_at DESC');
    res.json({
      decks: rows.map((r) => ({ ...r, slides: JSON.parse(r.slides_json || '[]') })),
    });
  });

  app.post('/api/slides/generate', async (req, res) => {
    const topic = String(req.body?.topic ?? '').trim();
    const count = Math.min(12, Math.max(3, Number(req.body?.count ?? 6)));
    const theme = String(req.body?.theme ?? 'sakura-dark');
    if (!topic) {
      res.status(400).json({ error: 'topic required' });
      return;
    }
    let slides;
    if (gemini.hasApiKey()) {
      try {
        slides = await gemini.generateSlides(topic, count);
      } catch (err) {
        pushLog('warn', `Slide generation fell back offline: ${err instanceof Error ? err.message : String(err)}`);
        slides = buildFallbackSlides(topic, count);
      }
    } else {
      slides = buildFallbackSlides(topic, count);
    }
    const id = crypto.randomUUID();
    const now = Date.now();
    db.run(
      'INSERT INTO slides (id, title, theme, slides_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [id, topic, theme, JSON.stringify(slides), now, now]
    );
    res.status(201).json({ deck: { id, title: topic, theme, slides, created_at: now, updated_at: now } });
  });

  app.post('/api/slides/action', async (req, res) => {
    const schema = z.object({
      deckTitle: z.string().min(1).max(200),
      slide: z.record(z.unknown()),
      action: z.enum(['concise', 'diagram', 'notes']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid slide action payload' });
      return;
    }
    const { deckTitle, action } = parsed.data;
    const rawSlide = parsed.data.slide as unknown as import('./gemini_proxy').SlidePayload;
    if (!gemini.hasApiKey()) {
      // Offline helpful action fallback
      const updated = { ...rawSlide };
      if (action === 'concise') {
        updated.bullets = (updated.bullets ?? []).map((b) => b.split(/\s+/).slice(0, 9).join(' '));
      } else if (action === 'diagram') {
        updated.layout = 'diagram';
        const safeTitle = (updated.title || deckTitle).replace(/"/g, "'");
        updated.mermaidCode = `flowchart LR\n  A["${safeTitle}"] --> B["Core Input"]\n  B --> C["Processing"]\n  C --> D["Outcome"]`;
      } else {
        updated.speakerNotes = `Walk the audience through "${updated.title}" in the context of ${deckTitle}, emphasizing how each point connects to the next slide.`;
      }
      res.json({ slide: updated, modelUsed: 'sakura-local-fallback' });
      return;
    }
    try {
      const result = await gemini.enhanceSlide(deckTitle, rawSlide, action);
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Slide AI action failed' });
    }
  });

  app.put('/api/slides/:id', (req, res) => {
    const { title, theme, slides } = req.body as { title?: string; theme?: string; slides?: unknown[] };
    const existing = db.get<SlideDeckRow>('SELECT * FROM slides WHERE id = ?', [req.params.id]);
    if (!existing) {
      res.status(404).json({ error: 'Deck not found' });
      return;
    }
    db.run('UPDATE slides SET title = ?, theme = ?, slides_json = ?, updated_at = ? WHERE id = ?', [
      title ?? existing.title,
      theme ?? existing.theme,
      JSON.stringify(slides ?? JSON.parse(existing.slides_json)),
      Date.now(),
      req.params.id,
    ]);
    const updated = db.get<SlideDeckRow>('SELECT * FROM slides WHERE id = ?', [req.params.id])!;
    res.json({ deck: { ...updated, slides: JSON.parse(updated.slides_json) } });
  });

  app.delete('/api/slides/:id', (req, res) => {
    db.run('DELETE FROM slides WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  });

  // ---------- Backup & Go Engine Ping ----------
  app.get('/api/backup/export', (_req, res) => {
    res.json(db.exportBackup());
  });

  app.post('/api/go/ping', async (_req, res) => {
    if (!goUrl) {
      res.json({ online: false, message: 'Go engine not started (run npm run build:go to enable).' });
      return;
    }
    const t0 = Date.now();
    try {
      const r = await fetch(`${goUrl}/api/system/metrics`, {
        headers: { 'X-Sakura-Token': token },
        signal: AbortSignal.timeout(1500),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const metrics = await r.json();
      res.json({ online: true, latencyMs: Date.now() - t0, metrics });
    } catch (err) {
      res.json({ online: false, latencyMs: Date.now() - t0, message: err instanceof Error ? err.message : 'Unreachable' });
    }
  });

  // Start HTTP server on loopback
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve, reject) => {
    const srv = app.listen(port, '127.0.0.1', () => resolve(srv));
    srv.on('error', reject);
  });
  pushLog('info', `Express assistant server listening on http://127.0.0.1:${port}`);

  return {
    port,
    url: `http://127.0.0.1:${port}`,
    token,
    dataDir,
    vaultDir: getActiveVaultDir(),
    setGoUrl: (u) => {
      goUrl = u;
    },
    close: async () => {
      clearInterval(ticker);
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    },
  };
}

function buildFallbackSlides(topic: string, count: number) {
  const safe = topic.replace(/"/g, "'").slice(0, 42);
  const templates = [
    {
      layout: 'hero' as const,
      title: topic,
      subtitle: 'Executive Briefing & Visual Architecture',
      bullets: [
        `Strategic scope and objectives for ${topic}`,
        'Key system flows, comparisons, and milestones',
        'Actionable rollout plan with measurable outcomes',
      ],
      speakerNotes: `Introduce ${topic}, set expectations for what the audience will learn, and preview the visual structure of the deck.`,
    },
    {
      layout: 'stats' as const,
      title: `${topic} at a Glance`,
      subtitle: 'Offline snapshot metrics — edit or regenerate with Gemini for live figures',
      stats: [
        { label: 'Focus Areas', value: '3 Pillars' },
        { label: 'Target Cycle', value: '4 Weeks' },
        { label: 'Primary Goal', value: 'High Impact' },
        { label: 'Status', value: 'Ready' },
      ],
      bullets: ['Anchor decisions around clear, measurable milestones'],
      speakerNotes: `Replace these placeholder baseline targets with real figures from your research or run Gemini generation once your API key is active.`,
    },
    {
      layout: 'chart' as const,
      title: `${topic} Growth Trajectory`,
      subtitle: 'Illustrative sample trend — edit values or regenerate with Gemini',
      chartData: {
        type: 'bar' as const,
        title: 'Projected Impact by Quarter',
        labels: ['Q1', 'Q2', 'Q3', 'Q4'],
        series: [
          { name: 'Adoption Index', values: [24, 48, 72, 94] },
          { name: 'Efficiency Gain', values: [15, 34, 58, 81] },
        ],
      },
      bullets: ['Replace sample values in the Chart Editor with your real dataset'],
      speakerNotes: `Use this chart slide to illustrate trajectory and relative momentum across phases for ${topic}.`,
    },
    {
      layout: 'table' as const,
      title: 'Structured Comparison Matrix',
      subtitle: 'Key options evaluated side by side',
      tableData: {
        headers: ['Dimension', 'Baseline', 'Recommended'],
        rows: [
          ['Setup Effort', 'Manual & repetitive', 'Guided & automated'],
          ['Consistency', 'Varies by run', 'Standardized templates'],
          ['Visibility', 'Scattered logs', 'Unified dashboard'],
        ],
      },
      bullets: [],
      speakerNotes: `Walk through each row of the comparison table to show concrete operational advantages.`,
    },
    {
      layout: 'diagram' as const,
      title: `How ${topic} Flows`,
      subtitle: 'End-to-end conceptual workflow',
      mermaidCode: `flowchart LR\n  A["${safe}"] --> B["Inputs & Context"]\n  B --> C["Core Engine"]\n  C --> D["Validation"]\n  D --> E["User Outcome"]`,
      bullets: ['Modular stages simplify iteration and troubleshooting'],
      speakerNotes: `Walk left-to-right through the workflow diagram, highlighting where the highest-leverage improvements happen.`,
    },
    {
      layout: 'two-column' as const,
      title: 'Tradeoffs & Comparisons',
      subtitle: 'Baseline approach vs. recommended path',
      leftColumn: [
        'Fragmented manual steps',
        'Harder to reproduce results',
        'Higher ongoing maintenance',
      ],
      rightColumn: [
        'Structured repeatable workflow',
        'Clear visibility at every stage',
        'Faster iteration with lower risk',
      ],
      bullets: [],
      speakerNotes: `Contrast the status quo on the left against the proposed direction on the right to frame why change is worthwhile.`,
    },
    {
      layout: 'timeline' as const,
      title: 'Delivery Timeline',
      subtitle: 'Phased rollout from concept to launch',
      steps: [
        { title: 'Phase 1 · Discovery', detail: `Define core requirements and scope for ${topic}` },
        { title: 'Phase 2 · Prototype', detail: 'Build a focused working slice and gather feedback' },
        { title: 'Phase 3 · Polish', detail: 'Harden reliability, documentation, and UX' },
        { title: 'Phase 4 · Launch', detail: 'Deploy broadly and track key outcomes' },
      ],
      bullets: [],
      speakerNotes: `Outline each phase chronologically, noting dependencies and the decision gate before moving to the next step.`,
    },
    {
      layout: 'bullets' as const,
      title: 'Immediate Action Items',
      subtitle: 'Concrete takeaways to close',
      bullets: [
        `Confirm top priority deliverable for ${topic}`,
        'Assign clear ownership and review dates',
        'Schedule a follow-up checkpoint after Phase 1',
      ],
      speakerNotes: `Close with concrete next steps and invite questions on ownership or timing.`,
    },
  ];
  return Array.from({ length: Math.min(count, 12) }, (_, i) => {
    const t = templates[i % templates.length];
    return {
      id: `s-${Date.now()}-${i}`,
      ...t,
    };
  });
}

// Standalone execution support (`node dist-electron/server/server.js`)
if (require.main === module) {
  startSakuraServer().catch((err) => {
    console.error('[sakura-server] Fatal:', err);
    process.exit(1);
  });
}
