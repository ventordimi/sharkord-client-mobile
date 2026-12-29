import { createDtlnChain } from '@/helpers/audio-worklet/dtln-worklet';
import { createRnnoiseChain } from '@/helpers/audio-worklet/rnnoise-worklet';
import { createDpdfnetChain } from '@/features/noise-filter';
import { NoiseSuppression } from '@/types';

export type TNsChain = {
  outputTrack: MediaStreamTrack;
  contexts: AudioContext[];
};

const createNsChain = async (
  noiseSuppression: NoiseSuppression,
  stream: MediaStream
): Promise<TNsChain> => {
  switch (noiseSuppression) {
    case NoiseSuppression.DTLN:
      return createDtlnChain(stream);
    case NoiseSuppression.RNNOISE:
      return createRnnoiseChain(stream);
    case NoiseSuppression.DPDFNET:
      return createDpdfnetChain(stream);
    default:
      throw new Error(`no ns chain for ${noiseSuppression}`);
  }
};

export { createNsChain };
