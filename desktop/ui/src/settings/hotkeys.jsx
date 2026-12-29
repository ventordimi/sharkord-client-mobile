import {
  bindingsFromRecord,
  bindingsToRecord
} from '@/components/server-screens/user-settings/hotkeys/helpers';
import { HotkeyGroups } from '@/components/server-screens/user-settings/hotkeys/hotkey-groups';
import { useSettingsForm } from '@/components/server-screens/settings-shell/use-settings-form';
import { MicModeGroup } from '@/components/server-screens/user-settings/devices/mic-mode-group';
import { useHotkeyState } from '@/hooks/use-hotkeys';
import { CoreHotkeyAction } from '@/lib/hotkeys/actions';
import { hotkeys } from '@/lib/hotkeys/dispatcher';
import { useMicMode } from '../sharkord/features';
import { SettingsSection } from '@sharkord/ui';
import { useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

const ignore = () => {};

export const Hotkeys = () => {
  const { t } = useTranslation();
  const { t: tSettings } = useTranslation('settings');
  const { bindings } = useHotkeyState();
  const isPushToTalk = useMicMode() === 'push-to-talk';
  const initialValues = useMemo(() => ({ bindings: bindingsToRecord(bindings) }), [bindings]);
  const onSave = useCallback(
    async (values) => hotkeys.setBindings(bindingsFromRecord(values.bindings)),
    []
  );
  const { values, onChange } = useSettingsForm({
    initialValues,
    onSave,
    errorMessage: tSettings('failedSaveHotkeys')
  });

  // in the client the call registers these. what plugins offer is only known on their
  // server, a key set there shows up here by its name
  useEffect(() => {
    const own = [
      { id: CoreHotkeyAction.TOGGLE_MIC, label: tSettings('hotkeyToggleMic'), mode: 'press' },
      { id: CoreHotkeyAction.TOGGLE_SOUND, label: tSettings('hotkeyToggleSound'), mode: 'press' },
      // like the client, which offers it only while it does something
      isPushToTalk && {
        id: CoreHotkeyAction.PUSH_TO_TALK,
        label: tSettings('hotkeyPushToTalk'),
        mode: 'hold'
      }
    ].filter(Boolean);
    const known = new Set(Object.values(CoreHotkeyAction));
    const others = hotkeys
      .getState()
      .bindings.filter(({ actionId }) => !known.has(actionId))
      .map(({ actionId }) => ({ id: actionId, label: actionId, mode: 'press' }));
    const removers = [...own, ...others].map((action) => hotkeys.registerAction(action, ignore));

    return () => removers.forEach((remove) => remove());
  }, [tSettings, isPushToTalk]);

  return (
    <div className="space-y-4">
      <SettingsSection
        title={t('hotkeysTitle')}
        description={`${t('hotkeysDesc')} ${t('sameEverywhere')}`}
      >
        <MicModeGroup />
      </SettingsSection>
      <HotkeyGroups values={values} onChange={onChange} />
    </div>
  );
};
