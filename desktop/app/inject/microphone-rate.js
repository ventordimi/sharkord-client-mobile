// The RNNoise of the client works at 48 kHz and gives up at any other rate, and
// the client then sends the microphone with all its noise, without a word. The
// rate is that of the headphones when the noise gate comes first (44.1 kHz or
// 16 kHz for many with Bluetooth), or that of the microphone. So both are at 48
// here, the engine converts what comes in and goes out. Also used by the app's
// own screens.

const MICROPHONE_RATE = 48_000;

window.AudioContext = new Proxy(window.AudioContext, {
  construct(target, [options], newTarget) {
    return Reflect.construct(
      target,
      [{ ...options, sampleRate: options?.sampleRate ?? MICROPHONE_RATE }],
      newTarget
    );
  }
});

if (navigator.mediaDevices?.getUserMedia) {
  const { mediaDevices } = navigator;
  const getUserMedia = mediaDevices.getUserMedia.bind(mediaDevices);

  mediaDevices.getUserMedia = async (constraints) => {
    const stream = await getUserMedia(constraints);

    for (const track of stream.getAudioTracks()) {
      const getSettings = track.getSettings.bind(track);

      // what the filter is going to get, it makes its context of this
      track.getSettings = () => ({ ...getSettings(), sampleRate: MICROPHONE_RATE });
    }

    return stream;
  };
}
