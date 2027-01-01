import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface Props {
  content: string;
}

const CodeBlock: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="my-2.5 rounded-xl overflow-hidden border border-white/[0.08] bg-[#0b0d16]">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/[0.06] bg-white/[0.03]">
        <span className="text-xs font-mono text-slate-400">{lang || 'code'}</span>
        <button
          onClick={copy} aria-label="Copy code"
          className="flex items-center gap-1 text-xs text-slate-400 hover:text-white transition cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3.5 text-xs font-mono leading-relaxed text-slate-200 overflow-x-auto">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[\[[^\]]+\]\])/g);
  return parts.map((p, i) => {
    if (p.startsWith('`') && p.endsWith('`')) {
      return (
        <code key={i} className="px-1.5 py-0.5 rounded bg-white/[0.08] text-pink-200 font-mono text-[0.86em]">
          {p.slice(1, -1)}
        </code>
      );
    }
    if (p.startsWith('**') && p.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-white">
          {p.slice(2, -2)}
        </strong>
      );
    }
    if (p.startsWith('*') && p.endsWith('*') && p.length > 2) {
      return (
        <em key={i} className="italic text-slate-200">
          {p.slice(1, -1)}
        </em>
      );
    }
    if (p.startsWith('[[') && p.endsWith(']]')) {
      return (
        <span key={i} className="px-1.5 py-0.5 rounded bg-pink-500/15 border border-pink-400/30 text-pink-200 text-[0.88em]">
          {p.slice(2, -2)}
        </span>
      );
    }
    return <React.Fragment key={i}>{p}</React.Fragment>;
  });
}

export const MarkdownRenderer: React.FC<Props> = ({ content }) => {
  const segments = content.split(/(```[\s\S]*?```)/g);
  return (
    <div className="space-y-2 text-[13.5px] leading-relaxed text-slate-200 break-words">
      {segments.map((seg, idx) => {
        if (seg.startsWith('```') && seg.endsWith('```')) {
          const inner = seg.slice(3, -3);
          const nl = inner.indexOf('\n');
          const lang = nl >= 0 ? inner.slice(0, nl).trim() : '';
          const code = nl >= 0 ? inner.slice(nl + 1).replace(/\n$/, '') : inner;
          return <CodeBlock key={idx} lang={lang} code={code} />;
        }
        const lines = seg.split('\n');
        return (
          <div key={idx} className="space-y-1.5">
            {lines.map((line, li) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={li} className="h-1" />;
              if (trimmed.startsWith('### ')) {
                return (
                  <h4 key={li} className="text-sm font-semibold text-white pt-1.5">
                    {renderInline(trimmed.slice(4))}
                  </h4>
                );
              }
              if (trimmed.startsWith('## ')) {
                return (
                  <h3 key={li} className="text-[15px] font-semibold text-white pt-2">
                    {renderInline(trimmed.slice(3))}
                  </h3>
                );
              }
              if (trimmed.startsWith('# ')) {
                return (
                  <h2 key={li} className="text-lg font-semibold text-white pt-2">
                    {renderInline(trimmed.slice(2))}
                  </h2>
                );
              }
              if (trimmed.startsWith('> ')) {
                return (
                  <blockquote
                    key={li}
                    className="border-l-2 border-pink-400/50 pl-3 py-1 bg-pink-500/[0.05] rounded-r-lg text-slate-300 text-[13px]"
                  >
                    {renderInline(trimmed.slice(2))}
                  </blockquote>
                );
              }
              if (/^[-*•]\s+/.test(trimmed)) {
                return (
                  <div key={li} className="flex gap-2.5 pl-1">
                    <span className="mt-2 w-1.5 h-1.5 rounded-full bg-pink-400/80 shrink-0" />
                    <span>{renderInline(trimmed.replace(/^[-*•]\s+/, ''))}</span>
                  </div>
                );
              }
              if (/^\d+\.\s+/.test(trimmed)) {
                const num = trimmed.match(/^(\d+\.)\s+/)?.[1];
                return (
                  <div key={li} className="flex gap-2 pl-1">
                    <span className="text-pink-300 font-mono text-xs pt-0.5 shrink-0">{num}</span>
                    <span>{renderInline(trimmed.replace(/^\d+\.\s+/, ''))}</span>
                  </div>
                );
              }
              return <p key={li}>{renderInline(line)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
};
