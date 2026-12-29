import { DevicesProvider } from '@/components/devices-provider';
import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import { Toaster } from '@sharkord/ui';
import i18n from 'i18next';
import { useEffect, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { offers, send, setScreen } from './app-bridge';
import { extensions as running, startExtensions, useExtensions } from './extensions';
import { Boundary } from './extensions/boundary';
import { findOwner } from './extensions/messages';
import { Messages } from './messages';
import { startSaved } from './messages/saved';
import { selection } from './messages/selection';
import { startNotices } from './notices';
import { Rail } from './rail';
import { AddServer, Connecting, Connection, Unreachable, Welcome } from './screens';
import { Settings } from './settings';
import { connectDevices } from './shared-settings';
import { SoundChoice } from './sound-choice';
import { Dialogs } from './sharkord/dialogs';
import { useAppState } from './use-app-state';

const SCREENS = {
  'add-server': AddServer,
  connection: Connection,
  settings: Settings,
  messages: Messages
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

const tellSaved = (error) =>
  error
    ? toast.error(i18n.t('failed', { reason: String(error?.message ?? error) }))
    : toast.success(i18n.t('savedDone'));

const DevicesConnection = () => {
  const { saveDevices } = useDevices();

  useEffect(() => connectDevices(saveDevices), [saveDevices]);

  return null;
};

export const App = () => {
  const app = useAppState();
  const extensions = useExtensions();
  // only on Linux, elsewhere the picker's window has them
  const sounds = useSyncExternalStore(offers.subscribe, offers.get)?.filter(
    ({ isSound }) => isSound
  );
  const Screen = findScreen(app);
  const isRailShown = !app.railHidden || app.screen !== 'none';

  useEffect(() => {
    const onKeyDown = ({ key, defaultPrevented }) => {
      // a dialog closes itself first
      if (key !== 'Escape' || defaultPrevented || document.querySelector('[role="dialog"]')) {
        return;
      }

      // in a chat it cancels an answer or a change
      const isInChat = app.screen === 'messages' && !!findOwner(selection.get()?.serverId);

      if (['add-server', 'connection', 'messages'].includes(app.screen) && !isInChat) {
        setScreen('none');
      }
    };

    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);
  }, [app.screen]);

  // plugins run whatever is on the screen
  useEffect(() => {
    startNotices();
    startSaved({ getExtensions: running.get, onSaved: tellSaved });
    startExtensions().catch((error) => console.error('no plugins in the app', error));
  }, []);

  // a click in the app's own screens closes an open menu
  useEffect(() => {
    const closeMenu = () => send('close_menu');

    // the keys stay with the window when a system gives the menu none
    const onKeyDown = ({ key }) => key === 'Escape' && closeMenu();

    window.addEventListener('pointerdown', closeMenu, true);
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      window.removeEventListener('pointerdown', closeMenu, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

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
        {isRailShown && <Rail app={app} />}
        <main className="min-w-0 flex-1">
          {sounds?.length ? <SoundChoice all={sounds} /> : Screen && <Screen app={app} />}
        </main>
      </div>
      <Dialogs />
      <Toaster />
    </DevicesProvider>
  );
};
