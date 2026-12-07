import { defineConfig } from 'vite'
import tailwind from '@tailwindcss/vite'
import { resolve } from 'node:path'
import { pages, siteUrl } from './scripts/site-settings.mjs'

export default defineConfig({
  base: siteUrl?.pathname ?? '/',
  plugins: [tailwind()],
  build: {
    rollupOptions: {
      input: Object.fromEntries(pages.map((page) => [page || 'home', resolve(page, 'index.html')])),
    },
  },
})
