# Plugins of the app

The app takes every plugin made with the SDK of Sharkord that needs no server: its
`client/index.js` runs in the pages of all servers, as it would on a server. On top of that a
plugin can have a part for the app itself. Sharkord ignores that part.

```
my-plugin/
  manifest.json        as for Sharkord, and `app`
  client/index.js      for the pages of the servers, may be missing
  app/index.js         for the app, with more files next to it if it needs some
  app/style.css        optional
  bin/windows/tool.exe, bin/linux/tool    optional, the program of the plugin
```

Packed as `.tar.gz` it is installed in the settings, «Плагины». The user is asked before such a
plugin is enabled: it can do whatever the app can. From the catalog of Sharkord only the part for
the pages is ever taken.

```json
"app": {
  "sdkVersion": 1,
  "program": { "name": "tool", "dataVariable": "TOOL_DATA", "events": "next_events" }
}
```

The program speaks JSON-RPC 2.0, one line each, on its standard input and output, and ends when
the input does. `dataVariable` is the environment variable with its folder for data. `events` is
a method that answers with a list as soon as there is something new.

`downloads` of the program is for whoever takes the plugin over from another device, with another
system: `{ "windows": { "url", "sha256" }, "linux": …, "android-arm64": … }`. The address is of a
`.tar.gz` with the program somewhere in it, the sum is of the program itself.

## app/index.js

It exports `activate(context)`, which returns what the plugin brings, all of it optional:

| | |
| --- | --- |
| `settings` | `{ label(), icon, Content }`, a page in the settings after «Запуск» |
| `messages` | accounts next to those of the servers, see below |
| `calls` | `{ current, Rail, Panel }`: `current` is a value with `{ serverId, userId }` or null |
| `Background` | a component that is always there and shows nothing |

`messages` has `owns(serverId)`, the values `accounts` (`[{ id, name, iconUrl }]`) and
`conversations` (`{ [id]: { isConnected, conversations } }`), `findPeople(serverId)`,
`resolvePerson(person)`, `getActions(chat, role, isLinkable)` and `onAction(chat, action, minutes)`
for the menu of a chat, and the components `Conversation` (`serverId`, `userId`) and
`NewConversation` (`search`, `onDone`). The id of an account has a colon in it, such as `delta:1`.

With `addSaved(serverId, { text, files })` as well, the chat of a conversation with `isSpecial` and
without `isDevice` is the one for «Избранное», and gets what was saved in the app before.

`context` is in `context.js`: the program, its files, notifications, calls and texts. React and the
components of Sharkord are in `window.__SHARKORD_APP__.modules`, see `sdk.js`, and React also where
the SDK of Sharkord has it (`__SHARKORD_REACT__` and the others). A plugin must not bring its own.

Notifications of messages with a picture and buttons to answer are in `../notices.js`.

The plugin for Delta Chat is one of these.
