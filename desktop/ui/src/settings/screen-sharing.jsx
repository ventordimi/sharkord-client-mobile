import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import { ScreenShareSettings } from '@/components/screen-share-settings';
import { useSettingsForm } from '@/components/server-screens/settings-shell/use-settings-form';
import { Group, SettingsSection, Switch } from '@sharkord/ui';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { QualitySelect, saveShareSettings } from '../share-options';
import { useAppState } from '../use-app-state';

// like the client's own screen, with the quality of the app's picker on top
export const ScreenSharing = () => {
  const { t } = useTranslation();
  const { t: tSettings } = useTranslation('settings');
  const { share, hasPicker } = useAppState();
  const { devices, saveDevices } = useDevices();
  const onSave = useCallback(async (values) => saveDevices(values), [saveDevices]);
  const { values, onChange, reset } = useSettingsForm({
    initialValues: devices,
    onSave,
    errorMessage: tSettings('failedSaveDeviceSettings')
  });

  useEffect(() => reset(devices), [devices, reset]);

  return (
    <SettingsSection
      title={tSettings('screenSharingTitle')}
      description={`${tSettings('screenSharingDesc')} ${hasPicker ? t('screenDesc') : ''}`}
    >
      {hasPicker && (
        <>
          <QualitySelect share={share} />
          <Group label={t('soundOfScreen')}>
            <Switch
              checked={share.hasSound}
              onCheckedChange={(hasSound) => saveShareSettings({ ...share, hasSound })}
            />
          </Group>
        </>
      )}
      <Group label={tSettings('simulcastUserLabel')} description={tSettings('simulcastUserDesc')}>
        <Switch
          checked={!!values.simulcastEnabled}
          onCheckedChange={(checked) => onChange('simulcastEnabled', checked)}
        />
      </Group>
      <ScreenShareSettings values={values} onChange={onChange} />
      <span className="text-sm text-muted-foreground">{t('sameEverywhere')}</span>
    </SettingsSection>
  );
};
