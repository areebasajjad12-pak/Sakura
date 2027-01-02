import type { SlideDeck, SlideItem } from '../types';
import { resolveSlideTheme, type SlideThemeSpec } from './themes';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Per-export CSP nonce so the deck's own inline scripts run, injected ones don't. */
function cspNonce(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function chartHtml(s: SlideItem, theme: SlideThemeSpec): string {
  const c = s.chartData;
  if (!c || !c.labels.length || !c.series.length) {
    return `<div class="diagram-box">No chart data configured.</div>`;
  }
  const colors = theme.id === 'minimal-light'
    ? ['#18181b', '#52525b', '#71717a', '#a1a1aa']
    : theme.id === 'ocean-slate'
      ? ['#38bdf8', '#818cf8', '#2dd4bf', '#f59e0b']
      : ['#f472b6', '#38bdf8', '#a78bfa', '#34d399'];

  const maxVal = Math.max(1, ...c.series.flatMap((sr) => sr.values));
  if (c.type === 'pie' || c.type === 'doughnut') {
    const vals = c.series[0].values.map((v) => Math.max(0, v));
    const sum = vals.reduce((a, b) => a + b, 0) || 1;
    let ang = -Math.PI / 2;
    const cx = 110;
    const cy = 110;
    const r = 82;
    const inner = c.type === 'doughnut' ? 42 : 0;
    const slices = vals
      .map((v, i) => {
        const sl = (v / sum) * Math.PI * 2;
        const x1 = cx + Math.cos(ang) * r;
        const y1 = cy + Math.sin(ang) * r;
        const x2 = cx + Math.cos(ang + sl) * r;
        const y2 = cy + Math.sin(ang + sl) * r;
        const ix1 = cx + Math.cos(ang + sl) * inner;
        const iy1 = cy + Math.sin(ang + sl) * inner;
        const ix2 = cx + Math.cos(ang) * inner;
        const iy2 = cy + Math.sin(ang) * inner;
        const lg = sl > Math.PI ? 1 : 0;
        const d = inner > 0
          ? `M ${x1} ${y1} A ${r} ${r} 0 ${lg} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${inner} ${inner} 0 ${lg} 0 ${ix2} ${iy2} Z`
          : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${lg} 1 ${x2} ${y2} Z`;
        ang += sl;
        return `<path d="${d}" fill="${colors[i % colors.length]}" stroke="${theme.bg}" stroke-width="2"/>`;
      })
      .join('');
    const legend = c.labels
      .map((lbl, i) => `<div><span class="dot" style="background:${colors[i % colors.length]}"></span>${esc(lbl)} (${vals[i] ?? 0})</div>`)
      .join('');
    return `<div class="chart-card">${c.title ? `<div class="chart-title">${esc(c.title)}</div>` : ''}<div class="pie-row"><svg viewBox="0 0 220 220" width="210" height="210">${slices}</svg><div class="pie-legend">${legend}</div></div></div>`;
  }

  const w = 640;
  const h = 230;
  const pL = 46;
  const pB = 34;
  const pT = 16;
  const pR = 16;
  const pw = w - pL - pR;
  const ph = h - pT - pB;

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => {
      const y = pT + ph * (1 - t);
      return `<line x1="${pL}" y1="${y}" x2="${w - pR}" y2="${y}" stroke="${theme.border}"/><text x="${pL - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="${theme.muted}">${Math.round(maxVal * t)}</text>`;
    })
    .join('');

  const marks = c.type === 'line'
    ? c.series
        .map((sr, si) => {
          const pts = c.labels.map((_, li) => ({
            x: pL + (c.labels.length === 1 ? pw / 2 : (li / (c.labels.length - 1)) * pw),
            y: pT + ph * (1 - (sr.values[li] ?? 0) / maxVal),
          }));
          return `<path d="${pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')}" fill="none" stroke="${colors[si % colors.length]}" stroke-width="3"/>` +
            pts.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="${colors[si % colors.length]}"/>`).join('');
        })
        .join('')
    : c.labels
        .map((_, li) => {
          const gw = pw / c.labels.length;
          const iw = gw * 0.7;
          const bw = Math.max(8, iw / c.series.length - 4);
          const sx = pL + li * gw + (gw - iw) / 2;
          return c.series
            .map((sr, si) => {
              const bh = Math.max(2, (Math.max(0, sr.values[li] ?? 0) / maxVal) * ph);
              return `<rect x="${sx + si * (bw + 4)}" y="${pT + ph - bh}" width="${bw}" height="${bh}" rx="4" fill="${colors[si % colors.length]}"/>`;
            })
            .join('');
        })
        .join('');

  const xLabels = c.labels
    .map((lbl, li) => {
      const x = c.type === 'line'
        ? pL + (c.labels.length === 1 ? pw / 2 : (li / (c.labels.length - 1)) * pw)
        : pL + li * (pw / c.labels.length) + pw / c.labels.length / 2;
      return `<text x="${x}" y="${h - 10}" text-anchor="middle" font-size="12" fill="${theme.muted}">${esc(lbl)}</text>`;
    })
    .join('');

  const legend = c.series
    .map((sr, si) => `<span><span class="dot" style="background:${colors[si % colors.length]}"></span>${esc(sr.name)}</span>`)
    .join('');

  return `<div class="chart-card">${c.title ? `<div class="chart-title">${esc(c.title)}</div>` : ''}<svg viewBox="0 0 ${w} ${h}" style="width:100%;max-height:240px">${grid}${marks}${xLabels}</svg><div class="legend">${legend}</div></div>`;
}

function renderSlideBodyHtml(s: SlideItem, idx: number, theme: SlideThemeSpec): string {
  const layout = s.layout ?? (idx === 0 ? 'hero' : 'bullets');
  if (layout === 'hero') {
    const chips = s.bullets.slice(0, 4).map((b) => `<span class="chip">${esc(b)}</span>`).join('');
    return `<div class="hero-chips">${chips}</div>`;
  }
  if (layout === 'two-column') {
    const left = s.leftColumn?.length ? s.leftColumn : s.bullets.slice(0, Math.ceil(s.bullets.length / 2));
    const right = s.rightColumn?.length ? s.rightColumn : s.bullets.slice(Math.ceil(s.bullets.length / 2));
    return `<div class="two-col">
      <div class="col-card"><div class="col-label">Column A</div><ul>${left.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
      <div class="col-card col-accent"><div class="col-label">Column B</div><ul>${right.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
    </div>`;
  }
  if (layout === 'stats') {
    const cards = (s.stats ?? [])
      .map((st) => `<div class="stat-card"><div class="stat-val">${esc(st.value)}</div><div class="stat-lbl">${esc(st.label)}</div></div>`)
      .join('');
    const notes = s.bullets.length ? `<ul class="compact-list">${s.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '';
    return `<div class="stats-grid">${cards}</div>${notes}`;
  }
  if (layout === 'timeline') {
    const steps = (s.steps ?? [])
      .map(
        (st, i) =>
          `<div class="step-card"><div class="step-num">${i + 1}</div><div class="step-title">${esc(st.title)}</div><div class="step-detail">${esc(st.detail)}</div></div>`
      )
      .join('');
    return `<div class="timeline-grid">${steps}</div>`;
  }
  if (layout === 'chart') {
    const bullets = s.bullets.length ? `<ul class="compact-list">${s.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '';
    return `${chartHtml(s, theme)}${bullets}`;
  }
  if (layout === 'table') {
    const ths = (s.tableData?.headers ?? []).map((h) => `<th>${esc(h)}</th>`).join('');
    const trs = (s.tableData?.rows ?? [])
      .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
      .join('');
    const bullets = s.bullets.length ? `<ul class="compact-list">${s.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '';
    return `<table class="data-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>${bullets}`;
  }
  if (layout === 'diagram') {
    const bullets = s.bullets.length ? `<ul class="compact-list">${s.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '';
    return `<div class="diagram-box"><pre class="mermaid">${esc(s.mermaidCode ?? '')}</pre></div>${bullets}`;
  }
  return `<ul>${s.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>`;
}

export function exportDeckToHtml(deck: SlideDeck): string {
  const theme = resolveSlideTheme(deck.theme);
  const hasMermaid = deck.slides.some((s) => s.layout === 'diagram' && s.mermaidCode);
  const nonce = cspNonce();

  const slidesHtml = deck.slides
    .map((s, i) => {
      const layout = s.layout ?? (i === 0 ? 'hero' : 'bullets');
      return `
    <section class="slide${i === 0 ? ' active' : ''}${layout === 'hero' ? ' hero' : ''}" data-index="${i}">
      <div class="slide-meta">
        <span class="badge">${esc(layout)}</span>
        <span class="slide-num">${i + 1} / ${deck.slides.length}</span>
      </div>
      <h1>${esc(s.title)}</h1>
      ${s.subtitle ? `<p class="subtitle">${esc(s.subtitle)}</p>` : ''}
      ${renderSlideBodyHtml(s, i, theme)}
      ${s.speakerNotes ? `<aside class="notes">Notes: ${esc(s.speakerNotes)}</aside>` : ''}
      <div class="accent-bar"></div>
    </section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}' https://cdn.jsdelivr.net; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src https://cdn.jsdelivr.net; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'" />
<title>${esc(deck.title)} — Sakura Slides</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:Inter,system-ui,-apple-system,sans-serif;background:${theme.bg};color:${theme.text};height:100vh;overflow:hidden;display:flex;align-items:center;justify-content:center}
  .slide{display:none;width:min(1040px,94vw);min-height:580px;padding:56px 64px;border-radius:24px;background:${theme.surface};border:1px solid ${theme.border};box-shadow:0 24px 70px rgba(0,0,0,${theme.isLight ? '.08' : '.45'});position:relative;flex-direction:column;justify-content:center;overflow:hidden}
  .slide.active{display:flex}
  .slide.hero{text-align:center;align-items:center}
  .slide-meta{position:absolute;top:26px;left:40px;right:40px;display:flex;justify-content:space-between;align-items:center}
  .badge{font-size:11px;font-family:monospace;text-transform:uppercase;letter-spacing:.14em;padding:4px 10px;border-radius:999px;background:${theme.accentSoft};border:1px solid ${theme.accentBorder};color:${theme.isLight ? theme.heading : theme.accent}}
  .slide-num{font-size:12px;color:${theme.muted};font-family:monospace}
  h1{font-size:40px;letter-spacing:-.03em;margin-bottom:10px;color:${theme.heading};line-height:1.15}
  .slide.hero h1{font-size:50px}
  .subtitle{font-size:18px;color:${theme.muted};margin-bottom:28px;max-width:740px}
  ul{list-style:none;display:grid;gap:14px;font-size:18px;line-height:1.5;text-align:left}
  li{padding-left:24px;position:relative}
  li::before{content:'';position:absolute;left:0;top:10px;width:8px;height:8px;border-radius:999px;background:${theme.accent}}
  .hero-chips{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:8px}
  .chip{padding:8px 14px;border-radius:999px;background:${theme.cardBg};border:1px solid ${theme.border};font-size:14px}
  .two-col{display:grid;grid-template-columns:1fr 1fr;gap:18px;width:100%}
  .col-card{background:${theme.cardBg};border:1px solid ${theme.border};border-radius:16px;padding:22px}
  .col-card.col-accent{background:${theme.accentSoft};border-color:${theme.accentBorder}}
  .col-label{font-size:11px;font-family:monospace;text-transform:uppercase;letter-spacing:.12em;color:${theme.muted};margin-bottom:12px}
  .col-card ul{font-size:16px;gap:10px}
  .stats-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px;width:100%;margin-bottom:18px}
  .stat-card{background:${theme.cardBg};border:1px solid ${theme.border};border-radius:16px;padding:20px}
  .stat-val{font-size:32px;font-weight:700;color:${theme.isLight ? theme.heading : theme.accent}}
  .stat-lbl{font-size:13px;color:${theme.muted};margin-top:6px}
  .timeline-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px;width:100%}
  .step-card{background:${theme.cardBg};border:1px solid ${theme.border};border-radius:16px;padding:18px}
  .step-num{width:28px;height:28px;border-radius:999px;background:${theme.accent};color:${theme.isLight ? '#fff' : '#090b13'};font-family:monospace;font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center;margin-bottom:10px}
  .step-title{font-size:15px;font-weight:600;color:${theme.heading};margin-bottom:6px}
  .step-detail{font-size:13px;color:${theme.muted};line-height:1.45}
  .chart-card{background:${theme.cardBg};border:1px solid ${theme.border};border-radius:16px;padding:20px;width:100%;margin-bottom:14px}
  .chart-title{text-align:center;font-weight:600;margin-bottom:10px;color:${theme.heading}}
  .legend{display:flex;justify-content:center;gap:18px;font-size:12px;color:${theme.muted};margin-top:8px}
  .dot{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:middle}
  .pie-row{display:flex;align-items:center;justify-content:center;gap:32px}
  .pie-legend{display:grid;gap:8px;font-size:13px}
  .data-table{width:100%;border-collapse:collapse;border:1px solid ${theme.border};border-radius:12px;overflow:hidden;margin-bottom:14px;font-size:14px}
  .data-table th{background:${theme.accentSoft};color:${theme.heading};padding:12px 16px;text-align:left;border-bottom:1px solid ${theme.border}}
  .data-table td{padding:11px 16px;border-bottom:1px solid ${theme.border}}
  .data-table tr:nth-child(even) td{background:${theme.cardBg}}
  .diagram-box{background:${theme.isLight ? '#fff' : 'rgba(0,0,0,.28)'};border:1px solid ${theme.border};border-radius:16px;padding:20px;width:100%;display:flex;justify-content:center;margin-bottom:14px}
  .compact-list{font-size:14px;gap:8px;color:${theme.muted}}
  .notes{margin-top:26px;padding-top:12px;border-top:1px solid ${theme.border};font-size:12.5px;color:${theme.muted}}
  .accent-bar{position:absolute;left:0;right:0;bottom:0;height:4px;background:${theme.accent}}
  .nav{position:fixed;bottom:22px;display:flex;gap:10px}
  button{background:${theme.accentSoft};color:${theme.isLight ? theme.heading : '#fff'};border:1px solid ${theme.accentBorder};padding:9px 18px;border-radius:999px;cursor:pointer;font-size:13px}
  button:hover{opacity:.88}
  @media print {
    @page { size: landscape; margin: 0; }
    body { display: block; height: auto; overflow: visible; background: ${theme.bg}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .nav { display: none !important; }
    .slide { display: flex !important; width: 100vw; height: 100vh; border-radius: 0; box-shadow: none; border: none; page-break-after: always; break-after: page; }
    .slide:last-of-type { page-break-after: auto; break-after: auto; }
  }
</style>
${hasMermaid ? `<script type="module" nonce="${nonce}">
import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
// strict: diagram labels are untrusted (AI/user text) — no HTML labels,
// no click bindings, sanitised output.
mermaid.initialize({ startOnLoad: true, securityLevel: 'strict', theme: '${theme.mermaidTheme}' });
</script>` : ''}
</head>
<body>
${slidesHtml}
<div class="nav">
  <button id="nav-prev">← Prev</button>
  <button id="nav-next">Next →</button>
  <button id="nav-print">Print / PDF</button>
</div>
<script nonce="${nonce}">
let idx=0;const slides=[...document.querySelectorAll('.slide')];
function go(d){slides[idx].classList.remove('active');idx=(idx+d+slides.length)%slides.length;slides[idx].classList.add('active')}
document.getElementById('nav-prev').addEventListener('click',()=>go(-1));
document.getElementById('nav-next').addEventListener('click',()=>go(1));
document.getElementById('nav-print').addEventListener('click',()=>window.print());
window.addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key===' ')go(1);if(e.key==='ArrowLeft')go(-1)});
</script>
</body>
</html>`;
}
