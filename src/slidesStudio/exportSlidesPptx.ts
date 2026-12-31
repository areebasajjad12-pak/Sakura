import PptxGenJS from 'pptxgenjs';
import mermaid from 'mermaid';
import type { SlideChartType, SlideDeck } from '../types';
import { resolveSlideTheme, type SlideThemeSpec } from './themes';

/** Guarantee no leading '#' on any hex color passed to pptxgenjs (prevents corrupt OOXML). */
function hex(color: string): string {
  return color.replace(/^#+/, '').trim();
}

function getSeriesColors(theme: SlideThemeSpec): string[] {
  if (theme.id === 'minimal-light') return ['18181B', '52525B', '71717A', 'A1A1AA'];
  if (theme.id === 'ocean-slate') return ['38BDF8', '818CF8', '2DD4BF', 'F59E0B'];
  return ['F472B6', '38BDF8', 'A78CFA', '34D399'];
}

async function mermaidToPng(
  code: string,
  mermaidTheme: 'dark' | 'neutral' | 'base',
  bgHex: string
): Promise<{ data: string; ratio: number } | null> {
  try {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: mermaidTheme });
    const { svg } = await mermaid.render(`pptx_mmd_${Math.floor(Math.random() * 1e7)}`, code);

    // Ensure explicit width/height from viewBox so browsers rasterize crisply
    const vbMatch = svg.match(/viewBox="([^"]+)"/);
    let natW = 900;
    let natH = 420;
    if (vbMatch) {
      const parts = vbMatch[1].trim().split(/\s+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        natW = parts[2];
        natH = parts[3];
      }
    }

    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      const scale = 2;
      const w = Math.round(Math.max(natW, 600) * scale);
      const h = Math.round(Math.max(natH, 260) * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = `#${hex(bgHex)}`;
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      return { data: canvas.toDataURL('image/png'), ratio: w / h };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

export async function exportDeckToPptx(deck: SlideDeck): Promise<void> {
  const theme = resolveSlideTheme(deck.theme);
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9'; // 10 x 5.625 in
  pptx.title = deck.title;
  pptx.author = 'Sakura Slide Studio';

  const bg = hex(theme.pptxBg);
  const card = hex(theme.pptxCard);
  const border = hex(theme.pptxBorder);
  const text = hex(theme.pptxText);
  const muted = hex(theme.pptxMuted);
  const accent = hex(theme.pptxAccent);
  const accentText = hex(theme.pptxAccentText);
  const seriesColors = getSeriesColors(theme).map(hex);
  const font = 'Segoe UI';

  // ---- Branded Slide Masters (LAYOUT_16x9: 10 x 5.625 in) ----
  pptx.defineSlideMaster({
    title: 'SAKURA_HERO_MASTER',
    background: { color: bg },
    objects: [
      { rect: { x: 0, y: 0, w: 10, h: 0.08, fill: { color: accent }, line: { type: 'none' } } },
      { rect: { x: 0, y: 5.54, w: 10, h: 0.085, fill: { color: accent }, line: { type: 'none' } } },
      {
        text: {
          text: deck.title.toUpperCase().slice(0, 48),
          options: { x: 0.55, y: 5.18, w: 6.5, h: 0.25, fontSize: 8, fontFace: font, color: muted },
        },
      },
    ],
    slideNumber: { x: 8.85, y: 5.18, fontSize: 8, fontFace: font, color: muted },
  });

  pptx.defineSlideMaster({
    title: 'SAKURA_CONTENT_MASTER',
    background: { color: bg },
    objects: [
      { rect: { x: 0, y: 0, w: 10, h: 0.06, fill: { color: accent }, line: { type: 'none' } } },
      { rect: { x: 0.55, y: 1.24, w: 8.9, h: 0.015, fill: { color: border }, line: { type: 'none' } } },
      { rect: { x: 0.55, y: 1.24, w: 1.2, h: 0.025, fill: { color: accent }, line: { type: 'none' } } },
      { rect: { x: 0, y: 5.56, w: 10, h: 0.065, fill: { color: accent }, line: { type: 'none' } } },
      {
        text: {
          text: `${deck.title.slice(0, 52)}  ·  Sakura Slide Studio`,
          options: { x: 0.55, y: 5.2, w: 7.2, h: 0.25, fontSize: 8, fontFace: font, color: muted },
        },
      },
    ],
    slideNumber: { x: 8.95, y: 5.2, fontSize: 8, fontFace: font, color: muted },
  });

  const chartTypeMap: Record<SlideChartType, PptxGenJS.CHART_NAME> = {
    bar: pptx.ChartType.bar,
    line: pptx.ChartType.line,
    pie: pptx.ChartType.pie,
    doughnut: pptx.ChartType.doughnut,
  };

  for (let i = 0; i < deck.slides.length; i++) {
    const s = deck.slides[i];
    const layout = s.layout ?? (i === 0 ? 'hero' : 'bullets');
    const slide = pptx.addSlide({
      masterName: layout === 'hero' ? 'SAKURA_HERO_MASTER' : 'SAKURA_CONTENT_MASTER',
    });

    if (layout === 'hero') {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 4.15,
        y: 0.95,
        w: 1.7,
        h: 0.3,
        rectRadius: 0.14,
        fill: { color: card },
        line: { color: accent, width: 0.9 },
      });
      slide.addText('PRESENTATION', {
        x: 4.15,
        y: 0.95,
        w: 1.7,
        h: 0.3,
        fontSize: 8.5,
        bold: true,
        fontFace: 'Consolas',
        color: theme.isLight ? text : accentText,
        align: 'center',
        valign: 'middle',
      });
      slide.addText(s.title, {
        x: 0.75,
        y: 1.48,
        w: 8.5,
        h: 1.25,
        fontSize: 34,
        bold: true,
        fontFace: font,
        color: text,
        align: 'center',
        valign: 'middle',
      });
      if (s.subtitle) {
        slide.addText(s.subtitle, {
          x: 1.15,
          y: 2.78,
          w: 7.7,
          h: 0.65,
          fontSize: 15,
          fontFace: font,
          color: muted,
          align: 'center',
        });
      }
      // Real editable rounded-rectangle highlight chips
      const chips = s.bullets.slice(0, 3);
      if (chips.length > 0) {
        const gap = 0.22;
        const chipW = Math.min(2.75, (8.6 - gap * (chips.length - 1)) / chips.length);
        const totalW = chipW * chips.length + gap * (chips.length - 1);
        const startX = (10 - totalW) / 2;
        chips.forEach((chip, ci) => {
          const cx = startX + ci * (chipW + gap);
          slide.addShape(pptx.ShapeType.roundRect, {
            x: cx,
            y: 3.75,
            w: chipW,
            h: 0.56,
            rectRadius: 0.14,
            fill: { color: card },
            line: { color: border, width: 0.8 },
          });
          slide.addText(chip, {
            x: cx + 0.12,
            y: 3.75,
            w: chipW - 0.24,
            h: 0.56,
            fontSize: 10.5,
            fontFace: font,
            color: text,
            align: 'center',
            valign: 'middle',
          });
        });
      }
    } else {
      // Content slide header
      slide.addText(layout.toUpperCase(), {
        x: 8.15,
        y: 0.34,
        w: 1.3,
        h: 0.24,
        fontSize: 7.5,
        bold: true,
        fontFace: 'Consolas',
        color: theme.isLight ? text : accentText,
        fill: { color: card },
        align: 'center',
        valign: 'middle',
      });
      slide.addText(s.title, {
        x: 0.55,
        y: 0.28,
        w: 7.45,
        h: 0.52,
        fontSize: 22,
        bold: true,
        fontFace: font,
        color: text,
      });
      if (s.subtitle) {
        slide.addText(s.subtitle, {
          x: 0.55,
          y: 0.82,
          w: 8.6,
          h: 0.32,
          fontSize: 11.5,
          fontFace: font,
          color: muted,
        });
      }

      if (layout === 'two-column') {
        const left = s.leftColumn?.length ? s.leftColumn : s.bullets.slice(0, Math.ceil(s.bullets.length / 2));
        const right = s.rightColumn?.length ? s.rightColumn : s.bullets.slice(Math.ceil(s.bullets.length / 2));
        // Left rounded card
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 0.55, y: 1.5, w: 4.3, h: 3.45, rectRadius: 0.1,
          fill: { color: card }, line: { color: border, width: 0.9 },
        });
        slide.addText('COLUMN A', {
          x: 0.78, y: 1.66, w: 3.8, h: 0.25,
          fontSize: 8.5, bold: true, fontFace: 'Consolas', color: muted,
        });
        slide.addText(
          left.map((t) => ({ text: t, options: { bullet: true, breakLine: true } })),
          { x: 0.78, y: 2.02, w: 3.85, h: 2.7, fontSize: 12.5, fontFace: font, color: text, valign: 'top', paraSpaceAfter: 9 }
        );
        // Right rounded card
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 5.15, y: 1.5, w: 4.3, h: 3.45, rectRadius: 0.1,
          fill: { color: card }, line: { color: accent, width: 1.1 },
        });
        slide.addText('COLUMN B', {
          x: 5.38, y: 1.66, w: 3.8, h: 0.25,
          fontSize: 8.5, bold: true, fontFace: 'Consolas', color: theme.isLight ? text : accent,
        });
        slide.addText(
          right.map((t) => ({ text: t, options: { bullet: true, breakLine: true } })),
          { x: 5.38, y: 2.02, w: 3.85, h: 2.7, fontSize: 12.5, fontFace: font, color: text, valign: 'top', paraSpaceAfter: 9 }
        );
      } else if (layout === 'stats') {
        const stats = s.stats ?? [];
        const cols = Math.max(1, Math.min(4, stats.length));
        const gap = 0.22;
        const cardW = (8.9 - gap * (cols - 1)) / cols;
        stats.slice(0, 4).forEach((st, idx) => {
          const x = 0.55 + idx * (cardW + gap);
          slide.addShape(pptx.ShapeType.roundRect, {
            x, y: 1.62, w: cardW, h: 1.75, rectRadius: 0.12,
            fill: { color: card }, line: { color: border, width: 0.9 },
          });
          slide.addShape(pptx.ShapeType.rect, {
            x: x + 0.18, y: 1.62, w: cardW - 0.36, h: 0.05,
            fill: { color: accent }, line: { type: 'none' },
          });
          slide.addText(st.value, {
            x: x + 0.12, y: 1.9, w: cardW - 0.24, h: 0.72,
            fontSize: 24, bold: true, fontFace: font, color: theme.isLight ? text : accent, align: 'center', valign: 'middle',
          });
          slide.addText(st.label, {
            x: x + 0.12, y: 2.66, w: cardW - 0.24, h: 0.52,
            fontSize: 10.5, fontFace: font, color: muted, align: 'center', valign: 'top',
          });
        });
        if (s.bullets.length > 0) {
          slide.addText(
            s.bullets.map((b) => ({ text: b, options: { bullet: true, breakLine: true } })),
            { x: 0.55, y: 3.7, w: 8.9, h: 1.25, fontSize: 12.5, fontFace: font, color: text, paraSpaceAfter: 7 }
          );
        }
      } else if (layout === 'timeline') {
        const steps = s.steps ?? [];
        const cols = Math.max(1, Math.min(5, steps.length));
        const gap = 0.2;
        const cardW = (8.9 - gap * (cols - 1)) / cols;
        // Horizontal connector line behind numbered badges
        if (cols > 1) {
          slide.addShape(pptx.ShapeType.rect, {
            x: 0.55 + cardW / 2, y: 2.04, w: 8.9 - cardW, h: 0.03,
            fill: { color: border }, line: { type: 'none' },
          });
        }
        steps.slice(0, 5).forEach((st, idx) => {
          const x = 0.55 + idx * (cardW + gap);
          slide.addShape(pptx.ShapeType.roundRect, {
            x, y: 2.38, w: cardW, h: 2.35, rectRadius: 0.1,
            fill: { color: card }, line: { color: border, width: 0.85 },
          });
          slide.addShape(pptx.ShapeType.ellipse, {
            x: x + cardW / 2 - 0.22, y: 1.82, w: 0.44, h: 0.44,
            fill: { color: accent }, line: { color: bg, width: 2 },
          });
          slide.addText(String(idx + 1), {
            x: x + cardW / 2 - 0.22, y: 1.82, w: 0.44, h: 0.44,
            fontSize: 11, bold: true, fontFace: 'Consolas',
            color: theme.isLight ? 'FFFFFF' : '090B13', align: 'center', valign: 'middle',
          });
          slide.addText(st.title, {
            x: x + 0.15, y: 2.58, w: cardW - 0.3, h: 0.55,
            fontSize: 11.5, bold: true, fontFace: font, color: text, align: 'center',
          });
          slide.addText(st.detail, {
            x: x + 0.15, y: 3.16, w: cardW - 0.3, h: 1.35,
            fontSize: 10, fontFace: font, color: muted, align: 'center', valign: 'top',
          });
        });
      } else if (layout === 'chart') {
        const c = s.chartData;
        const chartLabels = c?.labels?.length ? c.labels : ['Q1', 'Q2', 'Q3', 'Q4'];
        const chartSeries = c?.series?.length
          ? c.series
          : [{ name: 'Metric', values: [25, 45, 70, 95] }];
        const chartData = chartSeries.map((sr) => ({
          name: sr.name,
          labels: chartLabels,
          values: chartLabels.map((_, idx) => sr.values[idx] ?? 0),
        }));
        const cType = chartTypeMap[c?.type ?? 'bar'] ?? pptx.ChartType.bar;
        const hasBullets = s.bullets.length > 0;
        slide.addChart(cType, chartData, {
          x: 0.6,
          y: 1.48,
          w: 8.8,
          h: hasBullets ? 2.85 : 3.45,
          showTitle: Boolean(c?.title),
          title: c?.title ?? '',
          titleColor: text,
          titleFontSize: 12,
          showLegend: chartSeries.length > 1 || c?.type === 'pie' || c?.type === 'doughnut',
          legendPos: c?.type === 'pie' || c?.type === 'doughnut' ? 'r' : 'b',
          legendColor: muted,
          legendFontSize: 9,
          chartColors: seriesColors,
          catAxisLabelColor: muted,
          valAxisLabelColor: muted,
          catAxisLabelFontSize: 9,
          valAxisLabelFontSize: 9,
          valGridLine: { color: border, size: 0.5 },
          showValue: true,
          dataLabelColor: text,
          dataLabelFontSize: 8.5,
          chartArea: { fill: { color: card }, roundedCorners: true },
        });
        if (hasBullets) {
          slide.addText(
            s.bullets.map((b) => ({ text: b, options: { bullet: true, breakLine: true } })),
            { x: 0.6, y: 4.42, w: 8.8, h: 0.65, fontSize: 11, fontFace: font, color: muted }
          );
        }
      } else if (layout === 'table') {
        const headers = s.tableData?.headers?.length ? s.tableData.headers : ['Column A', 'Column B'];
        const bodyRows = s.tableData?.rows?.length ? s.tableData.rows : [['—', '—']];
        const tableRows: PptxGenJS.TableRow[] = [
          headers.map((h) => ({
            text: h,
            options: {
              bold: true,
              color: theme.isLight ? 'FFFFFF' : '090B13',
              fill: { color: accent },
              fontSize: 11,
              fontFace: font,
              align: 'left' as const,
            },
          })),
          ...bodyRows.map((row, ri) =>
            row.map((cell, ci) => ({
              text: cell,
              options: {
                bold: ci === 0,
                color: text,
                fill: { color: ri % 2 === 0 ? bg : card },
                fontSize: 10.5,
                fontFace: font,
              },
            }))
          ),
        ];
        slide.addTable(tableRows, {
          x: 0.55,
          y: 1.55,
          w: 8.9,
          border: { type: 'solid', color: border, pt: 0.75 },
          margin: [8, 10, 8, 10],
          autoPage: false,
        });
        if (s.bullets.length > 0) {
          slide.addText(
            s.bullets.map((b) => ({ text: b, options: { bullet: true, breakLine: true } })),
            { x: 0.55, y: 4.25, w: 8.9, h: 0.8, fontSize: 11, fontFace: font, color: muted }
          );
        }
      } else if (layout === 'diagram') {
        const boxX = 0.55;
        const boxY = 1.48;
        const boxW = 8.9;
        const boxH = s.bullets.length > 0 ? 2.75 : 3.45;
        const pngBg = theme.isLight ? 'FFFFFF' : card;

        slide.addShape(pptx.ShapeType.roundRect, {
          x: boxX, y: boxY, w: boxW, h: boxH, rectRadius: 0.1,
          fill: { color: pngBg }, line: { color: border, width: 0.9 },
        });

        const rendered = s.mermaidCode ? await mermaidToPng(s.mermaidCode, theme.mermaidTheme, pngBg) : null;
        if (rendered) {
          const pad = 0.18;
          const availW = boxW - pad * 2;
          const availH = boxH - pad * 2;
          let imgW = availW;
          let imgH = imgW / rendered.ratio;
          if (imgH > availH) {
            imgH = availH;
            imgW = imgH * rendered.ratio;
          }
          slide.addImage({
            data: rendered.data,
            x: boxX + (boxW - imgW) / 2,
            y: boxY + (boxH - imgH) / 2,
            w: imgW,
            h: imgH,
          });
        } else {
          slide.addText(s.mermaidCode || 'No diagram code specified.', {
            x: boxX + 0.25, y: boxY + 0.2, w: boxW - 0.5, h: boxH - 0.4,
            fontSize: 9.5, fontFace: 'Consolas', color: text, valign: 'middle',
          });
        }
        if (s.bullets.length > 0) {
          slide.addText(
            s.bullets.map((b) => ({ text: b, options: { bullet: true, breakLine: true } })),
            { x: 0.55, y: 4.35, w: 8.9, h: 0.75, fontSize: 11, fontFace: font, color: muted }
          );
        }
      } else {
        slide.addText(
          s.bullets.map((b) => ({ text: b, options: { bullet: true, breakLine: true } })),
          {
            x: 0.65,
            y: 1.58,
            w: 8.7,
            h: 3.35,
            fontSize: 15,
            fontFace: font,
            color: text,
            valign: 'top',
            paraSpaceAfter: 12,
          }
        );
      }
    }

    if (s.speakerNotes) {
      slide.addNotes(s.speakerNotes);
    }
  }

  const fileName = `${deck.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sakura-deck'}.pptx`;
  await pptx.writeFile({ fileName });
}
