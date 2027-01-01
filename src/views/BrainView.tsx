import React, { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Network,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
  List,
  Sparkles,
} from 'lucide-react';
import { api } from '../services/apiClient';
import { MemoryGraph } from '../components/MemoryGraph';
import type { MemoryGraphData, MemoryItem } from '../types';

const CATEGORIES: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'fact', label: 'Facts' },
  { id: 'preference', label: 'Preferences' },
  { id: 'note', label: 'Vault Notes' },
  { id: 'task', label: 'Tasks' },
  { id: 'system', label: 'System' },
];

interface Props {
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onChanged: () => void;
}

export const BrainView: React.FC<Props> = ({ onToast, onChanged }) => {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [graph, setGraph] = useState<MemoryGraphData | null>(null);
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [engineInfo, setEngineInfo] = useState<{ engine: string; elapsedMs: number } | null>(null);
  const [mode, setMode] = useState<'list' | 'graph'>('list');
  const [showAdd, setShowAdd] = useState(false);

  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryItem['category']>('fact');
  const [newTags, setNewTags] = useState('');
  const [newImportance, setNewImportance] = useState(0.75);
  const [newPinned, setNewPinned] = useState(false);

  const load = useCallback(async () => {
    try {
      if (query.trim()) {
        const res = await api.searchMemories(query, category, 30);
        setMemories(res.results);
        setEngineInfo({ engine: res.engine, elapsedMs: res.elapsedMs });
      } else {
        const res = await api.listMemories(category);
        setMemories(res.memories);
        setEngineInfo(null);
      }
      if (mode === 'graph') {
        setGraph(await api.memoryGraph());
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load memories', 'error');
    }
  }, [category, mode, onToast, query]);

  useEffect(() => {
    const t = setTimeout(() => void load(), query ? 180 : 0);
    return () => clearTimeout(t);
  }, [load, query]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    try {
      await api.addMemory({
        content: newContent.trim(),
        category: newCategory,
        tags: newTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        importance: newImportance,
        pinned: newPinned,
      });
      setNewContent('');
      setNewTags('');
      setNewPinned(false);
      setShowAdd(false);
      onToast('Saved to local brain', 'success');
      void load();
      onChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const togglePin = async (m: MemoryItem) => {
    await api.updateMemory(m.id, { pinned: !m.pinned });
    void load();
  };

  const remove = async (id: string) => {
    await api.deleteMemory(id);
    onToast('Memory removed', 'info');
    void load();
    onChanged();
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white flex items-center gap-2.5">
            <Brain className="w-5 h-5 accent-text" />
            Local Brain & Hybrid Memory
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            BM25 lexical + cosine vector search persisted in your local SQLite database.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex p-0.5 rounded-xl bg-white/[0.05] border border-white/[0.07]">
            <button
              onClick={() => setMode('list')}
              className={`px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer ${
                mode === 'list' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <List className="w-3.5 h-3.5" /> Cards
            </button>
            <button
              onClick={() => setMode('graph')}
              className={`px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer ${
                mode === 'graph' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Network className="w-3.5 h-3.5" /> Graph
            </button>
          </div>
          <button
            onClick={() => setShowAdd(true)}
            className="h-8 px-3 rounded-xl accent-bg text-white text-xs font-medium flex items-center gap-1.5 hover:brightness-110 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Remember Fact
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="glass-panel rounded-2xl p-3 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Hybrid semantic + keyword search across your brain…"
            className="w-full h-9 pl-9 pr-3 rounded-xl bg-white/[0.04] border border-white/[0.07] text-sm text-white placeholder-slate-400 outline-none focus:border-pink-400/40"
          />
        </div>
        {engineInfo && (
          <span className="text-xs font-mono px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-400/20 text-sky-300 self-center">
            {engineInfo.engine.toUpperCase()} · {engineInfo.elapsedMs}ms
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            onClick={() => setCategory(c.id)}
            className={`px-3 py-1 rounded-full text-xs border transition cursor-pointer ${
              category === c.id
                ? 'bg-pink-500/20 border-pink-400/40 text-pink-200'
                : 'bg-white/[0.03] border-white/[0.07] text-slate-400 hover:text-white'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {mode === 'graph' ? (
        <MemoryGraph graph={graph} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {memories.map((m) => (
            <div
              key={m.id}
              className="glass-panel rounded-2xl p-4 flex flex-col gap-2.5 hover:border-pink-400/25 transition"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-full bg-white/[0.07] text-xs font-mono uppercase tracking-wide text-slate-200">
                    {m.category}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-pink-500/10 text-xs font-mono text-pink-300">
                    {m.embeddingKind === 'gemini' ? 'gemini-vec' : 'local-vec'}
                  </span>
                  {query.trim() && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-xs font-mono text-sky-300">
                      {Math.round(m.score * 100)}% match
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => void togglePin(m)}
                    className={`p-1 rounded-lg transition cursor-pointer ${
                      m.pinned ? 'text-pink-300 bg-pink-500/15' : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                    }`}
                    title="Pin memory" aria-label="Pin memory"
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => void remove(m.id)}
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-white/[0.06] transition cursor-pointer"
                    title="Delete memory" aria-label="Delete memory"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-[13px] text-slate-200 leading-relaxed whitespace-pre-wrap line-clamp-5">
                {m.content}
              </p>

              {query.trim() && (
                <div className="grid grid-cols-3 gap-2 pt-1 text-xs font-mono text-slate-400">
                  <div>
                    Lexical
                    <div className="mt-1 h-1 rounded-full bg-white/[0.06] overflow-hidden">
                      <div className="h-full bg-sky-400" style={{ width: `${Math.round(m.lexical * 100)}%` }} />
                    </div>
                  </div>
                  <div>
                    Vector
                    <div className="mt-1 h-1 rounded-full bg-white/[0.06] overflow-hidden">
                      <div className="h-full bg-pink-400" style={{ width: `${Math.round(m.semantic * 100)}%` }} />
                    </div>
                  </div>
                  <div>
                    Recency
                    <div className="mt-1 h-1 rounded-full bg-white/[0.06] overflow-hidden">
                      <div className="h-full bg-emerald-400" style={{ width: `${Math.round(m.recency * 100)}%` }} />
                    </div>
                  </div>
                </div>
              )}

              <div className="mt-auto pt-2 border-t border-white/[0.05] flex items-center justify-between gap-2 text-xs text-slate-400">
                <div className="flex flex-wrap gap-1">
                  {m.tags.slice(0, 4).map((t) => (
                    <span key={t} className="text-slate-400">#{t}</span>
                  ))}
                </div>
                <span className="font-mono shrink-0">
                  imp {(m.importance * 100).toFixed(0)}% · {m.accessCount} hits
                </span>
              </div>
            </div>
          ))}

          {memories.length === 0 && (
            <div className="col-span-full py-16 text-center text-sm text-slate-400">
              No memories matched. Teach Sakura something in Chat or click <strong>Remember Fact</strong>.
            </div>
          )}
        </div>
      )}

      {/* Add Memory Modal */}
      {showAdd && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowAdd(false)}
        >
          <form
            onSubmit={handleAdd}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md glass-panel rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 accent-text" /> Add Memory to Brain
              </h3>
              <button type="button" aria-label="Close add memory" onClick={() => setShowAdd(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              required
              rows={4}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="e.g., My primary dev machine runs Windows 11 with Go and Node.js installed."
              className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] p-3 text-sm text-white placeholder-slate-400 outline-none focus:border-pink-400/40"
            />

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as MemoryItem['category'])}
                  className="w-full h-9 px-2.5 rounded-xl bg-white/[0.05] border border-white/[0.08] text-xs text-white outline-none"
                >
                  <option value="fact" className="bg-[#0e1019]">Fact</option>
                  <option value="preference" className="bg-[#0e1019]">Preference</option>
                  <option value="task" className="bg-[#0e1019]">Task</option>
                  <option value="note" className="bg-[#0e1019]">Note</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">
                  Importance ({Math.round(newImportance * 100)}%)
                </label>
                <input
                  type="range"
                  min="0.1"
                  max="1"
                  step="0.05"
                  value={newImportance}
                  onChange={(e) => setNewImportance(Number(e.target.value))}
                  className="w-full mt-2 accent-pink-400"
                />
              </div>
            </div>

            <input
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="Tags (comma-separated): dev, windows, workflow"
              className="w-full h-9 px-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs text-white placeholder-slate-400 outline-none"
            />

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newPinned}
                onChange={(e) => setNewPinned(e.target.checked)}
                className="accent-pink-400"
              />
              Pin this memory (always boosted in recall)
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-3.5 h-8 rounded-xl bg-white/[0.06] text-xs text-slate-300 hover:bg-white/[0.1] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 h-8 rounded-xl accent-bg text-xs font-medium text-white hover:brightness-110 cursor-pointer"
              >
                Save Memory
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
