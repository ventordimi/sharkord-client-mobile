import {
  Button,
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
import { send } from '../../desktop/ui/src/app-bridge';
import { useAppState } from '../../desktop/ui/src/use-app-state';

const SYSTEM = 'system';
const LANGUAGES = { ru: 'Русский', en: 'English' };

export const Phone = () => {
  const { t } = useTranslation();
  const { settings, autoStart, version, isBatteryFree, mayNotify } = useAppState();
  const save = (changes, starts = autoStart) =>
    send('update_settings', { settings: { ...settings, ...changes }, autoStart: starts });

  return (
    <SettingsSection title={t('phoneTitle')} description={t('phoneDesc')}>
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
      <Group label={t('background')} description={t('backgroundDesc')}>
        <Switch
          checked={settings.connectAll}
          onCheckedChange={(connectAll) => save({ connectAll })}
        />
      </Group>
      {settings.connectAll && (
        <Group label={t('startWithPhone')} description={t('startWithPhoneDesc')}>
          <Switch checked={autoStart} onCheckedChange={(checked) => save({}, checked)} />
        </Group>
      )}
      {!mayNotify && (
        <Group label={t('notificationsOff')} description={t('notificationsOffDesc')}>
          <Button variant="outline" onClick={() => send('allow_notifications')}>
            {t('allow')}
          </Button>
        </Group>
      )}
      {settings.connectAll && !isBatteryFree && (
        <Group label={t('battery')} description={t('batteryDesc')}>
          <Button variant="outline" onClick={() => send('allow_battery')}>
            {t('allow')}
          </Button>
        </Group>
      )}
      <span className="text-sm text-muted-foreground">{t('version', { version })}</span>
    </SettingsSection>
  );
};
