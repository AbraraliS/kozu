import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

// The web app shares the phone app's pure code (crypto, money, notes) straight from app/src/lib, so both
// always read and write the same format. Those files import @noble, which is resolved from web/node_modules.
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Strict Content Security Policy, added to the built page only (the dev server needs inline scripts).
// connect-src allows any https server because each person points the app at their own sync server; narrow it
// to your server's address if you host this for yourself (see README).
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "media-src data:", // voice notes
  // Served by the Kozu Worker (KOZU_BASE=/): only its own server. GitHub Pages copy: any https sync server.
  process.env.KOZU_BASE ? "connect-src 'self'" : "connect-src 'self' https:",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");
const csp = (): Plugin => ({
  name: "kozu-csp",
  apply: "build",
  transformIndexHtml: (html) => html.replace("<!--CSP-->", `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

// KOZU_BASE=/ when the Kozu Worker serves the app at its root (wrangler.jsonc "assets"); "./" for GitHub Pages.
export default defineConfig({
  base: process.env.KOZU_BASE || "./",
  plugins: [react(), csp()],
  resolve: {
    alias: [
      { find: /^@app\/(.*)$/, replacement: here("../app/src/lib/") + "$1" },
      { find: /^@noble\/ciphers\/(.*)$/, replacement: here("./node_modules/@noble/ciphers/") + "$1" },
      { find: /^@noble\/hashes\/(.*)$/, replacement: here("./node_modules/@noble/hashes/") + "$1" },
    ],
  },
  server: { fs: { allow: [here("."), here("../app/src/lib")] } },
  worker: { format: "es" },
  build: { target: "es2022", sourcemap: false, modulePreload: { polyfill: false } },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
