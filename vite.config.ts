/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';

/**
 * Mesma política do public/_headers (mantenha as duas iguais), mas dentro do HTML: a Render (site
 * estático) não lê _headers. Só no build: no dev o Vite precisa de websocket.
 * frame-ancestors não vale em <meta>; esse fica no cabeçalho, quando houver.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "frame-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self' blob: data: https://udqlqtclpyonsxrzpbna.supabase.co",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const cspNoHtml = (): Plugin => ({
  name: 'csp-no-html',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
    { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head-prepend' },
  ],
});

export default defineConfig({
  plugins: [cspNoHtml()],
  build: { target: 'es2022', sourcemap: false },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
