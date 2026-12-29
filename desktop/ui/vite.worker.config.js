import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const here = import.meta.dirname;
const folder = resolve(here, 'dist/noise-filter');

// one file, a server's page starts it from its text
export default defineConfig({
  publicDir: false,
  build: {
    target: 'chrome120',
    outDir: folder,
    emptyOutDir: false,
    lib: {
      entry: resolve(here, 'src/noise-filter/worker.js'),
      formats: ['es'],
      fileName: () => 'worker.js'
    },
    rollupOptions: { output: { inlineDynamicImports: true } }
  },
  plugins: [
    {
      name: 'runtime',
      enforce: 'pre',
      // it would be built into the script, the page hands it over instead
      transform: (code, id) =>
        id.includes('onnxruntime-web')
          ? code.replace(/new URL\("[^"]+\.wasm",\s*import\.meta\.url\)/g, 'new URL("about:blank")')
          : undefined,
      closeBundle() {
        copyFileSync(
          resolve(here, 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'),
          resolve(folder, 'runtime.wasm')
        );
      }
    }
  ]
});
