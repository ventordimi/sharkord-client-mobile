// The app's own screens, and the sheet with the menus, which is a webview of its own: it
// lies over the page of a server. As main.jsx of the desktop client.

import i18n from 'i18next';
import { createRoot } from 'react-dom/client';
import { initReactI18next } from 'react-i18next';
import '../../desktop/app/inject/microphone-rate.js';
import { start, state } from '../../desktop/ui/src/app-bridge';
import { startSharedSettings } from '../../desktop/ui/src/shared-settings';
import enCommon from '../../desktop/ui/vendor/sharkord/locales/en/common.json';
import enDialogs from '../../desktop/ui/vendor/sharkord/locales/en/dialogs.json';
import enSettings from '../../desktop/ui/vendor/sharkord/locales/en/settings.json';
import ruCommon from '../../desktop/ui/vendor/sharkord/locales/ru/common.json';
import ruDialogs from '../../desktop/ui/vendor/sharkord/locales/ru/dialogs.json';
import ruSettings from '../../desktop/ui/vendor/sharkord/locales/ru/settings.json';
import './index.css';
import { en, enInApp, ru, ruInApp } from './strings';

const LANGUAGE = 'sharkord-language';
const language = window.__sharkordLanguage;

// Sharkord's own screens ask whether they run in the desktop app
window.sharkordDesktop = { version: 1, connect: () => ({}) };
document.documentElement.lang = language;
localStorage.setItem(LANGUAGE, language);

await i18n.use(initReactI18next).init({
  lng: language,
  fallbackLng: 'en',
  defaultNS: 'app',
  interpolation: { escapeValue: false },
  resources: {
    ru: {
      app: ru,
      common: ruCommon,
      dialogs: { ...ruDialogs, ...ruInApp },
      settings: { ...ruSettings, ...ruInApp }
    },
    en: {
      app: en,
      common: enCommon,
      dialogs: { ...enDialogs, ...enInApp },
      settings: { ...enSettings, ...enInApp }
    }
  }
});

const render = (screen) => createRoot(document.getElementById('root')).render(screen);

const showMenu = async () => {
  document.documentElement.classList.add('is-see-through');

  const { Menu } = await import('./menu');

  render(<Menu />);
};

const showApp = async () => {
  await start();
  // the settings screens read what is stored when they are loaded
  startSharedSettings(state.get().shared);
  state.subscribe(() => {
    const { language: next } = state.get();

    if (next !== i18n.language) {
      document.documentElement.lang = next;
      localStorage.setItem(LANGUAGE, next);
      i18n.changeLanguage(next);
    }
  });

  const { App } = await import('./app');

  render(<App />);
};

const isMenu = window.__TAURI_INTERNALS__.metadata.currentWebview.label === 'menu';

await (isMenu ? showMenu : showApp)();
