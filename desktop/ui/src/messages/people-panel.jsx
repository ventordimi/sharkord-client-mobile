import { IconButton, Input } from '@sharkord/ui';
import { ChevronLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { byApp, showMenu } from '../menus';
import { Avatar } from './avatar';
import { toKey } from './contacts';
import { Name } from './name';
import { Place } from './place';
import { askPeople } from './people';

const normalize = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// everyone on the given servers, in place of the list of conversations.
// whoever the user talks to comes first. `likelyName` moves people called the
// same up, `lastMessages` has the times by key
export const PeoplePanel = ({
  servers,
  title,
  hint,
  likelyName,
  lastMessages,
  person: subject,
  isOffered,
  onPick,
  onClose,
  children
}) => {
  const { t } = useTranslation();
  const [people, setPeople] = useState([]);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let isClosed = false;

    for (const server of servers) {
      askPeople(server.id)
        .then((found) => {
          if (!isClosed) {
            setPeople((known) => [
              ...known.filter(({ serverId }) => serverId !== server.id),
              ...found.map((person) => ({
                ...person,
                serverId: server.id,
                server
              }))
            ]);
          }
        })
        .catch((error) => console.warn('no people from a server', error));
    }

    return () => {
      isClosed = true;
    };
    // the list is taken once, when the panel opens
  }, []);

  const wanted = likelyName ? normalize(likelyName) : '';
  const isLikely = ({ name }) => wanted !== '' && normalize(name) === wanted;
  const timeOf = (person) => lastMessages.get(toKey(person)) ?? 0;
  const shown = people
    .filter(isOffered)
    .filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort(
      (a, b) => isLikely(b) - isLikely(a) || timeOf(b) - timeOf(a) || a.name.localeCompare(b.name)
    );
  const groups = [
    {
      label: 'withConversation',
      members: shown.filter((person) => timeOf(person) > 0)
    },
    {
      label: 'withoutConversation',
      members: shown.filter((person) => timeOf(person) === 0)
    }
  ].filter(({ members }) => members.length > 0);

  return (
    <>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3">
        <IconButton
          variant="ghost"
          size="sm"
          icon={ChevronLeft}
          title={t('back')}
          onClick={onClose}
        />
        <h1 className="truncate font-semibold">
          {title} {subject && <Name person={subject} />}
        </h1>
      </div>
      {hint && <p className="px-4 pt-3 text-xs text-muted-foreground">{hint}</p>}
      {/* the input grows in a column */}
      <div className="p-2">
        <Input
          autoFocus
          placeholder={t('searchPeople')}
          value={search}
          onChange={({ target }) => setSearch(target.value)}
        />
      </div>
      {children?.(search.trim())}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {groups.map(({ label, members }) => (
          <section key={label}>
            <h2 className="px-2 pt-3 pb-1 text-xs font-semibold text-muted-foreground">
              {t(label)}
            </h2>
            {members.map((person) => (
              <button
                key={toKey(person)}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent"
                onClick={() => onPick(person)}
                onContextMenu={(event) =>
                  showMenu(event, { 'copy-name': byApp }, { text: person.name })
                }
              >
                <Avatar person={person} hasStatus={!person.isGroup && !person.isSpecial} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">
                    <Name person={person} />
                  </span>
                  <Place server={person.server} />
                </span>
              </button>
            ))}
          </section>
        ))}
        {shown.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">{t('nobodyFound')}</p>
        )}
      </div>
    </>
  );
};
