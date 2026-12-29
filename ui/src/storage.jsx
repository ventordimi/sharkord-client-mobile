// How much room the app takes on the phone, as a ring of what takes it, and clearing that.

import {
  Button,
  Group,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsSection
} from '@sharkord/ui';
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { invoke, send } from '../../desktop/ui/src/app-bridge';
import { useAppState } from '../../desktop/ui/src/use-app-state';

const MB = 1024 * 1024;
const LIMITS = [256 * MB, 1024 * MB, 4 * 1024 * MB, 0];
const DEFAULT_LIMIT = 1024 * MB;

const COLORS = {
  pictures: '#3b82f6',
  files: '#ec4899',
  pages: '#8b5cf6',
  temporary: '#f59e0b',
  people: '#22c55e'
};

const RADIUS = 42;
const LENGTH = 2 * Math.PI * RADIUS;
// a kind that takes next to nothing is still seen
const LEAST = 0.015;
const GAP = 2;

const useSize = () => {
  const { t, i18n } = useTranslation();

  return (bytes) => {
    const [value, unit] =
      bytes >= 1024 * MB
        ? [bytes / (1024 * MB), 'GB']
        : bytes >= MB
          ? [bytes / MB, 'MB']
          : [bytes / 1024, 'KB'];
    const digits = value >= 100 || unit === 'KB' ? 0 : 1;

    return `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: digits }).format(value)} ${t(`unit${unit}`)}`;
  };
};

export const toArcs = (parts) => {
  const shown = parts.filter(({ size }) => size > 0);
  const total = shown.reduce((sum, { size }) => sum + size, 0);
  const shares = shown.map(({ size }) => Math.max(LEAST, size / total));
  const sum = shares.reduce((all, share) => all + share, 0);
  let start = 0;

  return shown.map(({ kind }, index) => {
    const share = shares[index] / sum;
    const arc = { kind, start, share };

    start += share;

    return arc;
  });
};

const Ring = ({ parts, chosen, children }) => {
  const arcs = toArcs(parts);

  return (
    <div className="relative mx-auto size-52">
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="var(--muted)" strokeWidth="9" />
        {arcs.map(({ kind, start, share }) => (
          <circle
            key={kind}
            cx="50"
            cy="50"
            r={RADIUS}
            fill="none"
            stroke={COLORS[kind]}
            strokeWidth={chosen.has(kind) ? 11 : 7}
            strokeDasharray={`${Math.max(0.5, share * LENGTH - (arcs.length > 1 ? GAP : 0))} ${LENGTH}`}
            strokeDashoffset={-start * LENGTH}
            className="transition-all duration-300"
          />
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {children}
      </div>
    </div>
  );
};

export const Storage = () => {
  const { t } = useTranslation();
  const { settings } = useAppState();
  const toSize = useSize();
  const [parts, setParts] = useState(null);
  const [kept, setKept] = useState(new Set());
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    invoke('get_storage').then(setParts, console.error);
  }, []);

  if (!parts) {
    return <SettingsSection title={t('storageTitle')} description={t('storageDesc')} />;
  }

  const total = parts.reduce((sum, { size }) => sum + size, 0);
  const toClear = parts.filter(({ kind, size, mayClear }) => mayClear && size > 0 && !kept.has(kind));
  const size = toClear.reduce((sum, part) => sum + part.size, 0);

  const toggle = (kind) => {
    const next = new Set(kept);

    if (!next.delete(kind)) {
      next.add(kind);
    }

    setKept(next);
  };

  const clear = async () => {
    setIsBusy(true);

    try {
      setParts(await invoke('clear_storage', { kinds: toClear.map(({ kind }) => kind) }));
    } catch (error) {
      toast.error(t('failed', { reason: String(error?.message ?? error) }));
    }

    setIsBusy(false);
  };

  return (
    <SettingsSection title={t('storageTitle')} description={t('storageDesc')}>
      <Ring parts={parts} chosen={new Set(toClear.map(({ kind }) => kind))}>
        <span className="text-2xl font-semibold">{toSize(total)}</span>
        <span className="text-xs text-muted-foreground">{t('storageUsed')}</span>
      </Ring>
      <ul className="space-y-1">
        {parts.map(({ kind, size: own, mayClear }) => (
          <li key={kind}>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              {mayClear ? (
                <span
                  className="flex size-4 shrink-0 items-center justify-center rounded-full border-2 text-white"
                  style={{
                    borderColor: COLORS[kind],
                    backgroundColor: kept.has(kind) ? undefined : COLORS[kind]
                  }}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={!kept.has(kind)}
                    onChange={() => toggle(kind)}
                  />
                  {!kept.has(kind) && <Check className="size-3" strokeWidth={4} />}
                </span>
              ) : (
                <span
                  className="mx-0.5 size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: COLORS[kind] }}
                />
              )}
              <span className="min-w-0 flex-1">
                {t(`storage_${kind}`)}
                {!mayClear && (
                  <span className="block text-xs text-muted-foreground">
                    {t(`storageStays_${kind}`)}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-muted-foreground">
                {total > 0 && own > 0 && `${Math.max(1, Math.round((own / total) * 100))}% · `}
                {toSize(own)}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Button className="w-full" disabled={isBusy || size === 0} onClick={clear}>
        {size > 0 ? t('storageClear', { size: toSize(size) }) : t('storageEmpty')}
      </Button>
      <Group label={t('storageLimit')} description={t('storageLimitDesc')}>
        <Select
          value={String(settings.pictureLimit ?? DEFAULT_LIMIT)}
          onValueChange={(limit) => send('set_picture_limit', { limit: Number(limit) })}
        >
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LIMITS.map((limit) => (
              <SelectItem key={limit} value={String(limit)}>
                {limit === 0 ? t('storageNoLimit') : toSize(limit)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Group>
    </SettingsSection>
  );
};
