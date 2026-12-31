import React, { useMemo } from 'react';
import type { MemoryGraphData } from '../types';

const CATEGORY_COLORS: Record<string, string> = {
  fact: '#38bdf8',
  preference: '#f472b6',
  note: '#a78bfa',
  task: '#fbbf24',
  conversation: '#34d399',
  system: '#fb7185',
};

interface Props {
  graph: MemoryGraphData | null;
  onSelectNode?: (id: string) => void;
}

export const MemoryGraph: React.FC<Props> = ({ graph, onSelectNode }) => {
  const layout = useMemo(() => {
    if (!graph || graph.nodes.length === 0) return { nodes: [], edges: [] };
    const cx = 360;
    const cy = 200;
    const count = graph.nodes.length;
    const pos = new Map<string, { x: number; y: number }>();

    const placed = graph.nodes.map((n, i) => {
      const ring = n.pinned ? 0.35 : 0.62 + (i % 3) * 0.16;
      const angle = (i / Math.max(1, count)) * Math.PI * 2 - Math.PI / 2;
      const x = cx + Math.cos(angle) * 265 * ring;
      const y = cy + Math.sin(angle) * 155 * ring;
      pos.set(n.id, { x, y });
      return { ...n, x, y };
    });

    const edges = graph.edges
      .map((e) => {
        const a = pos.get(e.source);
        const b = pos.get(e.target);
        if (!a || !b) return null;
        return { ...e, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
      })
      .filter(Boolean) as Array<{ source: string; target: string; label: string; x1: number; y1: number; x2: number; y2: number }>;

    return { nodes: placed, edges };
  }, [graph]);

  if (!graph || layout.nodes.length === 0) {
    return (
      <div className="h-[360px] flex items-center justify-center rounded-2xl border border-white/[0.06] bg-white/[0.02] text-sm text-slate-400">
        Add more memories or sync your Vault to visualize your local brain constellation.
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#0b0d17]/90 overflow-hidden relative">
      <div className="absolute top-3 left-4 flex flex-wrap gap-3 text-[11px] text-slate-400 z-10">
        {Object.entries(CATEGORY_COLORS).map(([cat, color]) => (
          <span key={cat} className="flex items-center gap-1.5 capitalize">
            <span className="w-2 h-2 rounded-full" style={{ background: color }} />
            {cat}
          </span>
        ))}
      </div>
      <svg viewBox="0 0 720 400" className="w-full h-[380px]">
        <defs>
          <radialGradient id="brainCenter" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(244,114,182,0.16)" />
            <stop offset="100%" stopColor="rgba(244,114,182,0)" />
          </radialGradient>
        </defs>
        <circle cx="360" cy="200" r="180" fill="url(#brainCenter)" />
        {layout.edges.map((e, i) => (
          <line
            key={i}
            x1={e.x1}
            y1={e.y1}
            x2={e.x2}
            y2={e.y2}
            stroke="rgba(244,114,182,0.22)"
            strokeWidth="1.2"
          />
        ))}
        {layout.nodes.map((n) => {
          const color = CATEGORY_COLORS[n.category] ?? '#94a3b8';
          const r = 6 + n.importance * 9;
          return (
            <g
              key={n.id}
              onClick={() => onSelectNode?.(n.id)}
              className="cursor-pointer group"
            >
              <circle cx={n.x} cy={n.y} r={r + 6} fill={color} fillOpacity={0.12} />
              <circle
                cx={n.x}
                cy={n.y}
                r={r}
                fill={color}
                fillOpacity={0.85}
                stroke="#ffffff"
                strokeOpacity={n.pinned ? 0.9 : 0.3}
                strokeWidth={n.pinned ? 2 : 1}
              />
              <text
                x={n.x}
                y={n.y + r + 14}
                textAnchor="middle"
                className="fill-slate-300 text-[10px] pointer-events-none select-none"
              >
                {n.label.length > 20 ? `${n.label.slice(0, 18)}…` : n.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
