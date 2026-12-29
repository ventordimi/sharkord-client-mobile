// The app's own noise suppression in the microphone test.

import { createNoiseFilter } from '../../../app/inject/noise-filter.js';

const filter = createNoiseFilter('');

export const createDpdfnetChain = async (stream) => {
  const [outputTrack] = (await filter(stream)).getAudioTracks();

  // the test closes these when it is over
  return { outputTrack, contexts: [{ close: () => outputTrack.stop() }] };
};
