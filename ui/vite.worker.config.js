// The worker of the noise filter as one file, a server's page starts it from its text.
// The same as desktop/ui/vite.worker.config.js, into the app's assets.

import { copyFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import desktop from '../desktop/ui/vite.worker.config.js';

const folder = resolve(import.meta.dirname, '../app/src/main/assets/ui/noise-filter');
const [runtime] = desktop.plugins;

export default defineConfig({
  ...desktop,
  build: { ...desktop.build, outDir: folder },
  plugins: [
    {
      ...runtime,
      closeBundle() {
        copyFileSync(
          resolve(
            createRequire(import.meta.url).resolve('onnxruntime-web'),
            '../ort-wasm-simd-threaded.wasm'
          ),
          resolve(folder, 'runtime.wasm')
        );
      }
    }
  ]
});
