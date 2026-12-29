// Reads the QR code of a computer and carries everything over, see Transfer.kt.

import { Button, Group, SettingsSection } from '@sharkord/ui';
import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '../../desktop/ui/src/app-bridge';
import { packNotes } from '../../desktop/ui/src/messages/saved';
import { Backup, Taken, useReason } from '../../desktop/ui/src/settings/transfer';

const LOOK_MS = 120;
// more takes longer and finds nothing better
const MAX_SIDE = 720;

// { gives, name }, or null for any other code
export const readCode = (text) => {
  try {
    const { protocol, host, pathname, searchParams } = new URL(text);
    const place = host || pathname.replace(/^\/+/, '');

    return protocol === 'sharkord:' &&
      place === 'transfer' &&
      ['get', 'put'].includes(searchParams.get('m'))
      ? { gives: searchParams.get('m') === 'get', name: (searchParams.get('n') ?? '').slice(0, 40) }
      : null;
  } catch {
    return null;
  }
};

const Camera = ({ onCode, onError, onClose }) => {
  const { t } = useTranslation();
  const video = useRef();
  const handlers = useRef();

  handlers.current = { onCode, onError };

  useEffect(() => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    let stream;
    let timer;
    let isOver = false;

    const look = () => {
      const { videoWidth: width, videoHeight: height } = video.current ?? {};

      if (width > 0) {
        const scale = Math.min(1, MAX_SIDE / Math.max(width, height));

        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        context.drawImage(video.current, 0, 0, canvas.width, canvas.height);

        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        const found = jsQR(data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });

        if (found && readCode(found.data)) {
          handlers.current.onCode(found.data);

          return;
        }
      }

      timer = setTimeout(look, LOOK_MS);
    };

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }
      })
      .then((found) => {
        stream = found;

        if (isOver) {
          stream.getTracks().forEach((track) => track.stop());

          return;
        }

        video.current.srcObject = stream;
        look();
      })
      .catch((error) => handlers.current.onError(error));

    return () => {
      isOver = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className="space-y-3">
      <video
        ref={video}
        autoPlay
        muted
        playsInline
        className="aspect-square w-full max-w-sm rounded-lg bg-black object-cover"
      />
      <Button variant="outline" onClick={onClose}>
        {t('cancel')}
      </Button>
    </div>
  );
};

const Scan = () => {
  const { t } = useTranslation();
  const toReason = useReason();
  // { phase: 'camera' | 'asked' | 'running' | 'done' | 'failed', code, gives, name, summary }
  const [state, setState] = useState({});
  const { phase, code, gives, name, summary, problem } = state;

  const begin = async () => {
    setState({ phase: 'running' });

    try {
      const notes = gives ? [] : await packNotes();
      const result = await invoke('transfer_scan', { code, notes });

      setState({ phase: 'done', gives: result.isGiven, summary: result.summary });
    } catch (error) {
      setState({ phase: 'failed', problem: toReason(error) });
    }
  };

  return (
    <SettingsSection title={t('transferTitle')} description={t('transferDesc')}>
      <Group label={t('scan')} description={t('scanDesc')}>
        {!['camera', 'asked', 'running'].includes(phase) && (
          <Button className="w-fit" onClick={() => setState({ phase: 'camera' })}>
            {t('scan')}
          </Button>
        )}
        {phase === 'camera' && (
          <Camera
            onCode={(text) => setState({ phase: 'asked', code: text, ...readCode(text) })}
            onError={(error) =>
              setState({
                phase: 'failed',
                problem: error.name === 'NotAllowedError' ? t('scanNotAllowed') : toReason(error)
              })
            }
            onClose={() => setState({})}
          />
        )}
        {phase === 'asked' && (
          <div className="space-y-3 text-sm">
            <p>{t(gives ? 'scanTake' : 'scanGive', { name })}</p>
            <div className="flex gap-2">
              <Button onClick={begin}>{t('scanGo')}</Button>
              <Button variant="outline" onClick={() => setState({})}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        )}
        {phase === 'running' && <p className="text-sm">{t('transferRuns')}</p>}
        {phase === 'done' && !gives && (
          <p className="text-sm text-green-500">{t('scanGiven')}</p>
        )}
        {phase === 'done' && <Taken summary={summary} />}
        {phase === 'failed' && <p className="text-sm text-destructive">{problem}</p>}
      </Group>
    </SettingsSection>
  );
};

export const Transfer = () => (
  <div className="space-y-6">
    <Scan />
    <Backup />
  </div>
);
