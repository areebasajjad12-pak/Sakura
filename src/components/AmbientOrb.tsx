import React from 'react';

interface AmbientOrbProps {
  state?: 'idle' | 'thinking' | 'speaking' | 'listening';
  size?: 'sm' | 'md' | 'lg';
}

export const AmbientOrb: React.FC<AmbientOrbProps> = ({ state = 'idle', size = 'lg' }) => {
  const dims = size === 'sm' ? 'w-10 h-10' : size === 'md' ? 'w-20 h-20' : 'w-28 h-28';
  const ringColor =
    state === 'thinking'
      ? 'border-sky-400/50'
      : state === 'listening'
        ? 'border-emerald-400/60'
        : 'border-pink-400/45';

  return (
    <div className={`relative ${dims} flex items-center justify-center select-none`}>
      {/* Pulsing aura */}
      {(state === 'thinking' || state === 'speaking' || state === 'listening') && (
        <div className={`absolute inset-0 rounded-full border ${ringColor} animate-sakura-ring`} />
      )}
      <div
        className="absolute inset-0 rounded-full blur-2xl opacity-45"
        style={{
          background:
            state === 'thinking'
              ? 'radial-gradient(circle, rgba(56,189,248,0.65), transparent 70%)'
              : state === 'listening'
                ? 'radial-gradient(circle, rgba(52,211,153,0.65), transparent 70%)'
                : 'radial-gradient(circle, var(--sakura-glow), transparent 70%)',
        }}
      />
      {/* Rotating orbital ring */}
      <div
        className={`absolute inset-1 rounded-full border border-dashed border-white/15 animate-sakura-spin`}
        style={{ animationDuration: state === 'thinking' ? '4s' : '22s' }}
      />
      {/* Core glass orb */}
      <div className="relative w-[76%] h-[76%] rounded-full animate-sakura-breathe overflow-hidden shadow-2xl border border-white/20">
        <div
          className="absolute inset-0"
          style={{
            background:
              state === 'thinking'
                ? 'radial-gradient(circle at 35% 30%, #e0f2fe 0%, #38bdf8 38%, #1e1b4b 92%)'
                : state === 'listening'
                  ? 'radial-gradient(circle at 35% 30%, #d1fae5 0%, #34d399 40%, #064e3b 92%)'
                  : 'radial-gradient(circle at 35% 30%, #ffe4f2 0%, var(--sakura-accent) 42%, #2e1065 92%)',
          }}
        />
        {/* Inner Sakura blossom SVG mark */}
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full opacity-80">
          <g transform="translate(50 50)">
            {[0, 72, 144, 216, 288].map((deg) => (
              <path
                key={deg}
                d="M0,-28 C9,-20 11,-7 0,0 C-11,-7 -9,-20 0,-28 Z"
                fill="rgba(255,255,255,0.42)"
                transform={`rotate(${deg})`}
              />
            ))}
            <circle r="5" fill="#ffffff" fillOpacity="0.9" />
          </g>
        </svg>
        <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/10 to-white/30" />
      </div>
    </div>
  );
};
