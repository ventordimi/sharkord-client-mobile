// Runs the filter away from the page. The worklet talks to it directly.

import * as ort from 'onnxruntime-web/wasm';
import { createFilter } from './filter.js';

self.onmessage = async ({ data: { runtime, model, port } }) => {
  try {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmBinary = runtime;

    const session = await ort.InferenceSession.create(new Uint8Array(model), {
      executionProviders: ['wasm']
    });
    const filter = createFilter(ort, session);
    let last = Promise.resolve();

    // the first run takes longer than the others
    await filter(new Float32Array(320));

    // one after the other, each needs what the last one left
    port.onmessage = ({ data }) => {
      last = last.then(async () => {
        const cleaned = await filter(data);

        port.postMessage(cleaned, [cleaned.buffer]);
      });
    };
    self.postMessage({ isReady: true });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
