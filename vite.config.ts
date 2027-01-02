import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    {
      // Production CSP (index.html) forbids inline scripts. Vite's dev
      // server injects an inline React-refresh preamble, so relax
      // script-src for `vite serve` only; builds keep the strict policy.
      name: 'sakura-dev-csp',
      apply: 'serve' as const,
      transformIndexHtml(html: string) {
        return html.replace("script-src 'self';", "script-src 'self' 'unsafe-inline';");
      },
    },
  ],
  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
