// Everything to or from another device, see app/src/transfer.rs. A phone has the part about
// the file as well, and a scanner in place of the code.

import { Button, Group, Input, SettingsSection } from '@sharkord/ui';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke, listen, send } from '../app-bridge';
import { packNotes } from '../messages/saved';

const PART = 4 * 1024 * 1024;

export const useReason = () => {
  const { t, i18n } = useTranslation();

  return (error) => {
    const reason = String(error?.message ?? error);
    const name = `error_${reason.replaceAll('-', '_')}`;

    return i18n.exists(name, { ns: 'app' }) ? t(name) : t('failed', { reason });
  };
};

// `summary` as in transfer.rs
export const Taken = ({ summary }) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-1 text-sm">
      <p className="text-green-500">{t('transferTaken', summary)}</p>
      {summary.keptAccounts && <p>{t('transferKeptAccounts')}</p>}
      {summary.incomplete.length > 0 && (
        <p>{t('transferIncomplete', { plugins: summary.incomplete.join(', ') })}</p>
      )}
    </div>
  );
};

const Problem = ({ children }) => <p className="text-sm text-destructive">{children}</p>;

export const Backup = () => {
  const { t } = useTranslation();
  const toReason = useReason();
  const picker = useRef();
  const [password, setPassword] = useState('');
  const [secret, setSecret] = useState('');
  // { path }, { summary }, { problem } or { isRunning }
  const [created, setCreated] = useState({});
  const [restored, setRestored] = useState({});

  const attempt = async (set, task) => {
    set({ isRunning: true });

    try {
      set(await task());
    } catch (error) {
      set({ problem: toReason(error) });
    }
  };

  const create = () =>
    attempt(setCreated, async () => {
      const path = await invoke('backup_create', { password, notes: await packNotes() });

      setPassword('');

      return { path };
    });

  const restore = (file) =>
    attempt(setRestored, async () => {
      for (let start = 0; start === 0 || start < file.size; start += PART) {
        const part = new Uint8Array(await file.slice(start, start + PART).arrayBuffer());

        await invoke('backup_put_part', part, { headers: { first: start === 0 ? '1' : '0' } });
      }

      const summary = await invoke('backup_restore', { password: secret });

      setSecret('');

      return { summary };
    });

  return (
    <SettingsSection title={t('backupTitle')} description={t('backupDesc')}>
      <Group label={t('backupCreate')} description={t('backupCreateDesc')}>
        <form
          className="flex max-w-md gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <Input
            type="password"
            autoComplete="new-password"
            placeholder={t('backupPassword')}
            value={password}
            onChange={({ target }) => setPassword(target.value)}
          />
          <Button type="submit" variant="outline" disabled={!password || created.isRunning}>
            {t('save')}
          </Button>
        </form>
        {created.path && (
          <p className="text-sm break-all text-green-500">{t('backupDone', created)}</p>
        )}
        {created.problem && <Problem>{created.problem}</Problem>}
      </Group>
      <Group label={t('backupRestore')} description={t('backupRestoreDesc')}>
        <div className="flex max-w-md gap-2">
          <Input
            type="password"
            autoComplete="off"
            placeholder={t('backupPassword')}
            value={secret}
            onChange={({ target }) => setSecret(target.value)}
          />
          <Button
            variant="outline"
            disabled={!secret || restored.isRunning}
            onClick={() => picker.current.click()}
          >
            {t('backupPick')}
          </Button>
        </div>
        <input
          ref={picker}
          type="file"
          className="hidden"
          onChange={({ target }) => {
            const [file] = target.files;

            target.value = '';

            if (file) {
              restore(file);
            }
          }}
        />
        {restored.isRunning && <p className="text-sm">{t('transferRuns')}</p>}
        {restored.summary && <Taken summary={restored.summary} />}
        {restored.problem && <Problem>{restored.problem}</Problem>}
      </Group>
    </SettingsSection>
  );
};

const Code = ({ link }) => {
  const [picture, setPicture] = useState(null);

  useEffect(() => {
    QRCode.toDataURL(link, { errorCorrectionLevel: 'L', margin: 3, width: 560 }).then(
      setPicture,
      console.error
    );
  }, [link]);

  // white around it in dark themes too, or phones do not see it
  return picture && <img src={picture} alt="" className="size-70 rounded-lg" />;
};

const Devices = () => {
  const { t } = useTranslation();
  const toReason = useReason();
  // { direction, phase, link, value }
  const [offer, setOffer] = useState(null);
  const turn = useRef(0);

  useEffect(() => {
    const unlisten = listen('transfer', ({ payload: { phase, value } }) =>
      setOffer((current) => current && { ...current, phase, value })
    );

    return () => {
      turn.current += 1;
      send('transfer_cancel');
      unlisten.then((stop) => stop());
    };
  }, []);

  const show = async (direction) => {
    turn.current += 1;

    const own = turn.current;

    setOffer({ direction, phase: 'preparing' });

    try {
      const notes = direction === 'send' ? await packNotes() : [];
      const link = await invoke('transfer_offer', { direction, notes });

      if (turn.current === own) {
        setOffer({ direction, phase: 'offered', link });
      }
    } catch (error) {
      setOffer({ direction, phase: 'failed', value: String(error) });
    }
  };

  const describe = (direction) => {
    if (offer?.direction !== direction) {
      return null;
    }

    const { phase, link, value } = offer;

    if (phase === 'offered') {
      return (
        <div className="space-y-3 text-sm">
          <Code link={link} />
          <p>{t('transferScan')}</p>
          <p>{t('transferSecret')}</p>
          {navigator.userAgent.includes('Windows') && (
            <p className="text-muted-foreground">{t('transferFirewall')}</p>
          )}
        </div>
      );
    }

    if (phase === 'done') {
      return direction === 'send' ? (
        <p className="text-sm text-green-500">{t('transferSent')}</p>
      ) : (
        <Taken summary={value} />
      );
    }

    if (phase === 'failed') {
      return <Problem>{toReason(value)}</Problem>;
    }

    const texts = { preparing: 'transferPreparing', running: 'transferRuns' };

    return <p className="text-sm">{t(texts[phase] ?? 'transferExpired')}</p>;
  };

  const isBusy = ['preparing', 'running'].includes(offer?.phase);

  return (
    <SettingsSection title={t('transferTitle')} description={t('transferDesc')}>
      {[
        ['send', 'transferSend', 'transferSendDesc'],
        ['receive', 'transferReceive', 'transferReceiveDesc']
      ].map(([direction, label, description]) => (
        <Group key={direction} label={t(label)} description={t(description)}>
          <Button
            variant="outline"
            className="w-fit"
            disabled={isBusy}
            onClick={() => show(direction)}
          >
            {t('transferShow')}
          </Button>
          {describe(direction)}
        </Group>
      ))}
    </SettingsSection>
  );
};

export const Transfer = () => (
  <div className="space-y-6">
    <Devices />
    <Backup />
  </div>
);
