// Collects the microphone into portions for the filter and plays what comes
// back. 16 kHz, see ui/src/noise-filter.

const CHUNK = 320;
// kept back, portions do not return evenly
const RESERVE = 160;
const MOST = CHUNK * 6;

registerProcessor(
  'noise-filter',
  class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.chunk = new Float32Array(CHUNK);
      this.filled = 0;
      this.queue = [];
      this.queued = 0;
      this.offset = 0;
      this.isPlaying = false;
      this.port.onmessage = ({ data: port }) => {
        this.filter = port;
        port.onmessage = ({ data }) => this.take(data);
      };
    }

    take(samples) {
      this.queue.push(samples);
      this.queued += samples.length;

      // it could not keep up for a while, the voice must not stay behind
      while (this.queued > MOST) {
        this.queued -= this.queue.shift().length - this.offset;
        this.offset = 0;
      }
    }

    process([[input]], [[output]]) {
      for (let index = 0; input && index < input.length; index++) {
        this.chunk[this.filled++] = input[index];

        if (this.filled === CHUNK) {
          this.filter?.postMessage(this.chunk, [this.chunk.buffer]);
          this.chunk = new Float32Array(CHUNK);
          this.filled = 0;
        }
      }

      this.isPlaying ||= this.queued >= CHUNK + RESERVE;

      for (let index = 0; this.isPlaying && index < output.length; index++) {
        const [samples] = this.queue;

        if (!samples) {
          this.isPlaying = false;
          break;
        }

        output[index] = samples[this.offset++];
        this.queued -= 1;

        if (this.offset === samples.length) {
          this.queue.shift();
          this.offset = 0;
        }
      }

      return true;
    }
  }
);
