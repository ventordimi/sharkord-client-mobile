// Screen sharing through the app's own capture instead of the webview's.
//
// The webview captures windows with an API that has Windows 10 draw a yellow
// border around them, and its sound contains the call itself. So
// getDisplayMedia asks the app for a source and builds the stream from the
// frames and sound the app delivers (crates/capture). Quality and sound are
// chosen in the app's picker as well, whatever the page asks for.
//
// On Linux the picture comes from Chromium, which has no sound there. The app
// adds it, of the program that is chosen in its picker.

const host = window.__sharkordHost;
const mediaDevices = navigator.mediaDevices;

const HEADER_SIZE = 32;
const SAMPLE_RATE = 48_000;

// sound arrives in uneven portions, this much is kept back to play it evenly
const BUFFER_FRAMES = SAMPLE_RATE * 0.06;
const MAX_BUFFER_FRAMES = SAMPLE_RATE * 0.25;

const NOTHING_NEW = 204;

// the colours src/frame.rs in crates/capture converts to
const COLOR_SPACE = {
  primaries: 'bt709',
  transfer: 'bt709',
  matrix: 'bt709',
  fullRange: false
};

const PLAYER = `
registerProcessor('share-player', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunks = [];
    this.offset = 0;
    this.queued = 0;
    this.isPlaying = false;
    this.port.onmessage = ({ data }) => {
      const samples = new Int16Array(data);

      this.chunks.push(samples);
      this.queued += samples.length / 2;

      // too much piled up, go on with what is new
      while (this.queued > ${MAX_BUFFER_FRAMES} && this.chunks.length > 1) {
        this.drop();
      }
    };
  }

  drop() {
    this.queued -= (this.chunks.shift().length - this.offset) / 2;
    this.offset = 0;
  }

  process(_, [[left, right]]) {
    this.isPlaying ||= this.queued >= ${BUFFER_FRAMES};

    for (let frame = 0; this.isPlaying && frame < left.length; frame++) {
      const chunk = this.chunks[0];

      if (!chunk) {
        this.isPlaying = false;
        break;
      }

      left[frame] = chunk[this.offset] / 32768;
      right[frame] = chunk[this.offset + 1] / 32768;
      this.offset += 2;
      this.queued -= 1;

      if (this.offset >= chunk.length) {
        this.chunks.shift();
        this.offset = 0;
      }
    }

    return true;
  }
});
`;

const isCursorWanted = ({ video }) => {
  const cursor = video?.cursor;

  return (cursor?.exact ?? cursor?.ideal ?? cursor) !== 'never';
};

// asks for data until the share is over or the client stopped the track
const collect = async (track, getPath, take) => {
  try {
    while (track.readyState === 'live') {
      const response = await fetch(`${host.config.captureUrl}/${getPath()}`);

      if (response.status === NOTHING_NEW) {
        continue;
      }

      if (!response.ok) {
        break;
      }

      await take(await response.arrayBuffer());
    }
  } catch (error) {
    // a track the client stopped takes nothing anymore, the usual end of a share
    if (track.readyState === 'live') {
      console.warn('[sharkord app] the share was interrupted', error);
    }
  }

  const wasLive = track.readyState === 'live';

  track.stop();

  // stop() tells nobody, but the client has to learn that the window is gone
  if (wasLive) {
    track.dispatchEvent(new Event('ended'));
  }
};

const createVideoTrack = (key) => {
  const track = new MediaStreamTrackGenerator({ kind: 'video' });
  const writer = track.writable.getWriter();
  let after = 0;

  const takeFrame = async (buffer) => {
    const header = new DataView(buffer);

    after = Number(header.getBigUint64(0, true));

    const frame = new VideoFrame(new Uint8Array(buffer, HEADER_SIZE), {
      format: 'NV12',
      timestamp: Number(header.getBigUint64(8, true)),
      codedWidth: header.getUint32(16, true),
      codedHeight: header.getUint32(20, true),
      colorSpace: COLOR_SPACE,
      transfer: [buffer]
    });

    try {
      await writer.write(frame);
    } finally {
      // closed already when the track took it
      frame.close();
    }
  };

  const done = collect(track, () => `${key}/video?after=${after}`, takeFrame);

  return { track, done };
};

const createAudioTrack = async (key) => {
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  const module = URL.createObjectURL(new Blob([PLAYER], { type: 'text/javascript' }));

  try {
    await context.audioWorklet.addModule(module);
    await context.resume();
  } catch (error) {
    await context.close();

    throw error;
  } finally {
    URL.revokeObjectURL(module);
  }

  const player = new AudioWorkletNode(context, 'share-player', {
    numberOfInputs: 0,
    outputChannelCount: [2]
  });
  const output = context.createMediaStreamDestination();

  player.connect(output);

  const [track] = output.stream.getAudioTracks();
  const done = collect(
    track,
    () => `${key}/audio`,
    (buffer) => player.port.postMessage(buffer, [buffer])
  );

  done.then(() => context.close());

  return { track, done };
};

const shareScreen = async (constraints = {}) => {
  const share = await host.invoke('share_start', {
    hasCursor: isCursorWanted(constraints)
  });

  if (!share) {
    // what a browser throws when the picker is closed
    throw new DOMException('Permission denied by user', 'NotAllowedError');
  }

  const video = createVideoTrack(share.key);

  video.done.then(() => host.send('share_stop', { key: share.key }));

  const tracks = [video.track];

  if (share.hasAudio) {
    try {
      tracks.push((await createAudioTrack(share.key)).track);
    } catch (error) {
      console.warn('[sharkord app] sharing without sound', error);
    }
  }

  return new MediaStream(tracks);
};

const nativeShare = mediaDevices?.getDisplayMedia.bind(mediaDevices);

const addSound = async (constraints = {}) => {
  // Chromium's own sound would have the call in it
  // and it would offer its tabs first
  const video = { displaySurface: 'monitor', ...constraints.video };
  const stream = await nativeShare({ ...constraints, video, audio: false });

  if (!constraints.audio) {
    return stream;
  }

  try {
    const share = await host.invoke('share_start', { hasCursor: true });
    const [picture] = stream.getVideoTracks();

    if (share) {
      const { track, done } = await createAudioTrack(share.key);
      const end = () => {
        track.stop();
        host.send('share_stop', { key: share.key });
      };

      stream.addTrack(track);
      done.then(end);
      picture.addEventListener('ended', end);

      // it was ended while the sound was chosen
      if (picture.readyState !== 'live') {
        end();
      }
    }
  } catch (error) {
    console.warn('[sharkord app] sharing without sound', error);
  }

  return stream;
};

if (host.config.captureUrl && mediaDevices) {
  mediaDevices.getDisplayMedia = host.config.capturesPicture ? shareScreen : addSound;
}
