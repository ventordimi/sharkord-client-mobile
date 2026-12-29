import { useModViewOpen } from '@/features/app/hooks';
import { useDialogInfo } from '@/features/dialogs/hooks';
import { SettingsLayout, type TSettingsEntry } from '@sharkord/ui';
import { memo, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

type TSettingsShellProps = {
  title: string;
  close: () => void;
  entries: TSettingsEntry[];
  pluginEntries?: TSettingsEntry[];
  initialEntryId?: string;
};

const NO_ENTRIES: TSettingsEntry[] = [];

const SettingsShell = memo(
  ({
    title,
    close,
    entries,
    pluginEntries = NO_ENTRIES,
    initialEntryId
  }: TSettingsShellProps) => {
    const { t } = useTranslation('settings');
    const [selectedId, setSelectedId] = useState(
      () => initialEntryId ?? entries[0]?.id ?? ''
    );
    const { isOpen: isModViewOpen } = useModViewOpen();
    const { isOpen: isDialogOpen } = useDialogInfo();

    // sync selected entry with initialEntryId
    useEffect(() => {
      if (!initialEntryId) return;

      setSelectedId(initialEntryId);
    }, [initialEntryId]);

    const allEntries = useMemo(
      () => [...entries, ...pluginEntries],
      [entries, pluginEntries]
    );

    const selectedEntry =
      allEntries.find((entry) => entry.id === selectedId) ?? allEntries[0];

    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;

        // the topmost surface owns escape: a dialog or the mod view closes itself first
        if (isModViewOpen || isDialogOpen) return;

        e.preventDefault();
        close();
      };

      document.addEventListener('keydown', handleKeyDown);

      return () => document.removeEventListener('keydown', handleKeyDown);
    }, [close, isModViewOpen, isDialogOpen]);

    return (
      <SettingsLayout
        title={title}
        entries={entries}
        pluginEntries={pluginEntries}
        selectedId={selectedEntry?.id ?? ''}
        onSelect={setSelectedId}
        onClose={close}
      >
        {selectedEntry?.content}
      </SettingsLayout>
    );
  }
);

export { SettingsShell };
