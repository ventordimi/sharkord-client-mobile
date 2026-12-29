// What app/inject/screen-share.js knows of the app, in the app's own screens.

import { invoke, send, state } from '../app-bridge';

export const host = {
  config: {
    captureUrl: 'http://capture.localhost',
    // on Linux Chromium has the picture and a picker of its own
    get capturesPicture() {
      return state.get().hasPicker;
    }
  },
  invoke,
  send
};
