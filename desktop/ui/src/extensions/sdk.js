// What parts of plugins for the app get from it. React and its kind are where
// the SDK of Sharkord has them too, a plugin must not bring its own.

import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import { applyAudioOutputDevice } from '@/helpers/audio-output';
import * as ui from '@sharkord/ui';
import i18n from 'i18next';
import * as i18next from 'i18next';
import * as React from 'react';
import * as ReactJSX from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import * as reactI18next from 'react-i18next';
import * as sonner from 'sonner';
import { createValue, setScreen, state } from '../app-bridge';
import { byApp } from '../menus';
import { openChat, selection } from '../messages/selection';
import { requestConfirmation } from '../sharkord/dialogs';
import { openCamera, openMicrophone } from './microphone';
import { shareScreen } from './screen';

export const SDK_VERSION = 1;

export const provideSdk = () => {
  window.__SHARKORD_REACT__ = React;
  window.__SHARKORD_REACT_JSX__ = ReactJSX;
  window.__SHARKORD_REACT_JSX_DEV__ = ReactJSX;
  window.__SHARKORD_REACT_DOM__ = ReactDOM;
  window.__SHARKORD_REACT_DOM_CLIENT__ = ReactDOMClient;
  window.__SHARKORD_APP__ = {
    version: SDK_VERSION,
    // by the name a plugin imports
    modules: {
      react: React,
      'react/jsx-runtime': ReactJSX,
      'react-dom': ReactDOM,
      i18next: { ...i18next, default: i18n },
      'react-i18next': reactI18next,
      sonner,
      '@sharkord/ui': ui,
      'sharkord-app': {
        createValue,
        // the settings, servers and screen of the app
        state,
        setScreen,
        // the conversation that is open in the messages
        selection,
        openChat,
        requestConfirmation,
        // in a menu, for what the app does itself
        byApp,
        useDevices,
        applyAudioOutputDevice,
        // these take the device settings
        openMicrophone,
        openCamera,
        shareScreen
      }
    }
  };
};
