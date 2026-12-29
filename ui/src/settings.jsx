// The settings of the app. No hotkeys and no sharing of the screen on a phone, the rest is
// what the desktop client has.

import { SettingsShell } from '@/components/server-screens/settings-shell';
import { Devices } from '@/components/server-screens/user-settings/devices';
import { ArrowLeftRight, Blocks, ChartPie, Headphones, Palette, Smartphone } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { setScreen } from '../../desktop/ui/src/app-bridge';
import { useExtensions } from '../../desktop/ui/src/extensions';
import { Boundary } from '../../desktop/ui/src/extensions/boundary';
import { Plugins } from '../../desktop/ui/src/settings/plugins';
import { Themes } from '../../desktop/ui/src/settings/themes';
import { Phone } from './phone-settings';
import { Transfer } from './scan';
import { Storage } from './storage';

const close = () => setScreen('none');

export const Settings = () => {
  const { t } = useTranslation();
  const { t: tSettings } = useTranslation('settings');
  const extensions = useExtensions();
  const entries = useMemo(
    () => [
      { id: 'phone', label: t('tabPhone'), icon: Smartphone, content: <Phone /> },
      { id: 'storage', label: t('tabStorage'), icon: ChartPie, content: <Storage /> },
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
      { id: 'themes', label: t('tabThemes'), icon: Palette, content: <Themes /> },
      { id: 'plugins', label: tSettings('pluginsTab'), icon: Blocks, content: <Plugins /> },
      { id: 'transfer', label: t('tabTransfer'), icon: ArrowLeftRight, content: <Transfer /> }
    ],
    [t, tSettings, extensions]
  );

  return <SettingsShell title={t('settings')} close={close} entries={entries} />;
};
