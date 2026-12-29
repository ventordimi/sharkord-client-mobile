// The noise suppression the client does not have, DPDFNet. The client passes a
// kind it does not know on as "none", so its microphone comes unfiltered and
// is filtered here. Also used by the app's own settings, for the microphone
// test, see ui/src/sharkord/noise-filter.js. The filter itself is in ui/src/noise-filter.

const KIND = 'dpdfnet';
const START_TIMEOUT_MS = 15_000;

const isChosen = () => {
  try {
    const settings = JSON.parse(localStorage.getItem('sharkord-devices-settings'));

    return settings?.noiseSuppression === KIND;
  } catch {
    return false;
  }
};

const createNoiseFilter = (filesUrl) => {
  const load = async (name) => {
    const response = await fetch(`${filesUrl}/noise-filter/${name}`);

    if (!response.ok) {
      throw new Error(`${name}: ${response.status}`);
    }

    return response;
  };
  const toUrl = async (name) =>
    URL.createObjectURL(new Blob([await (await load(name)).text()], { type: 'text/javascript' }));

  let files;

  // once per page, they are large
  const loadFiles = () => {
    files ??= Promise.all([
      toUrl('worker.js'),
      toUrl('worklet.js'),
      load('runtime.wasm').then((response) => response.arrayBuffer()),
      load('dpdfnet.onnx').then((response) => response.arrayBuffer())
    ]).catch((error) => {
      files = undefined;

      throw error;
    });

    return files;
  };

  const start = (worker, message, transfer) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('it does not start')), START_TIMEOUT_MS);

      worker.onmessage = ({ data }) => {
        clearTimeout(timer);

        if (data.isReady) {
          resolve();
        } else {
          reject(new Error(data.error));
        }
      };
      worker.onerror = ({ message: reason }) => reject(new Error(reason));
      worker.postMessage(message, transfer);
    });

  return async (stream) => {
    const [workerUrl, workletUrl, runtime, model] = await loadFiles();
    const [raw] = stream.getAudioTracks();
    const worker = new Worker(workerUrl, { type: 'module' });
    const context = new AudioContext({ sampleRate: 16_000 });
    const { port1, port2 } = new MessageChannel();

    const end = () => {
      raw.stop();
      worker.terminate();

      if (context.state !== 'closed') {
        context.close();
      }
    };

    try {
      await Promise.all([
        start(worker, { runtime, model, port: port1 }, [port1]),
        context.audioWorklet.addModule(workletUrl)
      ]);

      const node = new AudioWorkletNode(context, 'noise-filter', {
        channelCount: 1,
        channelCountMode: 'explicit'
      });
      const destination = new MediaStreamAudioDestinationNode(context, { channelCount: 1 });

      node.port.postMessage(port2, [port2]);
      context
        .createMediaStreamSource(new MediaStream([raw]))
        .connect(node)
        .connect(destination);
      await context.resume();

      const [track] = destination.stream.getAudioTracks();
      const { stop } = track;

      // it stands in for the microphone, which stays open until it is stopped
      Object.defineProperties(track, {
        label: { value: raw.label },
        getSettings: { value: () => raw.getSettings() },
        stop: {
          value() {
            stop.call(track);
            end();
          }
        }
      });
      raw.addEventListener('ended', () => {
        track.stop();
        track.dispatchEvent(new Event('ended'));
      });

      return new MediaStream([track, ...stream.getVideoTracks()]);
    } catch (error) {
      worker.terminate();
      context.close();

      throw error;
    }
  };
};

const useNoiseFilter = (filesUrl) => {
  const { mediaDevices } = navigator;

  if (!mediaDevices?.getUserMedia) {
    return;
  }

  const original = mediaDevices.getUserMedia.bind(mediaDevices);
  const filter = createNoiseFilter(filesUrl);

  mediaDevices.getUserMedia = async (constraints) => {
    const stream = await original(constraints);

    // the client says so for the call and the test only
    if (constraints?.audio?.noiseSuppression !== false || !isChosen()) {
      return stream;
    }

    try {
      return await filter(stream);
    } catch (error) {
      console.error('[sharkord app] the noise filter is unavailable', error);

      return stream;
    }
  };
};

if (window.__sharkordHost) {
  useNoiseFilter(window.__sharkordHost.config.filesUrl);
}
