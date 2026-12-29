// The screens of the desktop client, with a few of them made for a phone. What stands in
// for what is in REPLACED, everything else is taken from ../desktop as it is.

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react-swc';
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { sharkord } from '../desktop/ui/sharkord-modules.js';

const here = import.meta.dirname;
const desktop = resolve(here, '../desktop');
const assets = resolve(here, '../app/src/main/assets');

// parts of Sharkord's client that the app has its own way, as in desktop/ui/vite.config.js
const FEATURES = [
  'features',
  'i18n',
  'lib/trpc',
  'components/voice-provider',
  'components/fullscreen-image',
  'components/dialogs/dialogs'
];

// screens of the desktop client that are different on a phone
const REPLACED = {
  [resolve(desktop, 'ui/src/settings/index.jsx')]: resolve(here, 'src/settings.jsx')
};

const phoneScreens = {
  name: 'phone-screens',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!source.startsWith('.')) {
      return undefined;
    }

    const found = await this.resolve(source, importer, { ...options, skipSelf: true });

    return found && REPLACED[found.id];
  }
};

const cut = (code, end, file) => {
  const index = code.indexOf(end);

  if (index === -1) {
    throw new Error(`${file} changed, look at vite.config.js`);
  }

  return code.slice(0, index);
};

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

    if (id.endsWith('app/inject/screen-share.js')) {
      return "export const shareScreen = () => Promise.reject(new Error('not on a phone'));";
    }

    // what the menu has, it looks different here
    if (id.endsWith('desktop/ui/src/menu.jsx')) {
      return `${cut(code, 'const CLOSE_DELAY_MS', 'menu.jsx')}\nexport { ITEMS, TIMES };`;
    }

    if (id.endsWith('vendor/themes/plugin.js')) {
      return `${cut(code, 'const ITEM = ', 'the Themes plugin')}\nexport { animCss, apply, applyAnim, allThemes, buildPanel, cssFor, getAnim, getId };`;
    }
  }
};

// the scripts for the pages of the servers go along as they are
const injected = {
  name: 'injected-scripts',
  closeBundle() {
    const target = resolve(assets, 'inject');

    mkdirSync(target, { recursive: true });

    for (const folder of [resolve(desktop, 'app/inject'), resolve(here, 'inject')]) {
      for (const name of readdirSync(folder).filter((file) => file.endsWith('.js'))) {
        copyFileSync(resolve(folder, name), resolve(target, name));
      }
    }
  }
};

export default defineConfig({
  root: here,
  publicDir: resolve(desktop, 'ui/public'),
  plugins: [
    phoneScreens,
    asModules,
    sharkord({ replaced: FEATURES, features: resolve(desktop, 'ui/src/sharkord/features.jsx') }),
    react(),
    tailwindcss(),
    injected
  ],
  build: {
    target: 'chrome120',
    outDir: resolve(assets, 'ui'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    assetsInlineLimit: (path) => (path.endsWith('.js') ? false : undefined)
  }
});
