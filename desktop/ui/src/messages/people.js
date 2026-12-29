// Who there is on a server, or in an account of a plugin.

import { askPage } from '../app-bridge';
import { findOwner } from '../extensions/messages';

export const askPeople = async (serverId) => {
  const owner = findOwner(serverId);
  const people = await (owner ? owner.messages.findPeople(serverId) : askPage(serverId, 'people'));

  return Array.isArray(people) ? people : [];
};

// someone of a plugin may have no conversation yet, it makes one
export const resolvePerson = async (person) =>
  findOwner(person.serverId)?.messages.resolvePerson(person) ?? person;
