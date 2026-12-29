import { cn } from '@sharkord/ui';
import {
  Archive,
  ArchiveRestore,
  Ban,
  Bookmark,
  Bell,
  BellOff,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Crown,
  Download,
  ExternalLink,
  Forward,
  Image,
  Link,
  Link2,
  LogOut,
  MessageCircle,
  MessageSquareText,
  Network,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Reply,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  TextSelect,
  Trash2,
  Unlink,
  X
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke, listen, send } from './app-bridge';
import { showTheme } from './themes';

// for those that come with a list of what can be done
const ifAsked = (item) => ({ ...item, isShown: ({ id }) => id.actions.includes(item.action) });

// what the window of the menus shows, see app/src/menu.rs
const ITEMS = {
  contact: [{ action: 'link', label: 'link', icon: Link2 }],
  'main-account': [{ action: 'unlink', label: 'unlinkAll', icon: Unlink }],
  account: [
    { action: 'make-main', label: 'makeMain', icon: Crown },
    { action: 'unlink', label: 'unlink', icon: Unlink }
  ],
  chat: [
    { action: 'pin', label: 'chatPin', icon: Pin },
    { action: 'unpin', label: 'chatUnpin', icon: PinOff },
    { action: 'mute', label: 'menuMute', icon: BellOff, hasTimes: true },
    { action: 'unmute', label: 'menuUnmute', icon: Bell },
    { action: 'link', label: 'link', icon: Link2 },
    { action: 'make-main', label: 'makeMain', icon: Crown },
    { action: 'unlink', label: 'unlink', icon: Unlink },
    { action: 'unlink-all', label: 'unlinkAll', icon: Unlink },
    { action: 'archive', label: 'chatArchive', icon: Archive },
    { action: 'unarchive', label: 'chatUnarchive', icon: ArchiveRestore },
    { action: 'leave', label: 'chatLeave', icon: LogOut, isDestructive: true },
    { action: 'block', label: 'chatBlock', icon: Ban, isDestructive: true },
    { action: 'close', label: 'chatClose', icon: X },
    { action: 'delete', label: 'chatDelete', icon: Trash2, isDestructive: true }
  ].map(ifAsked),
  items: [
    { action: 'open', label: 'open', icon: MessageCircle },
    { action: 'add-server', label: 'addServer', icon: Plus },
    { action: 'settings', label: 'settings', icon: SlidersHorizontal },
    { action: 'download', label: 'download', icon: Download },
    { action: 'copy-picture', label: 'copyPicture', icon: Image },
    { action: 'open-link', label: 'openLink', icon: ExternalLink },
    { action: 'copy-link', label: 'copyLink', icon: Link },
    { action: 'resend', label: 'resend', icon: RotateCw },
    { action: 'reply', label: 'reply', icon: Reply },
    { action: 'thread', label: 'thread', icon: MessageSquareText },
    { action: 'forward', label: 'forward', icon: Forward },
    { action: 'copy-text', label: 'copyText', icon: Copy },
    { action: 'save-text', label: 'saveText', icon: Bookmark },
    { action: 'copy-name', label: 'copyName', icon: Copy },
    { action: 'edit', label: 'edit', icon: Pencil },
    { action: 'pin-message', label: 'chatPin', icon: Pin },
    { action: 'unpin-message', label: 'chatUnpin', icon: PinOff },
    { action: 'erase', label: 'erase', icon: Trash2, isDestructive: true }
  ].map(ifAsked),
  text: [
    {
      action: 'cut',
      label: 'cut',
      icon: Scissors,
      isShown: ({ id }) => id.canCopy && id.canEdit
    },
    {
      action: 'copy',
      label: 'copy',
      icon: Copy,
      isShown: ({ id }) => id.canCopy
    },
    {
      action: 'paste',
      label: 'paste',
      icon: ClipboardPaste,
      isShown: ({ id }) => id.canEdit
    },
    {
      action: 'select-all',
      label: 'selectAll',
      icon: TextSelect,
      isShown: ({ id }) => id.canEdit
    }
  ],
  server: [
    { action: 'reload', label: 'menuReload', icon: RotateCw },
    {
      action: 'mute',
      label: 'menuMute',
      icon: BellOff,
      isShown: ({ muted }) => !muted,
      hasTimes: true
    },
    {
      action: 'unmute',
      label: 'menuUnmute',
      icon: Bell,
      isShown: ({ muted }) => !!muted
    },
    { action: 'connection', label: 'menuConnection', icon: Network },
    {
      action: 'remove',
      label: 'menuRemove',
      icon: Trash2,
      isDestructive: true
    }
  ]
};

// minutes, null is until the user turns them on again
const TIMES = [15, 60, 3 * 60, 8 * 60, 24 * 60, null];

const CLOSE_DELAY_MS = 250;

// windows are see-through on Windows only. elsewhere the menu fills its window
// and the second one takes its place
const IS_FLAT = !navigator.userAgent.includes('Windows');

const formatTime = new Intl.DateTimeFormat(window.__sharkordLanguage, {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit'
});

// the looks of ContextMenuContent and ContextMenuItem, which only open by
// themselves on a right click in the same page
const CONTENT =
  'w-max min-w-[8rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md';
const FLAT = 'rounded-none shadow-none';
const ITEM =
  "relative flex w-full cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent [&_svg]:size-4 [&_svg]:shrink-0 [&_svg:not([class*='text-'])]:text-muted-foreground";
const DESTRUCTIVE =
  'text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20 [&_svg]:!text-destructive';

export const Menu = () => {
  const { t } = useTranslation();
  const [menu, setMenu] = useState(null);
  const [showsTimes, setShowsTimes] = useState(false);
  const frame = useRef();
  const closing = useRef();

  // the way to the second menu leads over other items
  const showTimes = (isShown) => {
    clearTimeout(closing.current);

    // the pointer would be on another item right after the change
    if (IS_FLAT && !isShown) {
      return;
    }

    if (isShown) {
      setShowsTimes(true);
    } else {
      closing.current = setTimeout(() => setShowsTimes(false), CLOSE_DELAY_MS);
    }
  };

  useEffect(() => {
    // a new object each time, the same menu may open again
    const open = (next) => {
      if (next) {
        setShowsTimes(false);
        setMenu({ ...next });
      }
    };
    const onKeyDown = ({ key }) => key === 'Escape' && send('close_menu');

    // the window is up to a pixel larger than the menu
    if (IS_FLAT) {
      document.body.style.setProperty('background', 'var(--popover)', 'important');
    }

    listen('menu', ({ payload }) => open(payload));
    invoke('get_menu').then(open);
    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useLayoutEffect(() => {
    if (menu) {
      showTheme();

      const { width, height } = frame.current.getBoundingClientRect();

      send('show_menu', { width: Math.ceil(width), height: Math.ceil(height) });
    }
  }, [menu, IS_FLAT && showsTimes]);

  const items = (ITEMS[menu?.kind] ?? []).filter(({ isShown }) => !isShown || isShown(menu));
  const timesIndex = items.findIndex(({ hasTimes }) => hasTimes);
  const choose = (action, minutes = null) => send('choose_in_menu', { action, minutes });

  return (
    // the margin of app/src/menu.rs. the second menu has its place from the
    // start, so a click there has to close both
    <div
      ref={frame}
      className={cn('flex w-max items-start gap-1', IS_FLAT ? 'bg-popover' : 'p-3')}
      onClick={({ target, currentTarget }) => target === currentTarget && send('close_menu')}
    >
      <div role="menu" className={cn(CONTENT, IS_FLAT && FLAT, IS_FLAT && showsTimes && 'hidden')}>
        {items.map(({ action, label, icon: Icon, isDestructive, hasTimes }) => (
          <button
            key={action}
            role="menuitem"
            aria-haspopup={hasTimes ? 'menu' : undefined}
            className={cn(
              ITEM,
              isDestructive && DESTRUCTIVE,
              hasTimes && showsTimes && 'bg-accent text-accent-foreground'
            )}
            onMouseEnter={() => !IS_FLAT && showTimes(!!hasTimes)}
            onClick={() => (hasTimes ? showTimes(true) : choose(action))}
          >
            <Icon />
            <span>
              {t(label)}
              {action === 'unmute' && menu.muted?.until && (
                <span className="block text-left text-xs text-muted-foreground">
                  {t('menuMutedUntil', {
                    time: formatTime.format(menu.muted.until)
                  })}
                </span>
              )}
            </span>
            {hasTimes && <ChevronRight className="ml-auto" />}
          </button>
        ))}
      </div>
      {timesIndex >= 0 && (
        <div
          role="menu"
          className={cn(
            CONTENT,
            IS_FLAT && FLAT,
            !showsTimes && (IS_FLAT ? 'hidden' : 'invisible')
          )}
          // next to its item, those are 32 px high
          style={IS_FLAT ? undefined : { marginTop: timesIndex * 32 }}
          onMouseEnter={() => showTimes(true)}
        >
          {TIMES.map((minutes) => (
            <button
              key={minutes}
              role="menuitem"
              className={ITEM}
              onClick={() => choose('mute', minutes)}
            >
              {t(`mute_${minutes ?? 'forever'}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
