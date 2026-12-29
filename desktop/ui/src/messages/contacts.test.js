import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildContacts,
  canLink,
  canLinkTo,
  findOthers,
  linkAccount,
  makeMain,
  unlinkAccount
} from './contacts.js';

const conversation = (userId, name, lastMessageAt, unread = 0) => ({
  userId,
  name,
  lastMessageAt,
  unread,
  channelId: userId * 10,
  avatarUrl: null,
  isOnline: false
});

const direct = {
  a: {
    conversations: [conversation(1, 'Anna', 100, 2), conversation(2, 'Boris', 300)]
  },
  b: { conversations: [conversation(7, 'anya', 200, 1)] }
};

test('everyone is a contact of their own, the latest first', () => {
  assert.deepEqual(
    buildContacts(direct, []).map(({ name }) => name),
    ['Boris', 'anya', 'Anna']
  );
});

const find = (contacts, name) => contacts.find((contact) => contact.name === name);

const anna = { serverId: 'a', userId: 1 };
const boris = { serverId: 'a', userId: 2 };
const anya = { serverId: 'b', userId: 7 };
const ann = { serverId: 'c', userId: 9 };

test('whoever was picked is the main one and gives the name', () => {
  const contacts = buildContacts(direct, linkAccount([], anna, anya));
  const contact = find(contacts, 'anya');

  assert.equal(contacts.length, 2);
  assert.equal(contact.unread, 3);
  assert.equal(contact.main.serverId, 'b');
  assert.deepEqual(
    contact.accounts.map(({ name }) => name),
    ['Anna']
  );
});

test('can be linked the other way round after it was unlinked', () => {
  const links = linkAccount([], anna, anya);
  const free = unlinkAccount(links, anna);

  assert.deepEqual(free, []);
  assert.deepEqual(linkAccount(free, anya, anna)[0].members, [anna, anya]);
});

test('only main accounts take others', () => {
  const links = linkAccount([], anna, anya);

  assert.ok(!canLink(links, anna));
  assert.ok(!canLink(links, anya));
  assert.ok(canLink(links, boris));
  // below another one already
  assert.ok(!canLinkTo(links, ann, anna));
  assert.ok(canLinkTo(links, ann, anya));
  // has an account on that server already
  assert.ok(!canLinkTo(links, boris, anya));
  assert.equal(linkAccount(links, boris, anya), links);
});

test('takes more accounts and gives them back', () => {
  const one = linkAccount([], anna, anya);
  const two = linkAccount(one, ann, anya);

  assert.equal(two.length, 1);
  assert.deepEqual(two[0].members, [anya, anna, ann]);
  assert.deepEqual(unlinkAccount(two, ann), one);
});

test('another account becomes the main one', () => {
  const links = linkAccount(linkAccount([], anna, anya), ann, anya);
  const [link] = makeMain(links, ann);

  assert.deepEqual(link.members, [ann, anya, anna]);
  assert.equal(link.id, 'c:9');
});

test('a linked person nobody wrote to yet is known by the people list', () => {
  const links = [
    {
      id: 'x',
      members: [
        { serverId: 'a', userId: 1 },
        { serverId: 'c', userId: 9 }
      ]
    }
  ];

  assert.equal(find(buildContacts(direct, links), 'Anna').accounts.length, 0);
  assert.equal(
    find(buildContacts(direct, links, { 'c:9': { name: 'Ann' } }), 'Anna').accounts[0].name,
    'Ann'
  );
});

test('an unlinked person without a conversation is still found', () => {
  const people = {
    'c:9': { serverId: 'c', userId: 9, name: 'Anna C' },
    'b:7': { serverId: 'b', userId: 7, name: 'anya' }
  };
  const linked = linkAccount([], people['c:9'], anna);
  const search = (links) => findOthers(people, buildContacts(direct, links, people), 'an');

  assert.deepEqual(search(linked), []);

  const [found] = search(unlinkAccount(linked, people['c:9']));

  assert.equal(found.name, 'Anna C');
  assert.equal(linkAccount([], found.main, boris).length, 1);
  assert.equal(linkAccount([], boris, found.main).length, 1);
});

test('the favourites of all accounts are one contact, before all others', () => {
  const chat = (userId, more) => ({ userId, name: `${userId}`, unread: 0, lastMessageAt: 1, ...more });
  const contacts = buildContacts(
    {
      'delta:1': { conversations: [chat(1, { isPinned: true }), chat(2, { isSpecial: true })] },
      'delta:2': {
        conversations: [chat(3, { isSpecial: true }), chat(4, { isSpecial: true, isDevice: true })]
      }
    },
    [],
    {},
    'Favourites'
  );

  assert.deepEqual(
    contacts.map(({ name, isSaved, accounts }) => [name, !!isSaved, accounts.length]),
    [
      ['Favourites', true, 1],
      ['1', false, 0],
      ['4', false, 0]
    ]
  );
});
