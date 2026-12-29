// Turns the conversations of all servers into a list of people. Someone who
// was linked on several servers is one contact.

export const toKey = ({ serverId, userId }) => `${serverId}:${userId}`;

export const isSameMember = (a, b) => toKey(a) === toKey(b);

// the notes on this device stand where an account does, see saved.js
export const SAVED = 'saved:local';

// what the user writes to themselves, here or in an account of a plugin
export const isSavedChat = ({ serverId, isSpecial, isDevice }) =>
  serverId === SAVED || (!!isSpecial && !isDevice);

// the first member is the main one, the others were linked to it
const toContact = (key, link, members) => {
  const [main, ...accounts] = members;

  return {
    key,
    link,
    main,
    accounts,
    name: main.name,
    emojis: main.emojis,
    avatarUrl: main.avatarUrl,
    isOnline: members.some(({ isOnline }) => isOnline),
    unread: members.reduce((total, { unread }) => total + unread, 0),
    lastMessageAt: Math.max(...members.map(({ lastMessageAt }) => lastMessageAt ?? 0))
  };
};

// `people` fills in linked people without a conversation yet, by the same key
export const buildContacts = (directMessages, links, people = {}, savedName = undefined) => {
  const members = new Map();

  for (const [serverId, { conversations }] of Object.entries(directMessages)) {
    for (const conversation of conversations) {
      const member = { ...conversation, serverId };

      members.set(toKey(member), member);
    }
  }

  const contacts = [];
  // those of all accounts are one, and always there. the first account has the main one
  const saved = [...members]
    .filter(([, member]) => isSavedChat(member))
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));

  saved.forEach(([key]) => members.delete(key));

  for (const link of links) {
    const linked = link.members
      .map((member) => {
        const key = toKey(member);
        const known = members.get(key);

        members.delete(key);

        return (
          known ??
          (people[key] && {
            unread: 0,
            lastMessageAt: 0,
            ...people[key],
            ...member
          })
        );
      })
      .filter(Boolean);

    if (linked.length > 0) {
      contacts.push(toContact(`link:${link.id}`, link, linked));
    }
  }

  for (const [key, member] of members) {
    contacts.push(toContact(key, null, [member]));
  }

  contacts.sort(
    (a, b) => !!b.main.isPinned - !!a.main.isPinned || b.lastMessageAt - a.lastMessageAt
  );

  if (saved.length > 0) {
    const own = saved.map(([, member]) => ({
      ...member,
      name: savedName ?? member.name,
      isArchived: false
    }));

    contacts.unshift({ ...toContact('saved', null, own), isSaved: true });
  }

  return contacts;
};

// people without a conversation, as contacts that can be written to and linked.
// `people` is by key, `shown` are the contacts in the list
export const findOthers = (people, contacts, query) => {
  const known = new Set(
    contacts.flatMap(({ main, accounts }) => [main, ...accounts].map((member) => toKey(member)))
  );

  return Object.entries(people)
    .filter(([key, { name }]) => !known.has(key) && name.toLowerCase().includes(query))
    .map(([key, person]) => toContact(key, null, [{ unread: 0, lastMessageAt: 0, ...person }]))
    .sort((a, b) => a.name.localeCompare(b.name));
};

const toMember = ({ serverId, userId }) => ({ serverId, userId });

const findLink = (links, person) =>
  links.find(({ members }) => members.some((member) => isSameMember(member, person)));

// a person has one main account. whoever is linked below another one, or has
// accounts below, stays there
export const canLink = (links, person) => !findLink(links, person);

// main accounts and those that are in no link, but nobody has two accounts on a server
export const canLinkTo = (links, person, target) => {
  const members = findLink(links, target)?.members ?? [target];

  return (
    canLink(links, person) &&
    isSameMember(members[0], target) &&
    members.every(({ serverId }) => serverId !== person.serverId)
  );
};

// `person` moves below `target`, the main one of the two
export const linkAccount = (links, person, target) => {
  if (!canLinkTo(links, person, target)) {
    return links;
  }

  const link = findLink(links, target);

  if (!link) {
    return [...links, { id: toKey(target), members: [toMember(target), toMember(person)] }];
  }

  return links.map((entry) =>
    entry === link ? { ...entry, members: [...entry.members, toMember(person)] } : entry
  );
};

// changes places with the main one
export const makeMain = (links, account) =>
  links.map((link) =>
    link === findLink(links, account)
      ? {
          id: toKey(account),
          members: [
            toMember(account),
            ...link.members.filter((member) => !isSameMember(member, account))
          ]
        }
      : link
  );

export const unlinkAccount = (links, account) =>
  links
    .map((link) => ({
      ...link,
      members: link.members.filter((member) => !isSameMember(member, account))
    }))
    .filter(({ members }) => members.length > 1);
