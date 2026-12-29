// Takes noise out of a voice with DPDFNet. This is the streaming part of
// fast-dpdfnet (Apache-2.0, src/fast_dpdfnet/streamer.py) for one voice.
//
// The model works on the spectrum: every 10 ms the last 20 ms are transformed,
// the model cleans two such frames at once, and they are put together again.

import parameters from './parameters.json' with { type: 'json' };

export const SAMPLE_RATE = 16_000;

const HOP = 160;
const WINDOW = 320;
const FRAMES = 2;
// samples that go in and come out at a time
export const CHUNK = HOP * FRAMES;

const BINS = 161;
const BANDS = 32;
const LOW_BINS = 96;

const SCALE = 0.003125;
const KEEP = 0.9800000190734863;
const TAKE = 0.019999999552965164;
const DECIBELS = 10 / Math.LN10;

// what the model remembers from one call to the next
const STATES = {
  erb_c0_buf: [1, 1, 2, BANDS],
  df_c0_buf: [1, 2, 2, LOW_BINS],
  h_enc: [1, 1, 256],
  h_erb: [2, 1, 256],
  h_df: [2, 1, 256],
  df_convp_buf: [1, 64, 4, LOW_BINS],
  mask_spec_buf: [1, 2, BINS, 2],
  coefs_buf: [1, 2, LOW_BINS, 5, 2],
  df_spec_buf: [1, 4, BINS, 2]
};

const decodeFloats = (text) =>
  new Float32Array(Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0)).buffer);

const erbBands = decodeFloats(parameters.erbBands);

const window = Float32Array.from({ length: WINDOW }, (_, index) =>
  Math.sin(0.5 * Math.PI * Math.sin((Math.PI * (index + 0.5)) / WINDOW) ** 2)
);

// the frame is short, a table is as good as a fast transform
const turns = {
  cos: Float32Array.from({ length: WINDOW }, (_, n) => Math.cos((2 * Math.PI * n) / WINDOW)),
  sin: Float32Array.from({ length: WINDOW }, (_, n) => Math.sin((2 * Math.PI * n) / WINDOW))
};

const toSpectrum = (samples, start, spectrum, offset) => {
  for (let bin = 0; bin < BINS; bin++) {
    let real = 0;
    let imaginary = 0;

    for (let n = 0, turn = 0; n < WINDOW; n++) {
      const sample = samples[start + n] * window[n];

      real += sample * turns.cos[turn];
      imaginary -= sample * turns.sin[turn];
      turn += bin;

      if (turn >= WINDOW) {
        turn -= WINDOW;
      }
    }

    spectrum[offset + bin * 2] = real * SCALE;
    spectrum[offset + bin * 2 + 1] = imaginary * SCALE;
  }
};

const addFromSpectrum = (spectrum, offset, samples, start) => {
  for (let n = 0; n < WINDOW; n++) {
    let sum = spectrum[offset] + (n % 2 === 0 ? 1 : -1) * spectrum[offset + (BINS - 1) * 2];

    for (let bin = 1, turn = n; bin < BINS - 1; bin++) {
      sum +=
        2 *
        (spectrum[offset + bin * 2] * turns.cos[turn] -
          spectrum[offset + bin * 2 + 1] * turns.sin[turn]);
      turn += n;

      if (turn >= WINDOW) {
        turn %= WINDOW;
      }
    }

    samples[start + n] += (sum / WINDOW) * window[n];
  }
};

// `ort` is the runtime, `session` the loaded model
export const createFilter = (ort, session) => {
  const create = (shape) =>
    new ort.Tensor('float32', new Float32Array(shape.reduce((a, b) => a * b)), shape);
  const names = Object.keys(STATES);
  const erbNorm = Float32Array.from(parameters.erbNorm);
  const spectrumNorm = Float32Array.from(parameters.spectrumNorm);
  const input = new Float32Array(HOP + CHUNK);
  const output = new Float32Array(HOP + CHUNK);
  const erb = create([1, 1, FRAMES, BANDS]);
  const low = create([1, 2, FRAMES, LOW_BINS]);
  const spectrum = create([1, FRAMES, BINS, 2]);
  const power = new Float32Array(BINS);
  let states = Object.fromEntries(names.map((name) => [name, create(STATES[name])]));

  const describe = (frame) => {
    const offset = frame * BINS * 2;

    for (let bin = 0; bin < BINS; bin++) {
      power[bin] = spectrum.data[offset + bin * 2] ** 2 + spectrum.data[offset + bin * 2 + 1] ** 2;
    }

    for (let band = 0; band < BANDS; band++) {
      let sum = 1e-10;

      for (let bin = 0; bin < BINS; bin++) {
        sum += power[bin] * erbBands[bin * BANDS + band];
      }

      const level = Math.log(sum) * DECIBELS;

      erbNorm[band] = erbNorm[band] * KEEP + level * TAKE;
      erb.data[frame * BANDS + band] = (level - erbNorm[band]) * 0.025;
    }

    for (let bin = 0; bin < LOW_BINS; bin++) {
      spectrumNorm[bin] = spectrumNorm[bin] * KEEP + Math.sqrt(power[bin]) * TAKE;

      const gain = 1 / Math.sqrt(spectrumNorm[bin] + 1e-12);

      for (let part = 0; part < 2; part++) {
        low.data[(part * FRAMES + frame) * LOW_BINS + bin] =
          spectrum.data[offset + bin * 2 + part] * gain;
      }
    }
  };

  return async (chunk) => {
    input.copyWithin(0, CHUNK);
    input.set(chunk, HOP);

    for (let frame = 0; frame < FRAMES; frame++) {
      toSpectrum(input, frame * HOP, spectrum.data, frame * BINS * 2);
      describe(frame);
    }

    const results = await session.run({
      erb_feat: erb,
      spec_feat: low,
      spec_scaled: spectrum,
      ...states
    });
    const [cleaned, ...next] = session.outputNames.map((name) => results[name]);

    // in the order of the inputs, only called otherwise
    states = Object.fromEntries(names.map((name, index) => [name, next[index]]));

    output.copyWithin(0, CHUNK);
    output.fill(0, HOP);

    for (let frame = 0; frame < FRAMES; frame++) {
      addFromSpectrum(cleaned.data, frame * BINS * 2, output, frame * HOP);
    }

    return output.slice(0, CHUNK);
  };
};
