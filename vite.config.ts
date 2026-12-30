import { globSync } from 'node:fs'
import { defineConfig } from 'vite'

export default defineConfig({
  // Relative paths, because GitHub Pages serves the site from a subfolder.
  base: './',
  // An unknown address is a 404, not the launcher.
  appType: 'mpa',
  // Every games/<name>/index.html is a page of its own.
  build: { rolldownOptions: { input: ['index.html', ...globSync('games/*/index.html')] } },
})
