import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the built game runs from any folder or sub-path.
  base: './',
  server: { port: 5173, strictPort: true },
  // Phaser alone is ~1.5 MB minified; don't warn about it on every build.
  build: { chunkSizeWarningLimit: 2000 },
});
