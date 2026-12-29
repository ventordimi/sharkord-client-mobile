import { cn, IconButton, Input, UnreadCount } from '@sharkord/ui';
import { BellOff, Link2, Pin, SquarePen, Unlink } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { directMessages, getPictureUrl, invoke, listen, send } from '../app-bridge';
import { useExtensions } from '../extensions';
import { Boundary } from '../extensions/boundary';
import { findOwner, useAccounts, useConversations, useValues } from '../extensions/messages';
import { ServerIcon } from '../rail';
import { byApp, showMenu } from '../menus';
import { Avatar } from './avatar';
import {
  SAVED,
  buildContacts,
  canLink,
  canLinkTo,
  findOthers,
  isSameMember,
  isSavedChat,
  linkAccount,
  makeMain,
  toKey,
  unlinkAccount
} from './contacts';
import { closeChat, eraseChat } from './end-chat';
import { Name } from './name';
import { askPeople, resolvePerson } from './people';
import { PeoplePanel } from './people-panel';
import { Place } from './place';
import { moveNotes, notes } from './saved';
import { SavedPicture } from './saved-chat';
import { openChat, selection } from './selection';

// everyone on the given servers, by key. asked for again with every other list of servers
const usePeople = (serverIds) => {
  const [people, setPeople] = useState({});
  const servers = [...new Set(serverIds)].sort().join();

  useEffect(() => {
    let isOver = false;

    // nobody of a server, or of a plugin, that is gone meanwhile
    setPeople((known) =>
      Object.fromEntries(
        Object.entries(known).filter(([, { serverId }]) => servers.split(',').includes(serverId))
      )
    );

    for (const serverId of servers.split(',').filter(Boolean)) {
      askPeople(serverId)
        .then((found) => {
          if (isOver) {
            return;
          }

          setPeople((known) => ({
            ...Object.fromEntries(
              Object.entries(known).filter(([, person]) => person.serverId !== serverId)
            ),
            ...Object.fromEntries(
              found.map((person) => [`${serverId}:${person.userId}`, { ...person, serverId }])
            )
          }));
        })
        .catch((error) => console.warn('no people from a server', error));
    }

    return () => {
      isOver = true;
    };
  }, [servers]);

  return people;
};

// the server shows the conversation itself, in its page right of the list
const useConversation = (selected, isConnected) => {
  const [error, setError] = useState(null);
  // those of plugins are shown here
  const { serverId, userId } = findOwner(selected?.serverId) ? {} : (selected ?? {});

  useEffect(() => {
    setError(null);

    if (!serverId || !isConnected) {
      send('close_conversation');

      return;
    }

    invoke('show_conversation', { serverId, userId }).catch((reason) => setError(String(reason)));
  }, [serverId, userId, isConnected]);

  return error;
};

// what did not work, for calls of plugins
const attempt = async (t, task) => {
  try {
    await task();
  } catch (error) {
    console.error('messages:', error);
    toast.error(t('failed', { reason: String(error?.message ?? error) }));
  }
};

const Row = ({ isSelected, unread, action, className, onSelect, onMenu, children }) => {
  const { t } = useTranslation();

  return (
    <div
      className={cn(
        'group flex items-center rounded text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground',
        isSelected && 'bg-accent text-accent-foreground',
        className
      )}
      onContextMenu={onMenu}
    >
      <button
        className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left"
        onClick={onSelect}
      >
        {children}
        <UnreadCount count={unread} />
      </button>
      {action && (
        <IconButton
          icon={action.icon}
          variant="ghost"
          size="sm"
          title={t(action.label)}
          className="mr-1 hidden group-hover:flex"
          onClick={action.onClick}
        />
      )}
    </div>
  );
};

const showMenuOf = (event, { contact, person, role, isLinkable, onOpen }) => {
  if (person.serverId === SAVED) {
    showMenu(event, { open: onOpen });

    return;
  }

  const key = role === 'linked' ? toKey(person) : contact.key;

  const owner = findOwner(person.serverId);

  if (owner && person.userId > 0) {
    send('show_chat_menu', {
      chat: { key: toKey(person), actions: owner.messages.getActions(person, role, isLinkable) }
    });
  } else if (person.channelId) {
    // a conversation of a server
    const links = {
      free: isLinkable ? ['link'] : [],
      main: ['unlink-all'],
      linked: ['make-main', 'unlink']
    };

    send('show_chat_menu', {
      chat: { key: toKey(person), actions: [...links[role], 'close', 'delete'] }
    });
  } else if (isLinkable || role !== 'free') {
    send('show_contact_menu', { key, role });
  } else {
    showMenu(event, { open: onOpen, 'copy-name': byApp }, { text: person.name });
  }
};

const Contact = ({ contact, servers, selected, isLinkable, onSelect, onLink, onUnlink }) => {
  const { t } = useTranslation();
  const { main, accounts } = contact;
  const isSelected = (member) => !!selected && isSameMember(member, selected);
  const findServer = (id) => servers.find((server) => server.id === id);

  return (
    <div>
      <Row
        isSelected={isSelected(main)}
        unread={main.unread}
        action={isLinkable && { icon: Link2, label: 'link', onClick: onLink }}
        onSelect={() => onSelect(main)}
        onMenu={(event) =>
          showMenuOf(event, {
            contact,
            person: main,
            role: contact.link ? 'main' : 'free',
            isLinkable,
            onOpen: () => onSelect(main)
          })
        }
      >
        {contact.isSaved ? (
          <SavedPicture />
        ) : (
          <Avatar person={contact} hasStatus={!main.isGroup && !main.isSpecial} />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate">
            <Name person={contact} />
            {main.isPinned && <Pin className="ml-1 inline size-3 text-muted-foreground" />}
            {main.isMuted && <BellOff className="ml-1 inline size-3 text-muted-foreground" />}
          </span>
          <Place server={findServer(main.serverId)} note={main.note} />
        </span>
      </Row>
      {accounts.map((account) => {
        const server = findServer(account.serverId);

        return (
          <Row
            key={toKey(account)}
            className="ml-6"
            isSelected={isSelected(account)}
            unread={account.unread}
            action={
              !contact.isSaved && {
                icon: Unlink,
                label: 'unlink',
                onClick: () => onUnlink(account)
              }
            }
            onSelect={() => onSelect(account)}
            onMenu={(event) =>
              showMenuOf(event, {
                contact,
                person: account,
                role: contact.isSaved ? 'free' : 'linked',
                isLinkable: !contact.isSaved,
                onOpen: () => onSelect(account)
              })
            }
          >
            <span className="flex size-5 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary">
              {/* the picture every server without its own has says nothing */}
              <ServerIcon
                iconUrl={server && getPictureUrl(server, server.iconUrl)}
                fallback={
                  <Avatar person={account} className="size-5 text-[10px]" hasStatus={false} />
                }
              />
            </span>
            <span className="min-w-0 flex-1 truncate">
              <Name person={account} /> · {server?.name ?? account.note}
            </span>
          </Row>
        );
      })}
    </div>
  );
};

export const Messages = ({ app: { servers: realServers, links } }) => {
  const { t } = useTranslation();
  const ofServers = useSyncExternalStore(directMessages.subscribe, directMessages.get);
  const ofPlugins = useConversations();
  const pluginAccounts = useAccounts();
  const extensions = useExtensions();
  const selected = useSyncExternalStore(selection.subscribe, selection.get);
  const call = useValues(
    ({ calls }) => calls?.current,
    (all) => all.find(Boolean) ?? null
  );
  const ownNotes = useSyncExternalStore(notes.subscribe, notes.get);
  const direct = useMemo(() => {
    const all = { ...ofServers, ...ofPlugins };
    const isElsewhere = Object.values(ofPlugins).some(({ conversations }) =>
      conversations.some(isSavedChat)
    );

    // a plugin that can not take them leaves them here
    return isElsewhere && ownNotes.length === 0
      ? all
      : {
          ...all,
          [SAVED]: {
            isConnected: false,
            conversations: [
              {
                userId: 0,
                name: t('saved'),
                note: t('onThisDevice'),
                unread: 0,
                lastMessageAt: ownNotes.at(-1)?.at ?? 0,
                isSpecial: true
              }
            ]
          }
        };
  }, [ofServers, ofPlugins, ownNotes, t]);
  // an account of a plugin is one more place people are at
  const servers = useMemo(
    () => [...realServers, ...pluginAccounts.map((account) => ({ ...account, isOfPlugin: true }))],
    [realServers, pluginAccounts]
  );
  const [search, setSearch] = useState('');
  // 'new', or the contact that is to be linked to someone
  const [panel, setPanel] = useState(null);
  const connected = servers.filter(({ id }) => direct[id]?.isConnected);
  const query = search.trim().toLowerCase();
  const linkedServers = links.flatMap(({ members }) => members.map(({ serverId }) => serverId));
  const people = usePeople(
    connected.map(({ id }) => id).filter((id) => query || linkedServers.includes(id))
  );
  const contacts = useMemo(
    () => buildContacts(direct, links, people, t('saved')),
    [direct, links, people, t]
  );
  const shown = contacts.filter(
    ({ main, accounts: linked }) =>
      // the archive only comes up in a search
      (query || !main.isArchived) &&
      [main, ...linked].some(({ name }) => name.toLowerCase().includes(query))
  );
  // whoever has no conversation, such as an account that was just unlinked
  const others = query
    ? findOthers(people, contacts, query).filter(({ main }) =>
        connected.some(({ id }) => id === main.serverId)
      )
    : [];
  const selectedServer = servers.find(({ id }) => id === selected?.serverId);
  // a page that was loaded anew knows nothing of the conversation
  const isReady =
    !!direct[selected?.serverId]?.isConnected && selectedServer?.connection === 'connected';
  const error = useConversation(selected, isReady);

  const select = (person) => {
    setPanel(null);
    attempt(t, async () => openChat(await resolvePerson(person)));
  };

  const unlink = (account) => {
    send('set_links', { links: unlinkAccount(links, account) });
  };

  const handleAction = useRef();

  handleAction.current = ({ key, action, minutes }) => {
    const chat = contacts
      .flatMap(({ main, accounts: linked }) => [main, ...linked])
      .find((entry) => toKey(entry) === key);

    if (chat && findOwner(chat.serverId)?.messages.onAction(chat, action, minutes)) {
      return;
    }

    if (action === 'close' || action === 'delete') {
      if (chat?.channelId) {
        (action === 'close' ? closeChat : eraseChat)(t, chat);
      }

      return;
    }

    if (action === 'link') {
      setPanel(
        [...contacts, ...others].find(
          (contact) => contact.key === key || toKey(contact.main) === key
        ) ?? null
      );

      return;
    }

    const { link } =
      contacts.find((contact) => contact.key === key || toKey(contact.main) === key) ?? {};

    // some of the accounts can be out of sight, when their server is not connected
    if (link) {
      send('set_links', { links: links.filter((entry) => entry !== link) });

      return;
    }

    const account = contacts
      .flatMap(({ accounts }) => accounts)
      .find((entry) => toKey(entry) === key);

    if (account && action === 'make-main') {
      send('set_links', { links: makeMain(links, account) });
    } else if (account) {
      unlink(account);
    }
  };

  // an account that is new here takes the notes of this device
  useEffect(() => {
    moveNotes(extensions);
  }, [extensions, ofPlugins]);

  // from the menu, which is a window of its own
  useEffect(() => {
    const unlisten = listen('contact-action', ({ payload }) => handleAction.current(payload));

    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  // not one that was deleted, or whose account is gone
  const owner = findOwner(selected?.serverId);
  const isOwnOpen =
    !!owner &&
    !!direct[selected.serverId]?.conversations.some(({ userId }) => userId === selected.userId);
  const isCallShown = isOwnOpen && !!call && isSameMember(selected, call);
  const otherServers = ({ main }) => connected.filter(({ id }) => id !== main.serverId);
  const isLinkable = (contact) =>
    !contact.isSaved && canLink(links, contact.main) && otherServers(contact).length > 0;
  const lastMessages = new Map(
    contacts
      .flatMap(({ main, accounts }) => [main, ...accounts])
      .filter(({ lastMessageAt }) => lastMessageAt)
      .map((member) => [toKey(member), member.lastMessageAt])
  );

  // the one that was picked is the main one
  const handleLink = (target) => {
    const { main } = panel;

    setPanel(null);
    // someone of a plugin without a conversation gets one
    attempt(t, async () =>
      send('set_links', {
        links: linkAccount(links, await resolvePerson(main), await resolvePerson(target))
      })
    );
  };

  return (
    <div className="flex h-full">
      {/* 288 px as in app/src/views.rs */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-border bg-card">
        {panel === 'new' && (
          <PeoplePanel
            servers={connected}
            title={t('newMessage')}
            lastMessages={lastMessages}
            isOffered={() => true}
            onPick={select}
            onClose={() => setPanel(null)}
          >
            {(search) =>
              extensions.map(
                ({ id, parts: { messages } }) =>
                  messages?.NewConversation && (
                    <Boundary key={id} isSilent>
                      <messages.NewConversation search={search} onDone={() => setPanel(null)} />
                    </Boundary>
                  )
              )
            }
          </PeoplePanel>
        )}
        {panel && panel !== 'new' && (
          <PeoplePanel
            servers={otherServers(panel)}
            title={t('linkTitle')}
            person={panel}
            hint={t('linkHint')}
            likelyName={panel.name}
            lastMessages={lastMessages}
            isOffered={(target) => !isSavedChat(target) && canLinkTo(links, panel.main, target)}
            onPick={handleLink}
            onClose={() => setPanel(null)}
          />
        )}
        {!panel && (
          <>
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
              <h1 className="truncate font-semibold">{t('messages')}</h1>
              <IconButton
                variant="ghost"
                size="sm"
                icon={SquarePen}
                title={t('newMessage')}
                disabled={connected.length === 0}
                onClick={() => setPanel('new')}
              />
            </div>
            <div className="p-2 pb-0">
              <Input
                placeholder={t('searchPeople')}
                value={search}
                onChange={({ target }) => setSearch(target.value)}
              />
            </div>
            <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
              {shown.map((contact) => (
                <Contact
                  key={contact.key}
                  contact={contact}
                  servers={servers}
                  selected={selected}
                  isLinkable={isLinkable(contact)}
                  onSelect={select}
                  onLink={() => setPanel(contact)}
                  onUnlink={unlink}
                />
              ))}
              {others.length > 0 && (
                <h2 className="px-2 pt-3 pb-1 text-xs font-semibold text-muted-foreground">
                  {t('peopleOnServers')}
                </h2>
              )}
              {others.map((contact) => (
                <Contact
                  key={contact.key}
                  contact={contact}
                  servers={servers}
                  selected={selected}
                  isLinkable={isLinkable(contact)}
                  onSelect={select}
                  onLink={() => setPanel(contact)}
                  onUnlink={unlink}
                />
              ))}
              {query && shown.length + others.length === 0 && (
                <p className="py-8 text-center text-sm text-muted-foreground">{t('nobodyFound')}</p>
              )}
              {!query && contacts.every(({ isSaved }) => isSaved) && (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {t('noConversations')}
                </p>
              )}
            </div>
          </>
        )}
        {call &&
          !isCallShown &&
          extensions.map(({ id, parts: { calls } }) => calls && <calls.Panel key={id} />)}
      </aside>

      {isOwnOpen && (
        <Boundary key={toKey(selected)}>
          <owner.messages.Conversation serverId={selected.serverId} userId={selected.userId} />
        </Boundary>
      )}

      {/* only seen while no conversation covers it */}
      <p
        className={cn(
          'm-auto p-6 text-center text-sm text-muted-foreground',
          isOwnOpen && 'hidden'
        )}
      >
        {(!selectedServer || (owner && !isOwnOpen)) && t('pickConversation')}
        {selectedServer && !owner && !isReady && t('offline', { server: selectedServer.name })}
        {error && t('failed', { reason: error })}
      </p>
    </div>
  );
};
