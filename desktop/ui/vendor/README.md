# Taken over

- `sharkord/` comes from [Sharkord](https://github.com/Sharkord/sharkord) (MIT, see
  `sharkord/LICENSE`), commit 29a96fe: the device, screen sharing and hotkey settings of
  the client, its plugin screens and its UI components. The files are unchanged except for:
  - `client/components/screen-share-settings/index.tsx`: the options the app decides itself
    are gone (resolution, frame rate, own audio), with their alerts
  - the settings are saved as they change: no save bar, no question on leaving
  - the device settings and `client/types.ts`: DPDFNet is one more noise suppression
  - `client/components/server-screens/server-settings/plugins`: the catalog and the upload
    go through the app, a plugin has no page of settings
  What they expect of the client's store is in `src/sharkord/features.jsx`.
- `themes/plugin.js` is the client part of the Themes plugin 1.3.2, unchanged.
  `vite.config.js` cuts off the part that adds a tab to a server's settings.
