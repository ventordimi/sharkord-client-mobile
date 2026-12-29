// The menus as a sheet at the bottom. What is in them comes from the desktop client.

import { cn } from '@sharkord/ui';
import {
  ChevronLeft,
  ChevronRight,
  Circle,
  PanelRight,
  PanelRightClose,
  Search,
  Settings,
  Volume2
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke, listen, send } from '../../desktop/ui/src/app-bridge';
import { ITEMS, TIMES } from '../../desktop/ui/src/menu.jsx';
import { showTheme } from '../../desktop/ui/src/themes';

const ITEM =
  "flex min-h-12 w-full items-center gap-4 px-5 text-left text-base active:bg-accent [&_svg]:size-5 [&_svg]:shrink-0 [&_svg:not([class*='text-'])]:text-muted-foreground";

// of the buttons a page puts into a menu, by the names they have in there
const ICONS = {
  settings: Settings,
  'volume-2': Volume2,
  search: Search,
  'panel-right': PanelRight,
  'panel-right-close': PanelRightClose
};

const toItems = (buttons) =>
  buttons.map(({ label, icon }, index) => ({
    action: String(index),
    text: label,
    icon: ICONS[icon] ?? Circle
  }));

const formatTime = new Intl.DateTimeFormat(window.__sharkordLanguage, {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit'
});

const close = () => send('close_menu');

export const Menu = () => {
  const { t } = useTranslation();
  const [menu, setMenu] = useState(null);
  const [showsTimes, setShowsTimes] = useState(false);

  useEffect(() => {
    // the same menu may open again
    const open = (next) => {
      showTheme();
      setShowsTimes(false);
      setMenu(next ? { ...next, key: Date.now() } : null);
    };

    listen('menu', ({ payload }) => open(payload));
    invoke('get_menu').then(open);
  }, []);

  useEffect(() => {
    // it is seen once it has drawn itself
    if (menu) {
      send('show_menu');
    }
  }, [menu]);

  if (!menu) {
    return null;
  }

  const items = (menu.kind === 'buttons' ? toItems(menu.id) : (ITEMS[menu.kind] ?? [])).filter(({ isShown }) => !isShown || isShown(menu));
  const choose = (action, minutes = null) => send('choose_in_menu', { action, minutes });

  return (
    <div
      key={menu.key}
      className="flex h-full animate-in flex-col justify-end bg-black/50 duration-150 fade-in"
      onClick={({ target, currentTarget }) => target === currentTarget && close()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        role="menu"
        className="max-h-[80%] w-full max-w-lg animate-in self-center overflow-y-auto rounded-t-2xl border-t bg-popover pb-3 text-popover-foreground duration-200 slide-in-from-bottom"
      >
        <span className="mx-auto my-2.5 block h-1 w-9 rounded-full bg-muted-foreground/40" />
        {showsTimes && (
          <button className={cn(ITEM, 'text-muted-foreground')} onClick={() => setShowsTimes(false)}>
            <ChevronLeft />
            {t('menuMute')}
          </button>
        )}
        {showsTimes &&
          TIMES.map((minutes) => (
            <button
              key={minutes}
              role="menuitem"
              className={cn(ITEM, 'pl-14')}
              onClick={() => choose('mute', minutes)}
            >
              {t(`mute_${minutes ?? 'forever'}`)}
            </button>
          ))}
        {!showsTimes &&
          items.map(({ action, label, text, icon: Icon, isDestructive, hasTimes }) => (
            <button
              key={action}
              role="menuitem"
              className={cn(ITEM, isDestructive && 'text-destructive [&_svg]:!text-destructive')}
              onClick={() => (hasTimes ? setShowsTimes(true) : choose(action))}
            >
              <Icon />
              <span className="min-w-0 flex-1">
                {text ?? t(label)}
                {action === 'unmute' && menu.muted?.until && (
                  <span className="block text-xs text-muted-foreground">
                    {t('menuMutedUntil', { time: formatTime.format(menu.muted.until) })}
                  </span>
                )}
              </span>
              {hasTimes && <ChevronRight />}
            </button>
          ))}
      </div>
    </div>
  );
};
