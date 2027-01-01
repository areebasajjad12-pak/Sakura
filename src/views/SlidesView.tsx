import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileDown,
  FileText,
  GitBranch,
  MessageSquareText,
  Play,
  Plus,
  Presentation,
  Save,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../services/apiClient';
import { exportDeckToHtml } from '../slidesStudio/exportSlidesHtml';
import { exportDeckToPptx } from '../slidesStudio/exportSlidesPptx';
import { SlideCanvas } from '../slidesStudio/SlideCanvas';
import { SLIDE_THEMES, resolveSlideTheme } from '../slidesStudio/themes';
import type { SlideChartType, SlideDeck, SlideItem, SlideLayout, SlideThemeId } from '../types';

const LAYOUT_OPTIONS: Array<{ id: SlideLayout; label: string }> = [
  { id: 'hero', label: 'Hero Title' },
  { id: 'bullets', label: 'Bullets' },
  { id: 'two-column', label: 'Two Column' },
  { id: 'stats', label: 'Stats / Metrics' },
  { id: 'chart', label: 'Native Chart' },
  { id: 'table', label: 'Data Table' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'diagram', label: 'Mermaid Diagram' },
];

interface Props {
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const SlidesView: React.FC<Props> = ({ onToast }) => {
  const [decks, setDecks] = useState<SlideDeck[]>([]);
  const [activeDeck, setActiveDeck] = useState<SlideDeck | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState(6);
  const [selectedTheme, setSelectedTheme] = useState<SlideThemeId>('sakura-dark');
  const [generating, setGenerating] = useState(false);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [exportingPptx, setExportingPptx] = useState(false);
  const [presenting, setPresenting] = useState(false);

  const load = useCallback(async () => {
    const res = await api.listSlides();
    setDecks(res.decks);
    if (!activeDeck && res.decks.length > 0) {
      setActiveDeck(res.decks[0]);
      setSelectedTheme(resolveSlideTheme(res.decks[0].theme).id);
    }
  }, [activeDeck]);

  useEffect(() => {
    void load();
  }, [load]);

  // Keyboard navigation in fullscreen presenter mode
  useEffect(() => {
    if (!presenting || !activeDeck) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(activeDeck.slides.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Escape') {
        setPresenting(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presenting, activeDeck]);

  const activeTheme = resolveSlideTheme(activeDeck?.theme ?? selectedTheme);

  const generate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || generating) return;
    setGenerating(true);
    try {
      const res = await api.generateSlides(topic.trim(), count, selectedTheme);
      setDecks((prev) => [res.deck, ...prev]);
      setActiveDeck(res.deck);
      setActiveIdx(0);
      setTopic('');
      onToast(`Generated ${res.deck.slides.length} varied slides`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Generation failed', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const updateSlide = (patch: Partial<SlideItem>) => {
    if (!activeDeck) return;
    const slides = activeDeck.slides.map((s, i) => (i === activeIdx ? { ...s, ...patch } : s));
    setActiveDeck({ ...activeDeck, slides });
  };

  const changeTheme = (themeId: SlideThemeId) => {
    setSelectedTheme(themeId);
    if (activeDeck) {
      setActiveDeck({ ...activeDeck, theme: themeId });
    }
  };

  const addSlide = () => {
    if (!activeDeck) return;
    const newSlide: SlideItem = {
      id: `s-${Date.now()}`,
      title: 'New Slide',
      subtitle: 'Add a focused takeaway',
      layout: 'bullets',
      bullets: ['Key point one', 'Key point two'],
      speakerNotes: '',
    };
    const nextSlides = [...activeDeck.slides];
    nextSlides.splice(activeIdx + 1, 0, newSlide);
    setActiveDeck({ ...activeDeck, slides: nextSlides });
    setActiveIdx(activeIdx + 1);
  };

  const duplicateSlide = () => {
    if (!activeDeck || !currentSlide) return;
    const clone: SlideItem = {
      ...JSON.parse(JSON.stringify(currentSlide)),
      id: `s-${Date.now()}-copy`,
      title: `${currentSlide.title} (Copy)`,
    };
    const nextSlides = [...activeDeck.slides];
    nextSlides.splice(activeIdx + 1, 0, clone);
    setActiveDeck({ ...activeDeck, slides: nextSlides });
    setActiveIdx(activeIdx + 1);
    onToast('Slide duplicated', 'info');
  };

  const moveSlide = (dir: -1 | 1) => {
    if (!activeDeck) return;
    const target = activeIdx + dir;
    if (target < 0 || target >= activeDeck.slides.length) return;
    const nextSlides = [...activeDeck.slides];
    const [moved] = nextSlides.splice(activeIdx, 1);
    nextSlides.splice(target, 0, moved);
    setActiveDeck({ ...activeDeck, slides: nextSlides });
    setActiveIdx(target);
  };

  const deleteCurrentSlide = () => {
    if (!activeDeck || activeDeck.slides.length <= 1) return;
    const nextSlides = activeDeck.slides.filter((_, i) => i !== activeIdx);
    setActiveDeck({ ...activeDeck, slides: nextSlides });
    setActiveIdx(Math.max(0, activeIdx - 1));
  };

  const runSlideAction = async (action: 'concise' | 'diagram' | 'notes') => {
    if (!activeDeck || !currentSlide || aiBusy) return;
    setAiBusy(action);
    try {
      const res = await api.slideAction({
        deckTitle: activeDeck.title,
        slide: currentSlide,
        action,
      });
      updateSlide(res.slide);
      onToast(
        action === 'concise'
          ? 'Rewritten concisely'
          : action === 'diagram'
            ? 'Mermaid diagram generated'
            : 'Speaker notes added',
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI action failed', 'error');
    } finally {
      setAiBusy(null);
    }
  };

  const saveDeck = async () => {
    if (!activeDeck) return;
    await api.saveSlides(activeDeck.id, {
      title: activeDeck.title,
      theme: activeDeck.theme,
      slides: activeDeck.slides,
    });
    onToast('Deck saved', 'success');
    void load();
  };

  const exportHtml = async () => {
    if (!activeDeck) return;
    const html = exportDeckToHtml(activeDeck);
    const name = `${activeDeck.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'sakura-deck'}.html`;
    if (window.sakura?.saveFile) {
      const saved = await window.sakura.saveFile({
        defaultName: name,
        content: html,
        filters: [{ name: 'HTML Presentation', extensions: ['html'] }],
      });
      if (saved) onToast(`Exported HTML to ${saved}`, 'success');
    } else {
      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      onToast('Downloaded HTML deck', 'success');
    }
  };

  const exportPptx = async () => {
    if (!activeDeck || exportingPptx) return;
    setExportingPptx(true);
    try {
      await exportDeckToPptx(activeDeck);
      onToast('Exported PowerPoint (.pptx)', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PPTX export failed', 'error');
    } finally {
      setExportingPptx(false);
    }
  };

  const exportPdf = () => {
    if (!activeDeck) return;
    onToast('Opening Print-to-PDF (choose Landscape & Save as PDF)', 'info');
    setTimeout(() => window.print(), 120);
  };

  const currentSlide = activeDeck?.slides[activeIdx];
  const currentLayout: SlideLayout = currentSlide?.layout ?? (activeIdx === 0 ? 'hero' : 'bullets');

  return (
    <div className="flex h-full min-h-0">
      {/* Left Deck Sidebar */}
      <aside className="w-64 shrink-0 border-r border-white/[0.06] bg-black/20 flex flex-col min-h-0">
        <form onSubmit={generate} className="p-3 border-b border-white/[0.06] space-y-2">
          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Presentation className="w-3.5 h-3.5 accent-text" /> Slide Studio
          </div>
          <input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Deck topic…"
            className="w-full h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-white outline-none focus:border-pink-400/40"
          />
          <div className="flex items-center gap-1.5">
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="h-8 px-2 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-slate-300 outline-none"
            >
              {[4, 5, 6, 8, 10].map((n) => (
                <option key={n} value={n} className="bg-[#0e1019]">
                  {n} slides
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={generating || !topic.trim()}
              className="flex-1 h-8 rounded-lg accent-bg text-white text-xs font-medium flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="w-3 h-3" /> {generating ? 'Building…' : 'Generate'}
            </button>
          </div>
        </form>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {decks.map((d) => (
            <div
              key={d.id}
              onClick={() => {
                setActiveDeck(d);
                setSelectedTheme(resolveSlideTheme(d.theme).id);
                setActiveIdx(0);
              }}
              className={`group flex items-center justify-between px-2.5 py-2 rounded-xl cursor-pointer text-xs ${
                activeDeck?.id === d.id
                  ? 'bg-white/[0.09] text-white border border-white/[0.08]'
                  : 'text-slate-400 hover:bg-white/[0.04]'
              }`}
            >
              <div className="min-w-0">
                <div className="truncate">{d.title}</div>
                <div className="text-xs font-mono text-slate-400">{d.slides.length} slides</div>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  void api.deleteSlides(d.id).then(() => {
                    setDecks((prev) => prev.filter((x) => x.id !== d.id));
                    if (activeDeck?.id === d.id) setActiveDeck(null);
                  });
                }}
                className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* Main Studio Workspace */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 p-6 overflow-y-auto">
        {activeDeck && currentSlide ? (
          <div className="max-w-5xl w-full mx-auto space-y-4">
            {/* Header Toolbar: Title, Theme Switcher, Exports */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <h2 className="text-lg font-semibold text-white truncate">{activeDeck.title}</h2>
                <select
                  value={activeTheme.id}
                  onChange={(e) => changeTheme(e.target.value as SlideThemeId)}
                  className="h-7 px-2 rounded-lg bg-white/[0.06] border border-white/[0.09] text-xs text-slate-200 outline-none cursor-pointer"
                  title="Slide theme" aria-label="Slide theme"
                >
                  {Object.values(SLIDE_THEMES).map((t) => (
                    <option key={t.id} value={t.id} className="bg-[#0e1019]">
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => void saveDeck()}
                  className="h-8 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> Save
                </button>
                <button
                  onClick={() => void exportPptx()}
                  disabled={exportingPptx}
                  className="h-8 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs text-white flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5 text-sky-300" /> {exportingPptx ? 'Exporting…' : 'Export PPTX'}
                </button>
                <button
                  onClick={exportPdf}
                  className="h-8 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-300" /> Export PDF
                </button>
                <button
                  onClick={() => void exportHtml()}
                  className="h-8 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> HTML
                </button>
                <button
                  onClick={() => setPresenting(true)}
                  className="h-8 px-3 rounded-lg accent-bg text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" /> Present
                </button>
              </div>
            </div>

            {/* Live Slide Canvas Preview */}
            <SlideCanvas
              slide={currentSlide}
              index={activeIdx}
              total={activeDeck.slides.length}
              theme={activeTheme}
            />

            {/* Filmstrip Navigation */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {activeDeck.slides.map((s, i) => (
                <button
                  key={s.id}
                  onClick={() => setActiveIdx(i)}
                  className={`shrink-0 w-36 p-2 rounded-xl text-left border transition cursor-pointer ${
                    i === activeIdx
                      ? 'bg-pink-500/15 border-pink-400/40 text-white'
                      : 'bg-white/[0.03] border-white/[0.06] text-slate-400 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-mono opacity-65">
                    <span>#{i + 1}</span>
                    <span className="uppercase">{s.layout ?? (i === 0 ? 'hero' : 'bullets')}</span>
                  </div>
                  <div className="text-xs truncate mt-0.5">{s.title}</div>
                </button>
              ))}
              <button
                onClick={addSlide}
                className="shrink-0 h-[52px] px-3 rounded-xl border border-dashed border-white/15 hover:border-pink-400/40 text-xs text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
                title="Add slide" aria-label="Add slide"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>

            {/* Slide Inline Editor + AI Quick Actions */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">Layout:</span>
                  <select
                    value={currentLayout}
                    onChange={(e) => {
                      const next = e.target.value as SlideLayout;
                      const patch: Partial<SlideItem> = { layout: next };
                      if (next === 'stats' && !currentSlide.stats?.length) {
                        patch.stats = [
                          { label: 'Metric A', value: '42%' },
                          { label: 'Metric B', value: '3.2x' },
                          { label: 'Metric C', value: '< 10ms' },
                        ];
                      } else if (next === 'timeline' && !currentSlide.steps?.length) {
                        patch.steps = [
                          { title: 'Step 1', detail: 'Discovery & scope' },
                          { title: 'Step 2', detail: 'Design & build' },
                          { title: 'Step 3', detail: 'Verify & launch' },
                        ];
                      } else if (next === 'two-column' && !currentSlide.leftColumn?.length) {
                        patch.leftColumn = currentSlide.bullets.slice(0, Math.ceil(currentSlide.bullets.length / 2));
                        patch.rightColumn = currentSlide.bullets.slice(Math.ceil(currentSlide.bullets.length / 2));
                      } else if (next === 'chart' && !currentSlide.chartData) {
                        patch.chartData = {
                          type: 'bar',
                          title: 'Key Trend',
                          labels: ['Q1', 'Q2', 'Q3', 'Q4'],
                          series: [{ name: 'Metric', values: [25, 48, 72, 95] }],
                        };
                      } else if (next === 'table' && !currentSlide.tableData) {
                        patch.tableData = {
                          headers: ['Criteria', 'Option A', 'Option B'],
                          rows: [
                            ['Speed', 'Moderate', 'Fast'],
                            ['Effort', 'High', 'Low'],
                            ['Reliability', 'Good', 'Excellent'],
                          ],
                        };
                      } else if (next === 'diagram' && !currentSlide.mermaidCode) {
                        patch.mermaidCode = `flowchart LR\n  A["${currentSlide.title.replace(/"/g, "'")}"] --> B["Process"]\n  B --> C["Result"]`;
                      }
                      updateSlide(patch);
                    }}
                    className="h-7 px-2 rounded-lg bg-white/[0.06] border border-white/[0.09] text-xs text-white outline-none cursor-pointer"
                  >
                    {LAYOUT_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className="bg-[#0e1019]">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={addSlide}
                    className="h-7 px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                    title="Add new slide after current" aria-label="Add new slide after current"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                  <button
                    onClick={duplicateSlide}
                    className="h-7 px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                    title="Duplicate slide" aria-label="Duplicate slide"
                  >
                    <Copy className="w-3 h-3" /> Duplicate
                  </button>
                  <button
                    onClick={() => moveSlide(-1)}
                    disabled={activeIdx === 0}
                    className="h-7 w-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                    title="Move slide left" aria-label="Move slide left"
                  >
                    <ArrowLeft className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => moveSlide(1)}
                    disabled={activeIdx >= activeDeck.slides.length - 1}
                    className="h-7 w-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                    title="Move slide right" aria-label="Move slide right"
                  >
                    <ArrowRight className="w-3 h-3" />
                  </button>
                  {activeDeck.slides.length > 1 && (
                    <button
                      onClick={deleteCurrentSlide}
                      className="h-7 px-2 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 text-xs text-slate-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                      title="Delete slide" aria-label="Delete slide"
                    >
                      <Trash2 className="w-3 h-3" /> Delete
                    </button>
                  )}
                </div>

                {/* Per-Slide AI Actions */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => void runSlideAction('concise')}
                    disabled={Boolean(aiBusy)}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-pink-500/20 border border-white/[0.08] hover:border-pink-400/35 text-xs text-slate-200 flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3 accent-text" />
                    {aiBusy === 'concise' ? 'Rewriting…' : 'Rewrite Concise'}
                  </button>
                  <button
                    onClick={() => void runSlideAction('diagram')}
                    disabled={Boolean(aiBusy)}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-sky-500/20 border border-white/[0.08] hover:border-sky-400/35 text-xs text-slate-200 flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                  >
                    <GitBranch className="w-3 h-3 text-sky-300" />
                    {aiBusy === 'diagram' ? 'Drawing…' : 'Generate Diagram'}
                  </button>
                  <button
                    onClick={() => void runSlideAction('notes')}
                    disabled={Boolean(aiBusy)}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-emerald-500/20 border border-white/[0.08] hover:border-emerald-400/35 text-xs text-slate-200 flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                  >
                    <MessageSquareText className="w-3 h-3 text-emerald-300" />
                    {aiBusy === 'notes' ? 'Writing…' : 'Add Speaker Notes'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={currentSlide.title}
                  onChange={(e) => updateSlide({ title: e.target.value })}
                  placeholder="Slide title"
                  className="h-9 px-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs text-white outline-none"
                />
                <input
                  value={currentSlide.subtitle}
                  onChange={(e) => updateSlide({ subtitle: e.target.value })}
                  placeholder="Subtitle"
                  className="h-9 px-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs text-white outline-none"
                />
              </div>

              {/* Conditional structured editors */}
              {currentLayout === 'two-column' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-mono text-slate-400 block mb-1">Left Column (one per line)</label>
                    <textarea
                      rows={4}
                      value={(currentSlide.leftColumn ?? []).join('\n')}
                      onChange={(e) => updateSlide({ leftColumn: e.target.value.split('\n').filter(Boolean) })}
                      className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 text-xs text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-mono text-slate-400 block mb-1">Right Column (one per line)</label>
                    <textarea
                      rows={4}
                      value={(currentSlide.rightColumn ?? []).join('\n')}
                      onChange={(e) => updateSlide({ rightColumn: e.target.value.split('\n').filter(Boolean) })}
                      className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 text-xs text-white outline-none"
                    />
                  </div>
                </div>
              )}

              {currentLayout === 'stats' && (
                <div>
                  <label className="text-xs font-mono text-slate-400 block mb-1">
                    Stats (one per line: VALUE | Label)
                  </label>
                  <textarea
                    rows={4}
                    value={(currentSlide.stats ?? []).map((st) => `${st.value} | ${st.label}`).join('\n')}
                    onChange={(e) =>
                      updateSlide({
                        stats: e.target.value
                          .split('\n')
                          .map((line) => {
                            const [val, ...rest] = line.split('|');
                            return { value: (val ?? '').trim(), label: rest.join('|').trim() };
                          })
                          .filter((x) => x.value || x.label),
                      })
                    }
                    className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 font-mono text-xs text-white outline-none"
                  />
                </div>
              )}

              {currentLayout === 'timeline' && (
                <div>
                  <label className="text-xs font-mono text-slate-400 block mb-1">
                    Timeline Steps (one per line: Phase Title | Detail)
                  </label>
                  <textarea
                    rows={4}
                    value={(currentSlide.steps ?? []).map((st) => `${st.title} | ${st.detail}`).join('\n')}
                    onChange={(e) =>
                      updateSlide({
                        steps: e.target.value
                          .split('\n')
                          .map((line) => {
                            const [title, ...rest] = line.split('|');
                            return { title: (title ?? '').trim(), detail: rest.join('|').trim() };
                          })
                          .filter((x) => x.title),
                      })
                    }
                    className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 text-xs text-white outline-none"
                  />
                </div>
              )}

              {currentLayout === 'chart' && (
                <div className="space-y-2 rounded-xl bg-white/[0.025] border border-white/[0.06] p-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select
                      value={currentSlide.chartData?.type ?? 'bar'}
                      onChange={(e) =>
                        updateSlide({
                          chartData: {
                            labels: currentSlide.chartData?.labels ?? ['Q1', 'Q2', 'Q3', 'Q4'],
                            series: currentSlide.chartData?.series ?? [{ name: 'Metric', values: [25, 48, 72, 95] }],
                            title: currentSlide.chartData?.title,
                            type: e.target.value as SlideChartType,
                          },
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-white outline-none"
                    >
                      <option value="bar" className="bg-[#0e1019]">Bar Chart</option>
                      <option value="line" className="bg-[#0e1019]">Line Chart</option>
                      <option value="pie" className="bg-[#0e1019]">Pie Chart</option>
                      <option value="doughnut" className="bg-[#0e1019]">Doughnut Chart</option>
                    </select>
                    <input
                      value={currentSlide.chartData?.title ?? ''}
                      onChange={(e) =>
                        updateSlide({
                          chartData: {
                            type: currentSlide.chartData?.type ?? 'bar',
                            labels: currentSlide.chartData?.labels ?? ['Q1', 'Q2', 'Q3', 'Q4'],
                            series: currentSlide.chartData?.series ?? [{ name: 'Metric', values: [25, 48, 72, 95] }],
                            title: e.target.value,
                          },
                        })
                      }
                      placeholder="Chart title…"
                      className="h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-xs text-white outline-none"
                    />
                    <input
                      value={(currentSlide.chartData?.labels ?? []).join(', ')}
                      onChange={(e) => {
                        const labels = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
                        updateSlide({
                          chartData: {
                            type: currentSlide.chartData?.type ?? 'bar',
                            title: currentSlide.chartData?.title,
                            labels,
                            series: currentSlide.chartData?.series ?? [{ name: 'Metric', values: labels.map(() => 10) }],
                          },
                        });
                      }}
                      placeholder="Labels (comma-separated)"
                      className="h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.08] font-mono text-xs text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-mono text-slate-400 block mb-1">
                      Series (one per line: Series Name | 10, 25, 40, 65)
                    </label>
                    <textarea
                      rows={3}
                      value={(currentSlide.chartData?.series ?? [])
                        .map((sr) => `${sr.name} | ${sr.values.join(', ')}`)
                        .join('\n')}
                      onChange={(e) => {
                        const series = e.target.value
                          .split('\n')
                          .map((line) => {
                            const [namePart, valsPart] = line.split('|');
                            const vals = (valsPart ?? '')
                              .split(',')
                              .map((v) => Number(v.trim()))
                              .filter((n) => Number.isFinite(n));
                            return { name: (namePart ?? '').trim(), values: vals };
                          })
                          .filter((sr) => sr.name && sr.values.length > 0);
                        updateSlide({
                          chartData: {
                            type: currentSlide.chartData?.type ?? 'bar',
                            title: currentSlide.chartData?.title,
                            labels: currentSlide.chartData?.labels ?? ['Q1', 'Q2', 'Q3', 'Q4'],
                            series,
                          },
                        });
                      }}
                      className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 font-mono text-xs text-white outline-none"
                    />
                  </div>
                </div>
              )}

              {currentLayout === 'table' && (
                <div className="space-y-2 rounded-xl bg-white/[0.025] border border-white/[0.06] p-3">
                  <div>
                    <label className="text-xs font-mono text-slate-400 block mb-1">
                      Headers (comma-separated)
                    </label>
                    <input
                      value={(currentSlide.tableData?.headers ?? []).join(', ')}
                      onChange={(e) =>
                        updateSlide({
                          tableData: {
                            headers: e.target.value.split(',').map((h) => h.trim()).filter(Boolean),
                            rows: currentSlide.tableData?.rows ?? [],
                          },
                        })
                      }
                      className="w-full h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.08] font-mono text-xs text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-mono text-slate-400 block mb-1">
                      Rows (one per line, cells separated by |)
                    </label>
                    <textarea
                      rows={4}
                      value={(currentSlide.tableData?.rows ?? []).map((r) => r.join(' | ')).join('\n')}
                      onChange={(e) =>
                        updateSlide({
                          tableData: {
                            headers: currentSlide.tableData?.headers ?? ['Col A', 'Col B'],
                            rows: e.target.value
                              .split('\n')
                              .map((line) => line.split('|').map((c) => c.trim()))
                              .filter((r) => r.some(Boolean)),
                          },
                        })
                      }
                      className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 font-mono text-xs text-white outline-none"
                    />
                  </div>
                </div>
              )}

              {currentLayout === 'diagram' && (
                <div>
                  <label className="text-xs font-mono text-sky-300 block mb-1">
                    Mermaid Diagram Code (live preview above)
                  </label>
                  <textarea
                    rows={5}
                    value={currentSlide.mermaidCode ?? ''}
                    onChange={(e) => updateSlide({ mermaidCode: e.target.value })}
                    placeholder={`flowchart LR\n  A["Input"] --> B["Process"] --> C["Output"]`}
                    className="w-full rounded-xl bg-black/35 border border-sky-400/25 p-3 font-mono text-xs text-sky-100 outline-none"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-mono text-slate-400 block mb-1">
                  {currentLayout === 'hero' ? 'Highlight Chips' : currentLayout === 'bullets' ? 'Bullets' : 'Optional Takeaway Bullets'} (one per line)
                </label>
                <textarea
                  rows={currentLayout === 'bullets' ? 4 : 2}
                  value={currentSlide.bullets.join('\n')}
                  onChange={(e) => updateSlide({ bullets: e.target.value.split('\n').filter(Boolean) })}
                  placeholder="One point per line…"
                  className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 text-xs text-white outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-mono text-slate-400 block mb-1">Speaker Notes</label>
                <textarea
                  rows={2}
                  value={currentSlide.speakerNotes}
                  onChange={(e) => updateSlide({ speakerNotes: e.target.value })}
                  placeholder="Presenter talking points…"
                  className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 text-xs text-slate-300 outline-none"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 gap-2">
            <Presentation className="w-10 h-10 opacity-40" />
            <p className="text-sm">Generate a varied, diagram-ready slide deck from any topic on the left.</p>
          </div>
        )}
      </div>

      {/* Fullscreen Presenter Overlay (honors active theme) */}
      {presenting && activeDeck && currentSlide && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center p-10"
          style={{ background: activeTheme.bg }}
        >
          <button
            onClick={() => setPresenting(false)}
            className="absolute top-6 right-6 p-2 rounded-full cursor-pointer transition"
            style={{
              background: activeTheme.cardBg,
              border: `1px solid ${activeTheme.border}`,
              color: activeTheme.heading,
            }}
          >
            <X className="w-5 h-5" />
          </button>
          <SlideCanvas
            slide={currentSlide}
            index={activeIdx}
            total={activeDeck.slides.length}
            theme={activeTheme}
            fullscreen
          />
          <div className="absolute bottom-7 flex items-center gap-3">
            <button
              onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
              className="h-10 px-4 rounded-full flex items-center gap-1 cursor-pointer text-sm"
              style={{
                background: activeTheme.cardBg,
                border: `1px solid ${activeTheme.border}`,
                color: activeTheme.heading,
              }}
            >
              <ChevronLeft className="w-4 h-4" /> Prev
            </button>
            <button
              onClick={() => setActiveIdx((i) => Math.min(activeDeck.slides.length - 1, i + 1))}
              className="h-10 px-5 rounded-full flex items-center gap-1 cursor-pointer text-sm font-medium"
              style={{
                background: activeTheme.accent,
                color: activeTheme.isLight ? '#ffffff' : '#090b13',
              }}
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Hidden Print-to-PDF Container (one slide per landscape page) */}
      {activeDeck && (
        <div className="sakura-print-deck">
          {activeDeck.slides.map((s, i) => (
            <div key={s.id} className="sakura-print-page">
              <SlideCanvas
                slide={s}
                index={i}
                total={activeDeck.slides.length}
                theme={activeTheme}
                printable
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
