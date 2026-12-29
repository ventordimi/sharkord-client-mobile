// The microphone as the device settings want it, with the same filters as in
// the calls of a server.

import {
  MICROPHONE_GATE_CLOSE_HOLD_MS,
  MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
} from '@/helpers/audio-gate';
import { createNoiseGateWorkletNode } from '@/helpers/audio-worklet/noise-gate-worklet';
import { createNsChain } from '@/helpers/audio-worklet/ns-worklet';
import { NoiseSuppression } from '@/types';

const FILTERS = [NoiseSuppression.RNNOISE, NoiseSuppression.DTLN, NoiseSuppression.DPDFNET];

const exactly = (id) => (id && id !== 'default' ? { exact: id } : undefined);

const toConstraints = (devices) => ({
  deviceId: exactly(devices.microphoneId),
  autoGainControl: devices.autoGainControl,
  echoCancellation: devices.echoCancellation,
  noiseSuppression: devices.noiseSuppression === NoiseSuppression.STANDARD,
  sampleRate: devices.noiseSuppression === NoiseSuppression.DTLN ? 16_000 : 48_000,
  channelCount: devices.stereoInput ? 2 : 1
});

// an unplugged device gives way to the default one
export const open = async (kind, constraints) => {
  try {
    return await navigator.mediaDevices.getUserMedia({ [kind]: constraints });
  } catch (error) {
    if (!constraints.deviceId || error.name === 'NotAllowedError') {
      throw error;
    }

    return navigator.mediaDevices.getUserMedia({ [kind]: { ...constraints, deviceId: undefined } });
  }
};

export const openMicrophone = async (devices) => {
  const stream = await open('audio', toConstraints(devices));
  const contexts = [];
  let [track] = stream.getAudioTracks();

  if (FILTERS.includes(devices.noiseSuppression)) {
    try {
      const chain = await createNsChain(devices.noiseSuppression, stream);

      contexts.push(...chain.contexts);
      track = chain.outputTrack;
    } catch (error) {
      console.warn('the noise filter is unavailable', error);
    }
  }

  if (devices.noiseGateEnabled) {
    try {
      const context = new AudioContext();
      const output = context.createMediaStreamDestination();

      contexts.push(context);

      const gate = await createNoiseGateWorkletNode(context, {
        enabled: true,
        thresholdDb: devices.noiseGateThresholdDb ?? MICROPHONE_GATE_DEFAULT_THRESHOLD_DB,
        holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
      });

      context
        .createMediaStreamSource(new MediaStream([track]))
        .connect(gate)
        .connect(output);
      [track] = output.stream.getAudioTracks();
    } catch (error) {
      console.warn('the noise gate is unavailable', error);
    }
  }

  return {
    track,
    close: () => {
      track.stop();
      stream.getTracks().forEach((raw) => raw.stop());
      contexts.forEach((context) => context.state !== 'closed' && context.close());
    }
  };
};

const ASPECT = 16 / 9;

export const openCamera = async (devices) => {
  const height = Number.parseInt(devices.webcamResolution, 10) || 720;
  const stream = await open('video', {
    deviceId: exactly(devices.webcamId),
    height: { ideal: height },
    width: { ideal: Math.round(height * ASPECT) },
    frameRate: { ideal: devices.webcamFramerate || 30 }
  });

  return stream.getVideoTracks()[0];
};
