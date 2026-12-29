import { Button, Card, Label, Switch } from '@sharkord/ui';
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { offers, send } from './app-bridge';
import { QualitySelect, saveShareSettings } from './share-options';
import { showTheme } from './themes';
import { useAppState } from './use-app-state';

export const cancel = () => send('answer_pick', { id: null });

const Offer = ({ offer, name }) => (
  <button
    title={name}
    className="flex min-w-0 flex-col gap-2 rounded-lg bg-secondary p-2 text-left text-sm hover:bg-accent hover:ring-2 hover:ring-primary"
    onClick={() => send('answer_pick', { id: offer.id })}
  >
    <span className="flex h-32 items-center justify-center overflow-hidden rounded-md bg-background">
      {offer.thumbnail && <img src={offer.thumbnail} alt="" className="max-h-full max-w-full" />}
    </span>
    <span className="w-full truncate px-1">{name}</span>
  </button>
);

const Choice = ({ all, share }) => {
  const { t } = useTranslation();
  const [showsScreens, setShowsScreens] = useState(() => all.every(({ isScreen }) => isScreen));
  const shown = all.filter(({ isScreen }) => isScreen === showsScreens);

  return (
    <Card role="dialog" className="max-h-full w-full max-w-4xl gap-4 p-6 text-left">
      <h1 className="text-xl font-semibold">{t('pickTitle')}</h1>
      <div role="tablist" className="flex gap-1">
        {[false, true].map((isScreenTab) => (
          <Button
            key={String(isScreenTab)}
            role="tab"
            aria-selected={showsScreens === isScreenTab}
            variant={showsScreens === isScreenTab ? 'secondary' : 'ghost'}
            onClick={() => setShowsScreens(isScreenTab)}
          >
            {t(isScreenTab ? 'screens' : 'windows')}
          </Button>
        ))}
      </div>
      <div className="grid min-h-44 grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3 overflow-y-auto p-0.5">
        {shown.map((offer, index) => (
          <Offer
            key={offer.id}
            offer={offer}
            name={showsScreens ? t('screen', { number: index + 1 }) : offer.title}
          />
        ))}
        {shown.length === 0 && (
          <p className="col-span-full self-center text-center text-sm text-muted-foreground">
            {t('noWindows')}
          </p>
        )}
      </div>
      <footer className="flex flex-wrap items-center gap-6">
        <QualitySelect share={share} />
        <Label className="flex items-center gap-2">
          <Switch
            checked={share.hasSound}
            onCheckedChange={(hasSound) => saveShareSettings({ ...share, hasSound })}
          />
          {t(showsScreens ? 'soundOfScreen' : 'soundOfWindow')}
        </Label>
        <Button variant="outline" className="ml-auto" onClick={cancel}>
          {t('cancel')}
        </Button>
      </footer>
    </Card>
  );
};

// a window that lies over the main one, see app/src/overlay.rs
export const Picker = () => {
  const { share } = useAppState();
  const all = useSyncExternalStore(offers.subscribe, offers.get);

  useLayoutEffect(() => {
    if (all) {
      showTheme();
      send('show_picker');
    }
  }, [all]);

  useEffect(() => {
    const onKeyDown = ({ key, defaultPrevented }) => {
      if (key === 'Escape' && !defaultPrevented) {
        cancel();
      }
    };

    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    all && (
      // the same shade as below the client's own dialogs
      <div
        className="flex h-full items-center justify-center bg-black/50 p-6"
        onClick={({ target, currentTarget }) => target === currentTarget && cancel()}
      >
        <Choice all={all} share={share} />
      </div>
    )
  );
};
