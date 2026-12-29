import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react-swc';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { sharkord } from './sharkord-modules.js';

const here = import.meta.dirname;
// the store, the calls and the translations of the client, which the app has its own way
const REPLACED = [
  'features',
  'i18n',
  'lib/trpc',
  'components/voice-provider',
  'components/fullscreen-image',
  'components/dialogs/dialogs'
];

// files written as part of a page's script or as a plugin, used as modules here
const asModules = {
  name: 'scripts-as-modules',
  enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('app/inject/noise-filter.js')) {
      return `${code}\nexport { createNoiseFilter };`;
    }

    if (id.endsWith('app/inject/shared-settings.js')) {
      return `${code}\nexport { createSharedSettings };`;
    }

    // plugins of the app share a screen the same way
    if (id.endsWith('app/inject/screen-share.js')) {
      return code.replace(
        'const host = window.__sharkordHost;',
        "import { host } from '/src/extensions/share-host.js';"
      );
    }

    if (id.endsWith('app/inject/text-menu.js')) {
      return `${code}\nexport { watchTextMenu };`;
    }

    if (id.endsWith('vendor/themes/plugin.js')) {
      const end = code.indexOf('const ITEM = ');

      if (end === -1) {
        throw new Error('the Themes plugin changed, check where its settings end');
      }

      return `${code.slice(0, end)}\nexport { animCss, apply, applyAnim, allThemes, buildPanel, cssFor, getAnim, getId };`;
    }
  }
};

export default defineConfig({
  plugins: [
    asModules,
    sharkord({ replaced: REPLACED, features: resolve(here, 'src/sharkord/features.jsx') }),
    react(),
    tailwindcss()
  ],
  build: {
    target: 'chrome120',
    chunkSizeWarningLimit: 2000,
    // the app allows no scripts in addresses, and the client has some that are
    // small enough to end up there
    assetsInlineLimit: (path) => (path.endsWith('.js') ? false : undefined)
  },
  server: { port: 5190, fs: { allow: ['..'] } }
});
