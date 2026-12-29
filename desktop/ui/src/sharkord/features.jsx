// Stands in for the client's Redux features. The settings screens are the
// client's own, but there is no server behind them here.

import { enUS, ru } from 'date-fns/locale';
import { useSyncExternalStore } from 'react';

const MIC_MODE = 'sharkord-mic-mode';
const OPEN = 'open';
// in bits per second, the default of a server
const SETTINGS = { webRtcSimulcastEnabled: true, webRtcMaxBitrate: 30_000_000 };
const VOICE_STATE = { micMuted: false, soundMuted: false };
const NOTHING = {};

const listeners = new Set();

const subscribe = (listener) => {
  listeners.add(listener);

  return () => listeners.delete(listener);
};

export const micModeChanged = () => listeners.forEach((listener) => listener());

export const setMicMode = (mode) => {
  localStorage.setItem(MIC_MODE, mode);
  micModeChanged();
};

export const useMicMode = () =>
  useSyncExternalStore(subscribe, () => localStorage.getItem(MIC_MODE) ?? OPEN);

export * from './dialogs';
export * from './noise-filter';
export * from './plugins';

export const SUPPORTED_LANGUAGES = [
  { code: 'ru', dateLocale: ru },
  { code: 'en', dateLocale: enUS }
];

export const FullScreenImage = (props) => <img {...props} />;

export const useHotkeysEnabled = () => true;
export const usePublicServerSettings = () => SETTINGS;
export const useOwnVoiceState = () => VOICE_STATE;
export const useCurrentVoiceChannelId = () => undefined;
export const getVoiceControlsBridge = () => undefined;
export const usePluginNames = () => NOTHING;
export const useModViewOpen = () => ({ isOpen: false });
