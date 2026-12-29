import i18n from 'i18next';
import { createRoot } from 'react-dom/client';
import { initReactI18next } from 'react-i18next';
import enCommon from '../vendor/sharkord/locales/en/common.json';
import enDialogs from '../vendor/sharkord/locales/en/dialogs.json';
import enSettings from '../vendor/sharkord/locales/en/settings.json';
import ruCommon from '../vendor/sharkord/locales/ru/common.json';
import ruDialogs from '../vendor/sharkord/locales/ru/dialogs.json';
import ruSettings from '../vendor/sharkord/locales/ru/settings.json';
import '../../app/inject/microphone-rate.js';
import '../../app/inject/steady-focus.js';
import { watchTextMenu } from '../../app/inject/text-menu.js';
import { send, start, state } from './app-bridge';
import './index.css';
import { startSharedSettings } from './shared-settings';
import { en, enInApp, ru, ruInApp } from './strings';

const LANGUAGE = 'sharkord-language';
// from app/src/language.rs
const language = window.__sharkordLanguage;

// Sharkord's own screens ask whether they run in the desktop app
window.sharkordDesktop = { version: 1, connect: () => ({}) };
document.documentElement.lang = language;
localStorage.setItem(LANGUAGE, language);
watchTextMenu((menu) => send('show_text_menu', menu));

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

const showLetters = async () => {
  document.documentElement.classList.add('is-see-through');

  const { Letters } = await import('./letters');

  render(<Letters />);
};

const showPicker = async () => {
  document.documentElement.classList.add('is-see-through');
  await start();

  const { Picker } = await import('./picker');

  render(<Picker />);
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

const screens = { menu: showMenu, letters: showLetters, picker: showPicker };

await (screens[window.__TAURI_INTERNALS__.metadata.currentWebview.label] ?? showApp)();
