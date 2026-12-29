// The desktop client's app for a phone: the same blocks, one of them at a time. A chat
// covers the list it was opened from.

import { DevicesProvider } from '@/components/devices-provider';
import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import { cn, Toaster } from '@sharkord/ui';
import i18n from 'i18next';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { listen, send, setScreen, state } from '../../desktop/ui/src/app-bridge';
import {
  extensions as running,
  startExtensions,
  useExtensions
} from '../../desktop/ui/src/extensions';
import { Boundary } from '../../desktop/ui/src/extensions/boundary';
import { findOwner } from '../../desktop/ui/src/extensions/messages';
import { Messages } from '../../desktop/ui/src/messages';
import { startSaved } from '../../desktop/ui/src/messages/saved';
import { openChat, selection } from '../../desktop/ui/src/messages/selection';
import { startNotices } from '../../desktop/ui/src/notices';
import { Rail } from '../../desktop/ui/src/rail';
import {
  AddServer,
  Connecting,
  Connection,
  Unreachable,
  Welcome
} from '../../desktop/ui/src/screens';
import { connectDevices } from '../../desktop/ui/src/shared-settings';
import { Dialogs } from '../../desktop/ui/src/sharkord/dialogs';
import { useAppState } from '../../desktop/ui/src/use-app-state';
import { Settings } from './settings';

const LAYERS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
const PANEL_BACK = 'aside button:has(> svg.lucide-chevron-left)';

const closeChat = () => selection.set(null);
const isChatOpen = () => !!selection.get()?.serverId;

// the back button of the phone. `true` when there was something to go back from
window.__sharkordBack = () => {
  if (document.querySelector(LAYERS)) {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    );

    return true;
  }

  const { screen } = state.get();

  if (screen === 'messages') {
    const panel = document.querySelector(PANEL_BACK);
    const hadChat = isChatOpen();

    if (hadChat) {
      closeChat();
    } else {
      panel?.click();
    }

    return hadChat || !!panel;
  }

  if (screen !== 'none') {
    setScreen('none');

    return true;
  }

  return false;
};

const tellSaved = (error) =>
  error
    ? toast.error(i18n.t('failed', { reason: String(error?.message ?? error) }))
    : toast.success(i18n.t('savedDone'));

// no notifications of the chat one is looking at
const tellOpenChat = () => {
  const open = selection.get();

  send('phone_open_chat', { chat: open?.serverId ? `${open.serverId}:${open.userId}` : null });
};

const MessagesOnPhone = ({ app }) => {
  const { t } = useTranslation();
  const selected = useSyncExternalStore(selection.subscribe, selection.get);
  const isOpen = !!selected?.serverId;
  // the page of a server has a button of its own for this, once it is there
  const isOfPlugin = !!findOwner(selected?.serverId);

  return (
    <div className={cn('messages h-full', isOpen && 'is-open', isOfPlugin && 'is-plugin')}>
      <Messages app={app} />
      {isOpen && (
        <button
          aria-label={t('back')}
          className="messages-back fixed top-0 left-0 z-30 flex size-12 items-center justify-center md:hidden"
          onClick={closeChat}
        >
          <ArrowLeft className="size-5" />
        </button>
      )}
    </div>
  );
};

const SCREENS = {
  'add-server': AddServer,
  connection: Connection,
  settings: Settings,
  messages: MessagesOnPhone
};

const findScreen = ({ screen, servers, selectedId }) => {
  if (SCREENS[screen]) {
    return SCREENS[screen];
  }

  const selected = servers.find(({ id }) => id === selectedId);

  if (!selected) {
    return Welcome;
  }

  // the server's page covers everything but the rail then
  if (selected.status === 'ready') {
    return null;
  }

  return selected.status === 'unreachable' ? Unreachable : Connecting;
};

// the bars of the phone take the colour of the list of servers
const readBarColor = () => {
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const style = getComputedStyle(document.querySelector('nav') ?? document.body);

  canvas.fillStyle = style.backgroundColor;
  canvas.fillRect(0, 0, 1, 1);

  const [red, green, blue] = canvas.getImageData(0, 0, 1, 1).data;

  return red * 65536 + green * 256 + blue;
};

const DevicesConnection = () => {
  const { saveDevices } = useDevices();

  useEffect(() => connectDevices(saveDevices), [saveDevices]);

  return null;
};

export const App = () => {
  const app = useAppState();
  const extensions = useExtensions();
  const Screen = findScreen(app);

  // plugins run whatever is on the screen
  useEffect(() => {
    startNotices();
    startSaved({ getExtensions: running.get, onSaved: tellSaved });
    selection.subscribe(tellOpenChat);
    startExtensions().catch((error) => console.error('no plugins in the app', error));
  }, []);

  useEffect(() => {
    const stops = [
      // the page of a server went back to the list
      listen('close-chat', closeChat),
      // a notification was tapped
      listen('open-chat', ({ payload }) => openChat(payload))
    ];

    return () => stops.forEach((stop) => stop.then((end) => end()));
  }, []);

  // a theme is there a moment after its setting
  useEffect(() => {
    const timer = setTimeout(() => send('set_bar_color', { color: readBarColor() }), 100);

    return () => clearTimeout(timer);
  }, [app.shared, app.screen]);

  return (
    <DevicesProvider>
      <DevicesConnection />
      {extensions.map(
        ({ id, version, parts: { Background } }) =>
          Background && (
            <Boundary key={`${id} ${version}`} isSilent>
              <Background />
            </Boundary>
          )
      )}
      <div className="flex h-full">
        {app.screen !== 'settings' && <Rail app={app} />}
        <main className="min-w-0 flex-1">{Screen && <Screen app={app} />}</main>
      </div>
      <Dialogs />
      <Toaster position="top-center" />
    </DevicesProvider>
  );
};
