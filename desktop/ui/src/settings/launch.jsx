import {
  Group,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsSection,
  Switch
} from '@sharkord/ui';
import { useTranslation } from 'react-i18next';
import { send } from '../app-bridge';
import { useAppState } from '../use-app-state';

const SYSTEM = 'system';
const LANGUAGES = { ru: 'Русский', en: 'English' };

export const Launch = () => {
  const { t } = useTranslation();
  const { settings, autoStart, version, isPortable } = useAppState();
  const save = (changes, startsWithWindows = autoStart) =>
    send('update_settings', {
      settings: { ...settings, ...changes },
      autoStart: startsWithWindows
    });

  return (
    <SettingsSection title={t('launchTitle')} description={t('launchDesc')}>
      <Group label={t('language')} description={t('languageDesc')}>
        <Select
          value={settings.language ?? SYSTEM}
          onValueChange={(value) => save({ language: value === SYSTEM ? null : value })}
        >
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SYSTEM}>{t('languageOfSystem')}</SelectItem>
            {Object.entries(LANGUAGES).map(([code, name]) => (
              <SelectItem key={code} value={code}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Group>
      <Group label={t('autoStart')} description={t('autoStartDesc')}>
        <Switch checked={autoStart} onCheckedChange={(checked) => save({}, checked)} />
      </Group>
      {autoStart && (
        <Group label={t('startHidden')} description={t('startHiddenDesc')}>
          <Switch
            checked={settings.startHidden}
            onCheckedChange={(startHidden) => save({ startHidden })}
          />
        </Group>
      )}
      <Group label={t('closeToTray')}>
        <Switch
          checked={settings.closeToTray}
          onCheckedChange={(closeToTray) => save({ closeToTray })}
        />
      </Group>
      <Group label={t('connectAll')} description={t('connectAllDesc')}>
        <Switch
          checked={settings.connectAll}
          onCheckedChange={(connectAll) => save({ connectAll })}
        />
      </Group>
      <Group label={t('systemLetters')} description={t('systemLettersDesc')}>
        <Switch
          checked={settings.systemLetters}
          onCheckedChange={(systemLetters) => save({ systemLetters })}
        />
      </Group>
      <span className="text-sm text-muted-foreground">
        {t(isPortable ? 'versionPortable' : 'version', { version })}
      </span>
    </SettingsSection>
  );
};
