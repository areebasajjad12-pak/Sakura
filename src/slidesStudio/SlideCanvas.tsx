import React from 'react';
import type { SlideChartData, SlideItem } from '../types';
import type { SlideThemeSpec } from './themes';
import { MermaidDiagram } from './MermaidDiagram';

interface Props {
  slide: SlideItem;
  index: number;
  total: number;
  theme: SlideThemeSpec;
  fullscreen?: boolean;
  printable?: boolean;
}

function getChartPalette(theme: SlideThemeSpec): string[] {
  if (theme.id === 'minimal-light') {
    return ['#18181b', '#52525b', '#71717a', '#a1a1aa'];
  }
  if (theme.id === 'ocean-slate') {
    return ['#38bdf8', '#818cf8', '#2dd4bf', '#f59e0b'];
  }
  return ['#f472b6', '#38bdf8', '#a78bfa', '#34d399'];
}

const ChartSvg: React.FC<{ data: SlideChartData; theme: SlideThemeSpec }> = ({ data, theme }) => {
  const palette = getChartPalette(theme);
  const labels = data.labels.length ? data.labels : ['A', 'B', 'C'];
  const series = data.series.length ? data.series : [{ name: 'Value', values: [10, 20, 30] }];
  const allVals = series.flatMap((s) => s.values);
  const maxVal = Math.max(1, ...allVals);

  if (data.type === 'pie' || data.type === 'doughnut') {
    const vals = series[0].values.map((v) => Math.max(0, v));
    const sum = vals.reduce((a, b) => a + b, 0) || 1;
    let angle = -Math.PI / 2;
    const cx = 130;
    const cy = 110;
    const r = 82;
    const innerR = data.type === 'doughnut' ? 44 : 0;

    return (
      <div className="flex flex-col sm:flex-row items-center justify-center gap-6">
        <svg viewBox="0 0 260 220" className="w-[240px] h-[200px] shrink-0">
          {vals.map((v, i) => {
            const slice = (v / sum) * Math.PI * 2;
            const x1 = cx + Math.cos(angle) * r;
            const y1 = cy + Math.sin(angle) * r;
            const x2 = cx + Math.cos(angle + slice) * r;
            const y2 = cy + Math.sin(angle + slice) * r;
            const ix1 = cx + Math.cos(angle + slice) * innerR;
            const iy1 = cy + Math.sin(angle + slice) * innerR;
            const ix2 = cx + Math.cos(angle) * innerR;
            const iy2 = cy + Math.sin(angle) * innerR;
            const large = slice > Math.PI ? 1 : 0;
            const d =
              innerR > 0
                ? `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerR} ${innerR} 0 ${large} 0 ${ix2} ${iy2} Z`
                : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
            angle += slice;
            return (
              <path
                key={i}
                d={d}
                fill={palette[i % palette.length]}
                stroke={theme.isLight ? '#ffffff' : '#090b13'}
                strokeWidth="2"
              />
            );
          })}
        </svg>
        <div className="grid grid-cols-1 gap-2 text-xs">
          {labels.map((lbl, i) => (
            <div key={i} className="flex items-center gap-2.5">
              <span
                className="w-3 h-3 rounded-sm shrink-0"
                style={{ background: palette[i % palette.length] }}
              />
              <span style={{ color: theme.text }}>{lbl}</span>
              <span className="font-mono ml-auto pl-3" style={{ color: theme.muted }}>
                {vals[i] ?? 0} ({Math.round(((vals[i] ?? 0) / sum) * 100)}%)
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const w = 560;
  const h = 210;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  return (
    <div className="space-y-2">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full max-h-[215px]">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke={theme.border} strokeWidth="1" />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fontFamily="monospace"
                fill={theme.muted}
              >
                {Math.round(maxVal * t)}
              </text>
            </g>
          );
        })}

        {data.type === 'line'
          ? series.map((s, si) => {
              const color = palette[si % palette.length];
              const pts = labels.map((_, li) => {
                const x = padL + (labels.length === 1 ? plotW / 2 : (li / (labels.length - 1)) * plotW);
                const y = padT + plotH * (1 - (s.values[li] ?? 0) / maxVal);
                return { x, y, v: s.values[li] ?? 0 };
              });
              const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
              return (
                <g key={si}>
                  <path d={pathD} fill="none" stroke={color} strokeWidth="2.8" strokeLinejoin="round" />
                  {pts.map((p, i) => (
                    <circle key={i} cx={p.x} cy={p.y} r="4" fill={color} stroke={theme.bg} strokeWidth="1.5" />
                  ))}
                </g>
              );
            })
          : labels.map((_, li) => {
              const groupW = plotW / labels.length;
              const innerW = groupW * 0.72;
              const barW = Math.max(8, innerW / series.length - 4);
              const startX = padL + li * groupW + (groupW - innerW) / 2;
              return (
                <g key={li}>
                  {series.map((s, si) => {
                    const val = Math.max(0, s.values[li] ?? 0);
                    const bh = (val / maxVal) * plotH;
                    const x = startX + si * (barW + 4);
                    const y = padT + plotH - bh;
                    return (
                      <rect
                        key={si}
                        x={x}
                        y={y}
                        width={barW}
                        height={Math.max(2, bh)}
                        rx="4"
                        fill={palette[si % palette.length]}
                      />
                    );
                  })}
                </g>
              );
            })}

        {labels.map((lbl, li) => {
          const x =
            data.type === 'line'
              ? padL + (labels.length === 1 ? plotW / 2 : (li / (labels.length - 1)) * plotW)
              : padL + li * (plotW / labels.length) + plotW / labels.length / 2;
          return (
            <text
              key={li}
              x={x}
              y={h - 10}
              textAnchor="middle"
              fontSize="11"
              fill={theme.muted}
            >
              {lbl.slice(0, 12)}
            </text>
          );
        })}
      </svg>

      {series.length > 0 && (
        <div className="flex flex-wrap justify-center gap-4 text-[11px]" style={{ color: theme.muted }}>
          {series.map((s, si) => (
            <span key={si} className="flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm"
                style={{ background: palette[si % palette.length] }}
              />
              {s.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export const SlideCanvas: React.FC<Props> = ({
  slide,
  index,
  total,
  theme,
  fullscreen = false,
  printable = false,
}) => {
  const layout = slide.layout ?? (index === 0 ? 'hero' : 'bullets');
  const pad = fullscreen ? 'p-12 md:p-16' : printable ? 'p-12' : 'p-8';
  const titleSize =
    layout === 'hero'
      ? fullscreen ? 'text-5xl md:text-6xl' : 'text-3xl md:text-4xl'
      : fullscreen ? 'text-4xl' : 'text-2xl md:text-[26px]';

  const leftItems = slide.leftColumn ?? [];
  const rightItems = slide.rightColumn ?? [];
  const stats = slide.stats ?? [];
  const steps = slide.steps ?? [];

  return (
    <div
      className={`relative rounded-3xl overflow-hidden flex flex-col justify-center ${pad} ${
        fullscreen ? 'w-full max-w-5xl min-h-[540px]' : printable ? 'w-full h-full rounded-none' : 'min-h-[360px]'
      }`}
      style={{
        background: theme.surface,
        border: printable ? 'none' : `1px solid ${theme.border}`,
        color: theme.text,
      }}
    >
      {!theme.isLight && (
        <div
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full blur-3xl pointer-events-none"
          style={{ background: theme.glow }}
        />
      )}

      {/* Top metadata bar */}
      <div className="flex items-center justify-between mb-3 relative z-10">
        <span
          className="text-[10.5px] font-mono uppercase tracking-[0.16em] px-2 py-0.5 rounded-full"
          style={{
            background: theme.accentSoft,
            border: `1px solid ${theme.accentBorder}`,
            color: theme.isLight ? theme.heading : theme.accent,
          }}
        >
          {layout}
        </span>
        <span className="text-[11px] font-mono" style={{ color: theme.muted }}>
          {index + 1} / {total}
        </span>
      </div>

      {/* Title & subtitle */}
      <div className={`relative z-10 ${layout === 'hero' ? 'text-center my-auto py-4' : 'mb-5'}`}>
        <h3
          className={`${titleSize} font-semibold tracking-tight leading-tight`}
          style={{ color: theme.heading }}
        >
          {slide.title}
        </h3>
        {slide.subtitle && (
          <p
            className={`${fullscreen ? 'text-lg' : 'text-sm'} mt-2 max-w-2xl ${layout === 'hero' ? 'mx-auto' : ''}`}
            style={{ color: theme.muted }}
          >
            {slide.subtitle}
          </p>
        )}

        {layout === 'hero' && slide.bullets.length > 0 && (
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            {slide.bullets.slice(0, 4).map((b, i) => (
              <span
                key={i}
                className="px-3.5 py-1.5 rounded-full text-xs font-medium"
                style={{
                  background: theme.cardBg,
                  border: `1px solid ${theme.border}`,
                  color: theme.text,
                }}
              >
                {b}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* BULLETS */}
      {layout === 'bullets' && (
        <ul className={`relative z-10 space-y-2.5 ${fullscreen ? 'text-lg' : 'text-[13.5px]'}`}>
          {slide.bullets.map((b, i) => (
            <li key={i} className="flex items-start gap-3">
              <span className="mt-2 w-2 h-2 rounded-full shrink-0" style={{ background: theme.accent }} />
              <span className="leading-relaxed">{b}</span>
            </li>
          ))}
        </ul>
      )}

      {/* TWO-COLUMN */}
      {layout === 'two-column' && (
        <div className="relative z-10 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            className="rounded-2xl p-4 space-y-2"
            style={{ background: theme.cardBg, border: `1px solid ${theme.border}` }}
          >
            <div className="text-[10.5px] font-mono uppercase tracking-wider" style={{ color: theme.muted }}>
              Column A
            </div>
            <ul className={`space-y-2 ${fullscreen ? 'text-base' : 'text-xs'}`}>
              {(leftItems.length ? leftItems : slide.bullets.slice(0, Math.ceil(slide.bullets.length / 2))).map((item, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: theme.muted }} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div
            className="rounded-2xl p-4 space-y-2"
            style={{ background: theme.accentSoft, border: `1px solid ${theme.accentBorder}` }}
          >
            <div
              className="text-[10.5px] font-mono uppercase tracking-wider"
              style={{ color: theme.isLight ? theme.heading : theme.accent }}
            >
              Column B
            </div>
            <ul className={`space-y-2 ${fullscreen ? 'text-base' : 'text-xs'}`}>
              {(rightItems.length ? rightItems : slide.bullets.slice(Math.ceil(slide.bullets.length / 2))).map((item, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: theme.accent }} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* STATS */}
      {layout === 'stats' && (
        <div className="relative z-10 space-y-4">
          <div className={`grid gap-3 ${stats.length >= 4 ? 'grid-cols-2 md:grid-cols-4' : 'grid-cols-2 md:grid-cols-3'}`}>
            {stats.map((st, i) => (
              <div
                key={i}
                className="rounded-2xl p-4 flex flex-col justify-between"
                style={{ background: theme.cardBg, border: `1px solid ${theme.border}` }}
              >
                <div
                  className={`${fullscreen ? 'text-3xl' : 'text-2xl'} font-semibold tracking-tight`}
                  style={{ color: theme.isLight ? theme.heading : theme.accent }}
                >
                  {st.value}
                </div>
                <div className="text-[11px] mt-1.5" style={{ color: theme.muted }}>
                  {st.label}
                </div>
              </div>
            ))}
          </div>
          {slide.bullets.length > 0 && (
            <ul className={`space-y-1.5 pt-1 ${fullscreen ? 'text-base' : 'text-xs'}`} style={{ color: theme.muted }}>
              {slide.bullets.map((b, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: theme.accent }} />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* TIMELINE */}
      {layout === 'timeline' && (
        <div className={`relative z-10 grid grid-cols-1 gap-3 ${steps.length >= 5 ? 'md:grid-cols-5' : 'md:grid-cols-4'}`}>
          {steps.map((step, i) => (
            <div
              key={i}
              className="rounded-2xl p-3.5 relative flex flex-col"
              style={{ background: theme.cardBg, border: `1px solid ${theme.border}` }}
            >
              <div className="flex items-center gap-2 mb-2">
                <span
                  className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-mono font-semibold shrink-0"
                  style={{
                    background: theme.accent,
                    color: theme.isLight ? '#ffffff' : '#090b13',
                  }}
                >
                  {i + 1}
                </span>
                <div className="h-[1px] flex-1" style={{ background: theme.border }} />
              </div>
              <div className="text-xs font-semibold" style={{ color: theme.heading }}>
                {step.title}
              </div>
              {step.detail && (
                <p className="text-[11px] mt-1 leading-snug" style={{ color: theme.muted }}>
                  {step.detail}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* CHART */}
      {layout === 'chart' && (
        <div className="relative z-10 space-y-3">
          <div
            className="rounded-2xl p-4"
            style={{ background: theme.cardBg, border: `1px solid ${theme.border}` }}
          >
            {slide.chartData?.title && (
              <div className="text-xs font-semibold mb-2 text-center" style={{ color: theme.heading }}>
                {slide.chartData.title}
              </div>
            )}
            <ChartSvg
              data={
                slide.chartData ?? {
                  type: 'bar',
                  labels: ['Q1', 'Q2', 'Q3', 'Q4'],
                  series: [{ name: 'Metric', values: [20, 40, 65, 90] }],
                }
              }
              theme={theme}
            />
          </div>
          {slide.bullets.length > 0 && (
            <ul className={`flex flex-wrap gap-x-5 gap-y-1 ${fullscreen ? 'text-sm' : 'text-[11.5px]'}`} style={{ color: theme.muted }}>
              {slide.bullets.map((b, i) => (
                <li key={i} className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: theme.accent }} />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* TABLE */}
      {layout === 'table' && (
        <div className="relative z-10 space-y-3">
          <div className="rounded-2xl overflow-hidden" style={{ border: `1px solid ${theme.border}` }}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr style={{ background: theme.accentSoft }}>
                  {(slide.tableData?.headers ?? ['Column 1', 'Column 2']).map((h, i) => (
                    <th
                      key={i}
                      className={`px-4 py-2.5 font-semibold ${fullscreen ? 'text-sm' : 'text-xs'}`}
                      style={{ color: theme.heading, borderBottom: `1px solid ${theme.border}` }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(slide.tableData?.rows ?? [['—', '—']]).map((row, ri) => (
                  <tr
                    key={ri}
                    style={{
                      background: ri % 2 === 0 ? 'transparent' : theme.cardBg,
                    }}
                  >
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        className={`px-4 py-2.5 ${fullscreen ? 'text-sm' : 'text-xs'}`}
                        style={{
                          color: ci === 0 ? theme.heading : theme.text,
                          fontWeight: ci === 0 ? 500 : 400,
                          borderBottom: `1px solid ${theme.border}`,
                        }}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {slide.bullets.length > 0 && (
            <ul className={`space-y-1 ${fullscreen ? 'text-sm' : 'text-[11.5px]'}`} style={{ color: theme.muted }}>
              {slide.bullets.map((b, i) => (
                <li key={i} className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: theme.accent }} />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* DIAGRAM */}
      {layout === 'diagram' && (
        <div className="relative z-10 space-y-3">
          <div
            className="rounded-2xl p-4"
            style={{
              background: theme.isLight ? '#ffffff' : 'rgba(0,0,0,0.28)',
              border: `1px solid ${theme.border}`,
            }}
          >
            <MermaidDiagram
              code={slide.mermaidCode ?? ''}
              mermaidTheme={theme.mermaidTheme}
              isLight={theme.isLight}
            />
          </div>
          {slide.bullets.length > 0 && (
            <ul className={`flex flex-wrap gap-x-5 gap-y-1 ${fullscreen ? 'text-sm' : 'text-[11.5px]'}`} style={{ color: theme.muted }}>
              {slide.bullets.map((b, i) => (
                <li key={i} className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: theme.accent }} />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Subtle accent bar along bottom */}
      <div
        className="absolute inset-x-0 bottom-0 h-[3px]"
        style={{ background: theme.isLight ? '#18181b' : theme.accent, opacity: theme.isLight ? 0.85 : 0.7 }}
      />
    </div>
  );
};
