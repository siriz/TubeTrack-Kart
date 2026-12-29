import { defineConfig } from 'vite';

// getDisplayMedia requires a secure context; localhost counts as secure.
export default defineConfig({
  base: './', // relative addresses: the build also runs in a subfolder (GitHub Pages: /TubeTrack-Kart/)
  server: { host: 'localhost', port: 5173, open: true },
  // onnxruntime-web finds its .wasm next to its own module (import.meta.url): serve it unbundled in dev.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  worker: { format: 'es' }, // the road model worker imports onnxruntime-web dynamically
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 900,
    // index.html: menu and YouTube player. play.html: the game window next to it. visits.html: counts visits.
    rolldownOptions: { input: ['index.html', 'play.html', 'visits.html'] },
  },
});
