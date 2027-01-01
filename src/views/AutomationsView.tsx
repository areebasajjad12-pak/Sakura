import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Check,
  Clock,
  Cpu,
  FolderOpen,
  Play,
  Plus,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../services/apiClient';
import { REGISTERED_TOOLS } from '../layer2_logic/toolRegistry';
import type { AutomationItem, AutomationRun, ReminderItem, SystemSnapshot } from '../types';

interface Props {
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const AutomationsView: React.FC<Props> = ({ onToast }) => {
  const [automations, setAutomations] = useState<AutomationItem[]>([]);
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [snapshot, setSnapshot] = useState<SystemSnapshot | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [remTitle, setRemTitle] = useState('');
  const [remMins, setRemMins] = useState(15);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState<AutomationItem['trigger_type']>('manual');
  const [triggerValue, setTriggerValue] = useState('60');
  const [actionType, setActionType] = useState<AutomationItem['action_type']>('notify');
  const [payloadText, setPayloadText] = useState('');

  const load = useCallback(async () => {
    try {
      const [aRes, rRes, sRes] = await Promise.all([
        api.listAutomations(),
        api.listReminders(),
        api.systemSnapshot(),
      ]);
      setAutomations(aRes.automations);
      setRuns(aRes.runs);
      setReminders(rRes.reminders);
      setSnapshot(sRes);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load automations', 'error');
    }
  }, [onToast]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void api.systemSnapshot().then(setSnapshot).catch(() => {}), 8000);
    return () => clearInterval(timer);
  }, [load]);

  const runNow = async (a: AutomationItem) => {
    try {
      const res = await api.runAutomation(a.id);
      if (res.output.startsWith('OPEN_URL:')) {
        const target = res.output.slice('OPEN_URL:'.length);
        if (window.sakura) void window.sakura.openExternal(target);
        else window.open(target, '_blank', 'noopener,noreferrer');
      } else if (res.output.startsWith('OPEN_FOLDER:')) {
        const folder = res.output.slice('OPEN_FOLDER:'.length);
        if (window.sakura?.openPath) void window.sakura.openPath(folder);
      }
      onToast(
        res.status === 'ok' ? `Ran "${a.name}" (${res.durationMs}ms)` : `Error: ${res.output}`,
        res.status === 'ok' ? 'success' : 'error'
      );
      void load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Run failed', 'error');
    }
  };

  const toggleAuto = async (a: AutomationItem) => {
    await api.toggleAutomation(a.id, a.enabled !== 1);
    void load();
  };

  const enabledCount = automations.filter((a) => a.enabled === 1).length;
  const unattendedScripts = automations.filter(
    (a) => a.enabled === 1 && a.trigger_type === 'interval' && a.action_type === 'launch_command'
  );

  const disableAll = async () => {
    try {
      await Promise.all(
        automations.filter((a) => a.enabled === 1).map((a) => api.toggleAutomation(a.id, false))
      );
      onToast('All automations disabled', 'success');
      void load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to disable automations', 'error');
    }
  };

  const deleteAuto = async (id: string) => {
    await api.deleteAutomation(id);
    onToast('Automation deleted', 'info');
    void load();
  };

  const createAuto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    let payload: Record<string, unknown> = {};
    if (actionType === 'notify') payload = { title: name.trim(), body: payloadText || 'Sakura automation triggered.' };
    else if (actionType === 'create_note') payload = { title: name.trim(), content: payloadText || `# ${name.trim()}\n` };
    else if (actionType === 'open_url') payload = { url: payloadText || 'https://ai.google.dev' };
    else if (actionType === 'open_folder') payload = { path: payloadText.trim() };
    else if (actionType === 'git_status') payload = { path: payloadText.trim() };
    else if (actionType === 'launch_command') payload = { scriptPath: payloadText.trim() };
    else if (actionType === 'search_memory') payload = { query: payloadText };

    await api.createAutomation({
      name: name.trim(),
      description,
      trigger_type: triggerType,
      trigger_value: triggerType === 'interval' ? triggerValue : '',
      action_type: actionType,
      action_payload: payload,
      enabled: true,
    });
    setName('');
    setDescription('');
    setPayloadText('');
    setShowCreate(false);
    onToast('Automation created', 'success');
    void load();
  };

  const addReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    const dueAt = Date.now() + Math.max(1, remMins) * 60_000;
    await api.createReminder(remTitle.trim(), dueAt);
    setRemTitle('');
    onToast(`Reminder set for ${remMins} min`, 'success');
    void load();
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white flex items-center gap-2.5">
            <Zap className="w-5 h-5 accent-text" />
            Local Automations & OS Desk
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Safe, auditable desktop rules, native reminders, and Gemini function tools.
          </p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="h-8 px-3.5 rounded-xl accent-bg text-white text-xs font-medium flex items-center gap-1.5 hover:brightness-110 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> New Rule
        </button>
      </div>

      {/* Live System Telemetry Strip */}
      {snapshot && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="glass-panel rounded-2xl p-3.5">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-sky-400" /> Host & Arch
            </div>
            <div className="text-sm font-semibold text-white mt-1 truncate">{snapshot.hostname}</div>
            <div className="text-xs font-mono text-slate-400 mt-0.5">
              {snapshot.platform}/{snapshot.arch} · {snapshot.cpuCores} cores
            </div>
          </div>
          <div className="glass-panel rounded-2xl p-3.5">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 accent-text" /> Memory Usage
            </div>
            <div className="text-sm font-semibold text-white mt-1">
              {snapshot.usedMemGB} / {snapshot.totalMemGB} GB ({snapshot.memPercent}%)
            </div>
            <div className="mt-1.5 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
              <div className="h-full accent-bg" style={{ width: `${snapshot.memPercent}%` }} />
            </div>
          </div>
          <div className="glass-panel rounded-2xl p-3.5">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-emerald-400" /> OS Uptime
            </div>
            <div className="text-sm font-semibold text-white mt-1">{snapshot.uptimeHours} hours</div>
            <div className="text-xs font-mono text-slate-400 mt-0.5">Node {snapshot.nodeVersion}</div>
          </div>
          <div className="glass-panel rounded-2xl p-3.5">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-amber-400" /> Active Reminders
            </div>
            <div className="text-sm font-semibold text-white mt-1">
              {reminders.filter((r) => r.done === 0).length} scheduled
            </div>
            <div className="text-xs font-mono text-slate-400 mt-0.5">Native OS alerts</div>
          </div>
        </div>
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Automation Rules */}
        <div className="xl:col-span-2 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Automation Rules ({automations.length})
            </h3>
            {enabledCount > 0 && (
              <button
                onClick={() => void disableAll()}
                className="h-8 px-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs font-medium hover:bg-rose-500/25 cursor-pointer"
              >
                Disable all ({enabledCount} on)
              </button>
            )}
          </div>
          <div
            role="alert"
            className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-3.5 flex gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-100 leading-relaxed">
              <strong>Interval rules run unattended.</strong> A rule on a timer — including
              “Run Local Script” rules — executes on schedule{' '}
              <strong>without asking for confirmation first</strong>. The confirmation gate only
              covers scripts Sakura/Gemini asks to run in chat. Only enable interval script
              rules you fully trust, and use “Disable all” as a kill switch.
              {unattendedScripts.length > 0 && (
                <>
                  {' '}
                  Currently enabled unattended script rule
                  {unattendedScripts.length === 1 ? '' : 's'}:{' '}
                  {unattendedScripts.map((a) => `“${a.name}”`).join(', ')}.
                </>
              )}
            </p>
          </div>
          <div className="space-y-2.5">
            {automations.map((a) => (
              <div
                key={a.id}
                className="glass-panel rounded-2xl p-4 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-white">{a.name}</span>
                    <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300 uppercase">
                      {a.trigger_type === 'interval' ? `every ${a.trigger_value}m` : a.trigger_type}
                    </span>
                    <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-pink-500/12 text-pink-300">
                      {a.action_type}
                    </span>
                  </div>
                  {a.description && (
                    <p className="text-xs text-slate-400 mt-1">{a.description}</p>
                  )}
                  <div className="text-xs font-mono text-slate-400 mt-1.5">
                    {a.run_count} run(s)
                    {a.last_run_at ? ` · last ${new Date(a.last_run_at).toLocaleTimeString()}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => void toggleAuto(a)}
                    className={`h-7 px-2.5 rounded-full text-xs font-medium border transition cursor-pointer ${
                      a.enabled === 1
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                        : 'bg-white/[0.04] border-white/[0.08] text-slate-400'
                    }`}
                  >
                    {a.enabled === 1 ? 'On' : 'Off'}
                  </button>
                  <button
                    onClick={() => void runNow(a)}
                    className="h-8 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-white text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3 h-3" /> Run
                  </button>
                  <button
                    onClick={() => void deleteAuto(a.id)} aria-label={`Delete automation ${a.name}`}
                    className="h-8 w-8 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-white/[0.05] flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Registered Gemini Tools */}
          <div className="pt-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5" /> Registered Assistant Tools ({REGISTERED_TOOLS.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {REGISTERED_TOOLS.map((t) => (
                <div key={t.name} className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-white">{t.label}</span>
                    <span className="text-xs font-mono text-sky-300">{t.category}</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">{t.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Reminders + Run Log */}
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-amber-300" /> Quick Reminders
            </h3>
            <form onSubmit={addReminder} className="space-y-2">
              <input
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                placeholder="Remind me to…"
                className="w-full h-9 px-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs text-white placeholder-slate-400 outline-none"
              />
              <div className="flex items-center gap-1.5">
                {[5, 15, 30, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setRemMins(m)}
                    className={`flex-1 h-7 rounded-lg text-xs font-mono border cursor-pointer ${
                      remMins === m
                        ? 'bg-pink-500/20 border-pink-400/40 text-pink-200'
                        : 'bg-white/[0.04] border-white/[0.06] text-slate-400'
                    }`}
                  >
                    {m}m
                  </button>
                ))}
                <button
                  type="submit"
                  className="h-7 px-3 rounded-lg accent-bg text-white text-xs font-medium cursor-pointer"
                >
                  Set
                </button>
              </div>
            </form>
            <div className="space-y-1.5 max-h-52 overflow-y-auto pt-1">
              {reminders.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white/[0.03] border border-white/[0.05] text-xs"
                >
                  <button
                    onClick={() => void api.toggleReminder(r.id, r.done !== 1).then(load)}
                    className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                  >
                    <span
                      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                        r.done === 1 ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200' : 'border-white/20'
                      }`}
                    >
                      {r.done === 1 && <Check className="w-3 h-3" />}
                    </span>
                    <span className={`truncate ${r.done === 1 ? 'line-through text-slate-400' : 'text-slate-200'}`}>
                      {r.title}
                    </span>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-mono text-slate-400">
                      {new Date(r.due_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <button
                      onClick={() => void api.deleteReminder(r.id).then(load)} aria-label={`Delete reminder ${r.title}`}
                      className="text-slate-400 hover:text-rose-400 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
              {reminders.length === 0 && (
                <p className="text-xs text-slate-400 text-center py-4">No reminders scheduled.</p>
              )}
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Recent Execution Log
            </h3>
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {runs.map((r) => (
                <div key={r.id} className="p-2.5 rounded-xl bg-black/25 border border-white/[0.05] text-xs">
                  <div className="flex items-center justify-between font-mono text-xs mb-1">
                    <span className={r.status === 'ok' ? 'text-emerald-400' : 'text-rose-400'}>
                      {r.status.toUpperCase()} · {r.duration_ms}ms
                    </span>
                    <span className="text-slate-400">
                      {new Date(r.ran_at).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-slate-300 whitespace-pre-wrap break-words">{r.output}</p>
                </div>
              ))}
              {runs.length === 0 && (
                <p className="text-xs text-slate-400 text-center py-4">No runs recorded yet.</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Create Automation Modal */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowCreate(false)}
        >
          <form
            onSubmit={createAuto}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md glass-panel rounded-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Create Automation Rule</h3>
              <button type="button" aria-label="Close create automation" onClick={() => setShowCreate(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Rule name (e.g., Morning Check-In)"
              className="w-full h-9 px-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs text-white outline-none"
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description"
              className="w-full h-9 px-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs text-white outline-none"
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Trigger</label>
                <select
                  value={triggerType}
                  onChange={(e) => setTriggerType(e.target.value as AutomationItem['trigger_type'])}
                  className="w-full h-9 px-2.5 rounded-xl bg-white/[0.05] border border-white/[0.08] text-xs text-white outline-none"
                >
                  <option value="manual" className="bg-[#0e1019]">Manual</option>
                  <option value="interval" className="bg-[#0e1019]">Interval (mins)</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Action</label>
                <select
                  value={actionType}
                  onChange={(e) => setActionType(e.target.value as AutomationItem['action_type'])}
                  className="w-full h-9 px-2.5 rounded-xl bg-white/[0.05] border border-white/[0.08] text-xs text-white outline-none"
                >
                  <option value="notify" className="bg-[#0e1019]">Desktop Notification</option>
                  <option value="system_snapshot" className="bg-[#0e1019]">System Snapshot</option>
                  <option value="create_note" className="bg-[#0e1019]">Create Vault Note</option>
                  <option value="search_memory" className="bg-[#0e1019]">Search Brain</option>
                  <option value="open_url" className="bg-[#0e1019]">Open Safe URL</option>
                  <option value="open_folder" className="bg-[#0e1019]">Open Folder</option>
                  <option value="git_status" className="bg-[#0e1019]">Check Git Status</option>
                  <option value="launch_command" className="bg-[#0e1019]">Run Local Script (.py/.ps1/.bat/.sh)</option>
                </select>
              </div>
            </div>
            {triggerType === 'interval' && (
              <input
                type="number"
                min="1"
                value={triggerValue}
                onChange={(e) => setTriggerValue(e.target.value)}
                placeholder="Minutes between runs"
                className="w-full h-9 px-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs text-white outline-none"
              />
            )}
            {actionType !== 'system_snapshot' && (
              <div className="space-y-1.5">
                {(actionType === 'open_folder' || actionType === 'git_status') && window.sakura?.pickFolder && (
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await window.sakura?.pickFolder();
                      if (picked) setPayloadText(picked);
                    }}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3 h-3" /> Browse Folder…
                  </button>
                )}
                <textarea
                  rows={3}
                  value={payloadText}
                  onChange={(e) => setPayloadText(e.target.value)}
                  placeholder={
                    actionType === 'open_url'
                      ? 'https://...'
                      : actionType === 'open_folder' || actionType === 'git_status'
                        ? 'C:\\path\\to\\project'
                        : actionType === 'launch_command'
                          ? 'C:\\path\\to\\script.ps1 (whitelisted: .py, .ps1, .bat, .sh)'
                          : actionType === 'search_memory'
                            ? 'Search query…'
                            : 'Message or Markdown note content…'
                  }
                  className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 text-xs text-white outline-none font-mono"
                />
                {actionType === 'launch_command' && (
                  <p className="text-xs text-amber-300/85">
                    Safety gate: Sakura/Gemini asks for one-click confirmation before running this
                    script from chat — but an interval trigger runs it unattended on schedule,
                    with no confirmation.
                  </p>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3.5 h-8 rounded-xl bg-white/[0.06] text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 h-8 rounded-xl accent-bg text-xs font-medium text-white cursor-pointer"
              >
                Create Rule
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
