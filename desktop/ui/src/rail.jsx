import { cn, Separator } from '@sharkord/ui';
import { BellOff, Plus, SlidersHorizontal } from 'lucide-react';
import { useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { directMessages, getPictureUrl, send, setScreen } from './app-bridge';
import { useExtensions } from './extensions';
import { Boundary } from './extensions/boundary';
import { useConversations } from './extensions/messages';
import { showMenu } from './menus';
import { SharkBubble } from './shark-bubble';

// 72 px as in app/src/views.rs
const RAIL =
  'flex w-[72px] shrink-0 flex-col items-center gap-2 overflow-y-auto border-r bg-sidebar py-3 [scrollbar-width:none]';
const ROUND =
  'relative flex size-12 shrink-0 items-center justify-center rounded-3xl bg-secondary text-secondary-foreground transition-[border-radius] hover:rounded-2xl';

const Badge = ({ count, isImportant }) =>
  count > 0 && (
    <span
      className={cn(
        'absolute -right-1 -bottom-1 min-w-5 rounded-full border-2 border-sidebar px-1 text-center text-[11px] leading-4 font-semibold',
        isImportant ? 'bg-destructive text-white' : 'bg-muted-foreground text-background'
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  );

const Mark = ({ isSelected, hasUnread }) => (
  <span
    className={cn(
      'absolute left-0 w-1 rounded-r bg-foreground transition-[height]',
      hasUnread ? 'h-2' : 'h-0',
      'group-hover:h-5',
      isSelected && 'h-9 group-hover:h-9'
    )}
  />
);

// a server without a picture of its own shows the one of Sharkord, as its page does
export const ServerIcon = ({ iconUrl, fallback }) => {
  const [isBroken, setIsBroken] = useState(false);

  if (!iconUrl || isBroken) {
    return (
      fallback ?? (
        <img src="logo.webp" alt="" draggable={false} className="size-4/5 object-contain" />
      )
    );
  }

  return (
    <img
      src={iconUrl}
      alt=""
      draggable={false}
      className="size-full rounded-[inherit] object-cover"
      onError={() => setIsBroken(true)}
    />
  );
};

const Server = ({ server, isSelected, onDragStart, onDrop }) => {
  const { t } = useTranslation();
  const { id, name, unread, status, muted, inVoice, connection, mismatch } = server;
  const iconUrl = getPictureUrl(server, server.iconUrl);
  const problem =
    mismatch ?? (['signed-out', 'disconnected'].includes(connection) ? connection : null);
  const title = problem ? `${name}: ${t(`problem_${problem.replaceAll('-', '_')}`)}` : name;

  return (
    <li
      draggable
      className="group relative flex w-full shrink-0 items-center justify-center"
      onDragStart={onDragStart}
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
      onContextMenu={(event) => {
        event.stopPropagation();
        send('show_server_menu', { id });
      }}
    >
      <Mark isSelected={isSelected} hasUnread={unread.count > 0 && !muted} />
      <button
        title={title}
        className={cn(
          ROUND,
          isSelected && 'rounded-2xl',
          (status !== 'ready' || problem === 'disconnected') && 'opacity-45'
        )}
        onClick={() => send('select_server', { id })}
      >
        <ServerIcon key={iconUrl} iconUrl={iconUrl} />
        <Badge count={unread.count} isImportant={unread.mentioned && !muted} />
        {muted && !inVoice && (
          <span className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full border-2 border-sidebar bg-muted text-muted-foreground">
            <BellOff className="size-3" />
          </span>
        )}
        {inVoice && (
          <span className="absolute -top-0.5 -right-0.5 size-4 rounded-full border-2 border-sidebar bg-green-500" />
        )}
      </button>
    </li>
  );
};

export const Rail = ({ app }) => {
  const { t } = useTranslation();
  const { servers, selectedId, screen } = app;
  const messages = useSyncExternalStore(directMessages.subscribe, directMessages.get);
  const ofPlugins = useConversations();
  const extensions = useExtensions();
  const dragged = useRef();
  const isInMessages = screen === 'messages';
  const unread = [...Object.values(messages), ...Object.values(ofPlugins)]
    .flatMap(({ conversations }) => conversations)
    .reduce((total, conversation) => total + conversation.unread, 0);

  const handleDrop = (id, index) => {
    if (dragged.current && dragged.current !== id) {
      send('move_server', { id: dragged.current, index });
    }

    dragged.current = undefined;
  };

  return (
    <nav
      className={RAIL}
      onContextMenu={(event) =>
        showMenu(event, {
          'add-server': () => setScreen('add-server'),
          settings: () => setScreen('settings')
        })
      }
    >
      <div className="group relative flex w-full shrink-0 items-center justify-center">
        <Mark isSelected={isInMessages} hasUnread={unread > 0} />
        <button
          title={t('messages')}
          className={cn(ROUND, isInMessages && 'rounded-2xl bg-primary text-primary-foreground')}
          onClick={() => setScreen(isInMessages ? 'none' : 'messages')}
        >
          <SharkBubble />
          <Badge count={unread} isImportant />
        </button>
      </div>

      {extensions.map(
        ({ id, parts: { calls } }) =>
          calls && (
            <Boundary key={id} isSilent>
              <calls.Rail />
            </Boundary>
          )
      )}

      <Separator className="!w-8 shrink-0" />

      <ul className="contents">
        {servers.map((server, index) => (
          <Server
            key={server.id}
            server={server}
            isSelected={server.id === selectedId && !isInMessages}
            onDragStart={() => (dragged.current = server.id)}
            onDrop={() => handleDrop(server.id, index)}
          />
        ))}
      </ul>

      <button title={t('addServer')} className={ROUND} onClick={() => setScreen('add-server')}>
        <Plus className="size-5" />
      </button>
      <button
        title={t('settings')}
        className={cn(ROUND, 'mt-auto', screen === 'settings' && 'rounded-2xl')}
        onClick={() => setScreen(screen === 'settings' ? 'none' : 'settings')}
      >
        <SlidersHorizontal className="size-5" />
      </button>
    </nav>
  );
};
