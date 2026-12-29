import { SettingsShell } from '@/components/server-screens/settings-shell';
import { Devices } from '@/components/server-screens/user-settings/devices';
import { ArrowLeftRight, Blocks, Headphones, Keyboard, Monitor, Palette, Rocket } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { setScreen } from '../app-bridge';
import { useExtensions } from '../extensions';
import { Boundary } from '../extensions/boundary';
import { Hotkeys } from './hotkeys';
import { Launch } from './launch';
import { Plugins } from './plugins';
import { ScreenSharing } from './screen-sharing';
import { Themes } from './themes';
import { Transfer } from './transfer';

const close = () => setScreen('none');

export const Settings = () => {
  const { t } = useTranslation();
  const { t: tSettings } = useTranslation('settings');
  const extensions = useExtensions();
  const entries = useMemo(
    () => [
      { id: 'launch', label: t('tabLaunch'), icon: Rocket, content: <Launch /> },
      ...extensions
        .filter(({ parts }) => parts.settings)
        .map(({ id, parts: { settings } }) => ({
          id,
          label: settings.label(),
          icon: settings.icon ?? Blocks,
          content: (
            <Boundary>
              <settings.Content />
            </Boundary>
          )
        })),
      { id: 'devices', label: t('tabDevices'), icon: Headphones, content: <Devices /> },
      { id: 'screen', label: t('tabScreen'), icon: Monitor, content: <ScreenSharing /> },
      { id: 'hotkeys', label: t('tabHotkeys'), icon: Keyboard, content: <Hotkeys /> },
      { id: 'themes', label: t('tabThemes'), icon: Palette, content: <Themes /> },
      { id: 'plugins', label: tSettings('pluginsTab'), icon: Blocks, content: <Plugins /> },
      { id: 'transfer', label: t('tabTransfer'), icon: ArrowLeftRight, content: <Transfer /> }
    ],
    [t, tSettings, extensions]
  );

  return <SettingsShell title={t('settings')} close={close} entries={entries} />;
};
