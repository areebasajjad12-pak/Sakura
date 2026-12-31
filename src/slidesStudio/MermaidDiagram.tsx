import React, { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';

interface Props {
  code: string;
  mermaidTheme: 'dark' | 'neutral' | 'base';
  isLight?: boolean;
  className?: string;
}

export const MermaidDiagram: React.FC<Props> = ({ code, mermaidTheme, isLight = false, className = '' }) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const trimmed = code.trim();
    if (!trimmed) {
      setSvg('');
      setError('Enter Mermaid syntax to render a diagram.');
      return;
    }

    const render = async () => {
      try {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: mermaidTheme,
          fontFamily: 'Inter, system-ui, sans-serif',
          flowchart: { curve: 'basis' },
        });
        const uniqueId = `mmd_${reactId}_${Math.floor(Math.random() * 1e6)}`;
        const { svg: rendered } = await mermaid.render(uniqueId, trimmed);
        if (!cancelled) {
          setSvg(rendered);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setSvg('');
          setError(err instanceof Error ? err.message : 'Invalid Mermaid syntax');
        }
      }
    };

    const t = setTimeout(() => void render(), 120);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [code, mermaidTheme, reactId]);

  if (error) {
    return (
      <div
        className={`rounded-xl border p-3 text-xs font-mono ${
          isLight
            ? 'bg-zinc-100 border-zinc-300 text-zinc-700'
            : 'bg-rose-500/10 border-rose-400/30 text-rose-200'
        } ${className}`}
      >
        <div className="font-semibold mb-1">Diagram preview error</div>
        <div className="opacity-80 whitespace-pre-wrap break-words">{error}</div>
      </div>
    );
  }

  return (
    <div
      className={`mermaid-svg-wrap flex items-center justify-center overflow-hidden [&_svg]:max-w-full [&_svg]:max-h-[260px] [&_svg]:h-auto ${className}`}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};
