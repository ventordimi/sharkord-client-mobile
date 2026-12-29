// The app's own plugins on every server. The client keeps what plugins bring
// in its store and draws it from there, so the app's are put next to those of
// the server. A plugin that the server has as well is left to the server.

const host = window.__sharkordHost;
const client = window.__sharkordClient;

const MENUS = /_context_menu$/;

// plugins that are loaded, and what they brought: id -> { plugin, parts }
const loaded = new Map();

const isComponent = (value) =>
  typeof value === 'function' ||
  (typeof value === 'object' && value !== null && '$$typeof' in value);

const listOf = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);

const labeled = (value) =>
  listOf(value).filter(({ id, label, component }) => id && label && isComponent(component));

const named = (value) =>
  Object.fromEntries(Object.entries(value ?? {}).filter(([, component]) => isComponent(component)));

// what the client's parsePluginSlots makes of a module
const toSlots = (module) => {
  const slots = {
    ...Object.fromEntries(
      Object.entries(module.components ?? {}).map(([slot, entries]) => [slot, listOf(entries)])
    ),
    ...Object.fromEntries(
      Object.entries(module.contextMenus ?? {})
        .filter(([slot]) => MENUS.test(slot))
        .map(([slot, items]) => [
          slot,
          listOf(items).filter(
            ({ id, label, onSelect }) => id && label && typeof onSelect === 'function'
          )
        ])
    ),
    link_preview: listOf(module.linkPreviews),
    message_renderer: listOf(module.messageRenderers),
    background: isComponent(module.Background) ? [module.Background] : []
  };

  return Object.fromEntries(Object.entries(slots).filter(([, entries]) => entries.length > 0));
};

// by the name in the store, with the action that sets it
const PARTS = {
  pluginComponents: { action: 'server/setPluginComponents', from: toSlots },
  pluginTabs: { action: 'server/setPluginTabs', from: ({ tabs }) => labeled(tabs) },
  pluginPages: { action: 'server/setPluginPages', from: ({ pages }) => labeled(pages) },
  pluginMessageComponents: {
    action: 'server/setPluginMessageComponents',
    from: ({ messageComponents }) => named(messageComponents)
  },
  pluginStreamComponents: {
    action: 'server/setPluginStreamComponents',
    from: ({ streamComponents }) => named(streamComponents)
  }
};

const load = async (plugin) => {
  const response = await fetch(`${host.config.filesUrl}/plugins/${plugin.id}.js`);

  if (!response.ok) {
    throw new Error(`status ${response.status}`);
  }

  const url = URL.createObjectURL(new Blob([await response.text()], { type: 'text/javascript' }));

  try {
    const module = await import(url);

    return Object.fromEntries(
      Object.entries(PARTS).map(([name, { from }]) => [name, from(module)])
    );
  } finally {
    URL.revokeObjectURL(url);
  }
};

const isOwn = (metadata) => metadata.isFromApp === true;

client.waitForStore().then((store) => {
  let isAdding = false;

  // the server's list replaces all of it now and then
  const add = () => {
    const { server } = store.getState();

    if (isAdding || !server.connected) {
      return;
    }

    isAdding = true;

    try {
      const others = server.pluginsMetadata.filter((metadata) => !isOwn(metadata));
      const taken = new Set(others.map(({ pluginId }) => pluginId));
      const own = [...loaded.values()].filter(({ plugin }) => !taken.has(plugin.id));
      const known = server.pluginsMetadata.filter(isOwn);

      if (
        known.length !== own.length ||
        own.some(({ plugin }) => !known.some(({ pluginId }) => pluginId === plugin.id))
      ) {
        store.dispatch({
          type: 'server/setPluginsMetadata',
          payload: [
            ...others,
            ...own.map(({ plugin }) => ({
              pluginId: plugin.id,
              name: plugin.name,
              description: plugin.description,
              version: plugin.version,
              avatarUrl: plugin.logo,
              directMessages: false,
              settings: {},
              isFromApp: true
            }))
          ]
        });
      }

      for (const [name, { action }] of Object.entries(PARTS)) {
        const current = store.getState().server[name];

        if (own.some(({ plugin, parts }) => current[plugin.id] !== parts[name])) {
          store.dispatch({
            type: action,
            payload: {
              ...current,
              ...Object.fromEntries(own.map(({ plugin, parts }) => [plugin.id, parts[name]]))
            }
          });
        }
      }
    } finally {
      isAdding = false;
    }
  };

  const update = async (plugins) => {
    const wanted = new Map(plugins.map((plugin) => [plugin.id, plugin]));

    for (const [id, { plugin }] of loaded) {
      if (wanted.get(id)?.version !== plugin.version) {
        loaded.delete(id);
        // what a script did to the page only goes away with the page
        client.reloadUnnoticed();
      }
    }

    await Promise.all(
      plugins
        .filter(({ id }) => !loaded.has(id))
        .map(async (plugin) => {
          try {
            loaded.set(plugin.id, { plugin, parts: await load(plugin) });
          } catch (error) {
            console.error(`[sharkord app] the plugin ${plugin.id} did not load`, error);
          }
        })
    );
    add();
  };

  store.subscribe(add);
  host.on('plugins', update);
  update(host.config.plugins ?? []);
});
