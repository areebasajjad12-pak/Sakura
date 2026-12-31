import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  FolderOpen,
  KeyRound,
  RefreshCw,
  Server,
  Shield,
  Sparkles,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import { api } from '../services/apiClient';
import { getAvailableVoices } from '../layer2_logic/voiceSync';
import type { LogEntry, SakuraSettings, ServerHealth, VaultTokenMeta } from '../types';

const DEFAULT_PERSONA_PROMPT =
  "You are Sakura, a warm, sharp, and genuinely helpful personal AI living on the user's desktop. Talk naturally—friendly, lightly witty when it fits, and never robotic or overly formal. Keep answers clear, concise, and intelligent: lead with the real answer, skip corporate filler, and use your recalled local memories and vault notes naturally without awkwardly announcing 'as saved in your local memory.' When a desktop tool helps, invoke it directly.";

interface Props {
  health: ServerHealth | null;
  settings: SakuraSettings | null;
  hasGeminiKey: boolean;
  onUpdateSettings: (patch: Partial<SakuraSettings>) => Promise<void>;
  onRefreshHealth: () => Promise<boolean>;
  onKeyChanged: (has: boolean) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const SettingsView: React.FC<Props> = ({
  health,
  settings,
  hasGeminiKey,
  onUpdateSettings,
  onRefreshHealth,
  onKeyChanged,
  onToast,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; latencyMs: number } | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [tokens, setTokens] = useState<VaultTokenMeta[]>([]);
  const [newTokenKey, setNewTokenKey] = useState('');
  const [newTokenLabel, setNewTokenLabel] = useState('');
  const [newTokenVal, setNewTokenVal] = useState('');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [goPing, setGoPing] = useState<string>('');
  const [localDraft, setLocalDraft] = useState<SakuraSettings | null>(settings);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    setLocalDraft(settings);
  }, [settings]);

  const loadAux = useCallback(async () => {
    const [tRes, lRes] = await Promise.all([api.listTokens(), api.logs()]);
    setTokens(tRes.tokens);
    setLogs(lRes.logs);
    setVoices(getAvailableVoices());
  }, []);

  useEffect(() => {
    void loadAux();
  }, [loadAux]);

  const saveGeminiKey = async () => {
    if (!apiKeyInput.trim()) return;
    const res = await api.saveToken({
      key: 'GEMINI_API_KEY',
      label: 'Google Gemini API Key',
      category: 'ai',
      value: apiKeyInput.trim(),
    });
    setApiKeyInput('');
    onKeyChanged(res.hasGeminiKey);
    onToast('Gemini API key encrypted & saved in local vault', 'success');
    void loadAux();
    void onRefreshHealth();
  };

  const testGemini = async () => {
    setTestResult(null);
    const res = await api.testGemini();
    setTestResult(res);
    onToast(res.ok ? 'Gemini connection verified' : res.message, res.ok ? 'success' : 'error');
  };

  const fetchModels = async () => {
    try {
      const res = await api.listGeminiModels();
      setAvailableModels(res.models);
      onToast(`Loaded ${res.models.length} Gemini models from your account`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to fetch models', 'error');
    }
  };

  const addCustomToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTokenKey.trim() || !newTokenVal.trim()) return;
    await api.saveToken({
      key: newTokenKey.trim(),
      label: newTokenLabel.trim() || newTokenKey.trim(),
      category: 'custom',
      value: newTokenVal.trim(),
    });
    setNewTokenKey('');
    setNewTokenLabel('');
    setNewTokenVal('');
    onToast('Secret encrypted in vault', 'success');
    void loadAux();
  };

  const exportBackup = async () => {
    const data = await api.exportBackup();
    const json = JSON.stringify(data, null, 2);
    const fileName = `sakura-backup-${new Date().toISOString().slice(0, 10)}.json`;
    if (window.sakura?.saveFile) {
      const saved = await window.sakura.saveFile({
        defaultName: fileName,
        content: json,
        filters: [{ name: 'JSON Backup', extensions: ['json'] }],
      });
      if (saved) onToast(`Backup saved to ${saved}`, 'success');
    } else {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      onToast('Backup downloaded', 'success');
    }
  };

  const pingGo = async () => {
    const res = await api.pingGo();
    setGoPing(
      res.online
        ? `ONLINE · ${res.latencyMs}ms · goroutines=${String(res.metrics?.goroutines ?? '?')} · heap=${String(res.metrics?.heapAllocMB ?? '?')}MB`
        : res.message || 'Offline'
    );
  };

  if (!localDraft) {
    return <div className="p-8 text-sm text-slate-400">Loading settings…</div>;
  }

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 max-w-5xl">
      <div>
        <h2 className="text-xl font-semibold text-white">Settings & System Console</h2>
        <p className="text-xs text-slate-400 mt-1">
          Encrypted token vault, Gemini model router, local Go/Express services, and desktop preferences.
        </p>
      </div>

      {/* Gemini API Key & Connection */}
      <section className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 accent-text" /> Gemini Intelligence & API Key
          </h3>
          <span
            className={`text-[11px] font-mono px-2 py-0.5 rounded-full ${
              hasGeminiKey
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
            }`}
          >
            {hasGeminiKey ? 'KEY STORED (AES-256-GCM)' : 'NOT CONFIGURED'}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="password"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder={hasGeminiKey ? 'Paste a new Gemini API key to replace…' : 'Paste your Gemini API key (AIza…)'}
            className="flex-1 min-w-[240px] h-9 px-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs text-white placeholder-slate-500 outline-none"
          />
          <button
            onClick={() => void saveGeminiKey()}
            className="h-9 px-4 rounded-xl accent-bg text-white text-xs font-medium cursor-pointer"
          >
            Save Encrypted
          </button>
          <button
            onClick={() => void testGemini()}
            className="h-9 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-xs text-white cursor-pointer"
          >
            Test Connection
          </button>
          <button
            onClick={() => void fetchModels()}
            className="h-9 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-xs text-slate-200 cursor-pointer"
          >
            Fetch Models
          </button>
        </div>

        {testResult && (
          <div
            className={`px-3 py-2 rounded-xl text-xs flex items-center gap-2 ${
              testResult.ok
                ? 'bg-emerald-500/10 border border-emerald-400/25 text-emerald-200'
                : 'bg-rose-500/10 border border-rose-400/25 text-rose-200'
            }`}
          >
            {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{testResult.message}</span>
            {testResult.latencyMs > 0 && (
              <span className="ml-auto font-mono text-[10px]">{testResult.latencyMs}ms</span>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          {[
            { key: 'primaryModel', label: 'Balanced Model' },
            { key: 'reasoningModel', label: 'Reasoning Model' },
            { key: 'liteModel', label: 'Fast Lite Model' },
            { key: 'embeddingModel', label: 'Embedding Model' },
          ].map((f) => (
            <div key={f.key}>
              <label className="text-[11px] text-slate-400 block mb-1">{f.label}</label>
              <input
                list="gemini-models-list"
                value={String(localDraft[f.key as keyof SakuraSettings] ?? '')}
                onChange={(e) => setLocalDraft({ ...localDraft, [f.key]: e.target.value })}
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.08] font-mono text-[11px] text-white outline-none"
              />
            </div>
          ))}
        </div>
        <datalist id="gemini-models-list">
          {availableModels.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="text-[11px] text-slate-400">System Persona Prompt</label>
            <button
              type="button"
              onClick={() => {
                setLocalDraft({ ...localDraft, systemPrompt: DEFAULT_PERSONA_PROMPT });
                void onUpdateSettings({ systemPrompt: DEFAULT_PERSONA_PROMPT });
              }}
              className="text-[10.5px] px-2 py-0.5 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 hover:text-white transition cursor-pointer"
            >
              Reset to Default Persona
            </button>
          </div>
          <textarea
            rows={4}
            value={localDraft.systemPrompt}
            onChange={(e) => setLocalDraft({ ...localDraft, systemPrompt: e.target.value })}
            className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] p-3 text-xs text-slate-200 leading-relaxed outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">
              Temperature ({localDraft.temperature})
            </label>
            <input
              type="range"
              min="0"
              max="1.5"
              step="0.1"
              value={localDraft.temperature}
              onChange={(e) => setLocalDraft({ ...localDraft, temperature: Number(e.target.value) })}
              className="w-full accent-pink-400"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={localDraft.autoExtractMemories}
              onChange={(e) => setLocalDraft({ ...localDraft, autoExtractMemories: e.target.checked })}
              className="accent-pink-400"
            />
            Auto-extract memories from chat
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={localDraft.useGoEngine}
              onChange={(e) => setLocalDraft({ ...localDraft, useGoEngine: e.target.checked })}
              className="accent-pink-400"
            />
            Accelerate search with Go engine
          </label>
        </div>

        {/* Voice & Theme */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-white/[0.06]">
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Ambient Accent Theme</label>
            <select
              value={localDraft.accentTheme}
              onChange={(e) => setLocalDraft({ ...localDraft, accentTheme: e.target.value as SakuraSettings['accentTheme'] })}
              className="w-full h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-white outline-none"
            >
              <option value="sakura" className="bg-[#0e1019]">Sakura Bloom</option>
              <option value="cyan" className="bg-[#0e1019]">Midnight Cyan</option>
              <option value="emerald" className="bg-[#0e1019]">Emerald Glass</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">TTS Voice Reply</label>
            <select
              value={localDraft.voiceName}
              onChange={(e) => setLocalDraft({ ...localDraft, voiceName: e.target.value })}
              className="w-full h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-white outline-none"
            >
              <option value="" className="bg-[#0e1019]">System Default</option>
              {voices.slice(0, 20).map((v) => (
                <option key={v.name} value={v.name} className="bg-[#0e1019]">
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col justify-center gap-1.5">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={localDraft.voiceEnabled}
                onChange={(e) => setLocalDraft({ ...localDraft, voiceEnabled: e.target.checked })}
                className="accent-pink-400"
              />
              Speak replies aloud (TTS)
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={localDraft.reducedMotion}
                onChange={(e) => setLocalDraft({ ...localDraft, reducedMotion: e.target.checked })}
                className="accent-pink-400"
              />
              Reduced ambient motion
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(localDraft.clipboardWatcherEnabled)}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  setLocalDraft({ ...localDraft, clipboardWatcherEnabled: enabled });
                  void window.sakura?.setClipboardWatcher?.(enabled);
                  void onUpdateSettings({ clipboardWatcherEnabled: enabled });
                }}
                className="accent-pink-400"
              />
              Enable Clipboard Quick-Capture (Ctrl+Shift+V)
            </label>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            onClick={() => void onUpdateSettings(localDraft)}
            className="h-9 px-5 rounded-xl accent-bg text-white text-xs font-medium cursor-pointer"
          >
            Save Preferences
          </button>
        </div>
      </section>

      {/* Local Services & Go Engine */}
      <section className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Server className="w-4 h-4 text-sky-400" /> Local Backend Services
          </h3>
          <button
            onClick={() => {
              void onRefreshHealth();
              void loadAux();
            }}
            className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" /> Refresh
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3.5 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-medium text-white">Express Assistant Server</span>
              <span className="text-emerald-300 font-mono text-[10px]">ONLINE</span>
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              uptime: {health?.uptimeSec ?? 0}s · DB: {((health?.stats?.dbSizeBytes ?? 0) / 1024).toFixed(1)} KB
            </div>
          </div>
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-white">Optional Go API Engine</span>
              <span
                className={`font-mono text-[10px] ${
                  health?.goEngine?.online ? 'text-sky-300' : 'text-slate-500'
                }`}
              >
                {health?.goEngine?.online ? 'ONLINE' : 'STANDBY (FALLBACK ACTIVE)'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] text-slate-400 truncate">
                {goPing || (health?.goEngine?.online ? `${health.goEngine.goVersion} · ${health.goEngine.numCPU} CPUs` : 'Run npm run build:go to enable')}
              </span>
              <button
                onClick={() => void pingGo()}
                className="shrink-0 px-2 py-0.5 rounded bg-white/[0.07] hover:bg-white/[0.12] text-[10.5px] text-white cursor-pointer"
              >
                Ping
              </button>
            </div>
          </div>
        </div>

        {/* Logs */}
        <div className="rounded-xl bg-black/35 border border-white/[0.06] p-3 max-h-40 overflow-y-auto font-mono text-[10.5px] space-y-1">
          {logs.map((l, i) => (
            <div key={i} className="flex gap-2">
              <span className="text-slate-500 shrink-0">{new Date(l.ts).toLocaleTimeString()}</span>
              <span
                className={
                  l.level === 'error'
                    ? 'text-rose-400'
                    : l.level === 'warn'
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                }
              >
                [{l.level}]
              </span>
              <span className="text-slate-300">{l.message}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Encrypted Vault Tokens */}
      <section className="glass-panel rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-white flex items-center gap-2">
          <Shield className="w-4 h-4 text-emerald-400" /> Encrypted Token Vault
        </h3>
        <form onSubmit={addCustomToken} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            value={newTokenKey}
            onChange={(e) => setNewTokenKey(e.target.value)}
            placeholder="KEY_NAME"
            className="h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.08] font-mono text-xs text-white outline-none"
          />
          <input
            value={newTokenLabel}
            onChange={(e) => setNewTokenLabel(e.target.value)}
            placeholder="Friendly label"
            className="h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-xs text-white outline-none"
          />
          <input
            type="password"
            value={newTokenVal}
            onChange={(e) => setNewTokenVal(e.target.value)}
            placeholder="Secret value"
            className="h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-xs text-white outline-none"
          />
          <button
            type="submit"
            className="h-8 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs text-white font-medium cursor-pointer"
          >
            Store Secret
          </button>
        </form>
        <div className="space-y-1.5">
          {tokens.map((t) => (
            <div key={t.key} className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06] text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <KeyRound className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="font-mono text-white">{t.key}</span>
                <span className="text-slate-500 hidden sm:inline truncate">{t.label}</span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono text-[11px] text-slate-400">{t.masked_preview}</span>
                <button
                  onClick={() => {
                    void api.deleteToken(t.key).then((r) => {
                      onKeyChanged(r.hasGeminiKey);
                      void loadAux();
                      void onRefreshHealth();
                    });
                  }}
                  className="text-slate-500 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Local Data & Backups */}
      <section className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Database className="w-4 h-4 accent-text" /> Local Data & Backup
          </h3>
          <p className="text-[11px] font-mono text-slate-400 truncate">
            {health?.dataDir}
          </p>
          <p className="text-[11px] text-slate-500">
            {health?.stats?.conversations ?? 0} chats · {health?.stats?.memories ?? 0} memories · {health?.stats?.automations ?? 0} rules · {health?.stats?.vaultTokens ?? 0} tokens
          </p>
        </div>
        <div className="flex items-center gap-2">
          {window.sakura && (
            <button
              onClick={() => health?.dataDir && void window.sakura?.openPath(health.dataDir)}
              className="h-9 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-xs text-white flex items-center gap-1.5 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" /> Open Folder
            </button>
          )}
          <button
            onClick={() => void exportBackup()}
            className="h-9 px-3.5 rounded-xl accent-bg text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export Backup JSON
          </button>
        </div>
      </section>
    </div>
  );
};
