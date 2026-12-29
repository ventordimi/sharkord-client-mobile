// Signs in again by itself after the server was away. The client tries for less
// than half a minute and then throws the saved login away, as it does when it is
// refused once. The server would still take it: a login is good for days there and
// outlives a restart. So it is put aside, and the page starts anew with it as soon
// as the server answers. No password is kept anywhere.

const TOKEN = 'sharkord-auto-login-token';
const ENABLED = 'sharkord-auto-login';
const KEPT = 'sharkord-app-kept-login';
const TRIES = 'sharkord-app-login-tries';
// before each try with a server that answers. it takes five logins a minute
const DELAYS_MS = [5_000, 15_000, 30_000, 60_000, 120_000];
const CLICK_MS = 1_000;

const isExpired = (token) => {
  try {
    const [, payload] = token.split('.');
    const { exp } = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')));

    return exp * 1000 <= Date.now();
  } catch {
    // of another kind, the server will tell
    return false;
  }
};

// `page` is what it asks of the page: { isConnected, isWanted, isBusy, isServerThere,
// reload, wait }. `isWanted` tells whether the user just signed out themselves
const createLoginKeeper = ({ local, session, page }) => {
  let isWaiting = false;

  const forget = () => {
    local.removeItem(KEPT);
    session.removeItem(TRIES);
  };

  const waitForServer = async () => {
    if (isWaiting) {
      return;
    }

    isWaiting = true;

    for (;;) {
      const tries = Number(session.getItem(TRIES) ?? 0);

      // it answers, and does not want this login
      if (tries >= DELAYS_MS.length) {
        forget();
        break;
      }

      await page.wait(DELAYS_MS[tries]);

      // signed in or out by hand meanwhile
      if (!local.getItem(KEPT) || page.isConnected()) {
        break;
      }

      if (page.isBusy() || !(await page.isServerThere())) {
        continue;
      }

      session.setItem(TRIES, String(tries + 1));
      page.reload();
      break;
    }

    isWaiting = false;
  };

  return {
    // before the client looks for its login. `given` is one from another device
    restore(given) {
      if (given && !local.getItem(TOKEN) && !local.getItem(KEPT)) {
        local.setItem(ENABLED, 'true');
        local.setItem(KEPT, given);
      }

      const kept = local.getItem(KEPT);

      if (!kept) {
        return;
      }

      local.removeItem(KEPT);

      if (local.getItem(ENABLED) !== 'false' && !local.getItem(TOKEN) && !isExpired(kept)) {
        local.setItem(TOKEN, kept);
      }
    },

    // `token` is the one the client is about to remove, null when there is none
    onRemoved(token) {
      // whoever signs out, or is thrown out, is still connected then
      if (page.isConnected() || page.isWanted()) {
        forget();
      } else if (token && !isExpired(token)) {
        local.setItem(KEPT, token);

        return waitForServer();
      }

      return undefined;
    },

    onConnected: forget
  };
};

if (window.__sharkordHost) {
  const client = window.__sharkordClient;
  const remove = Storage.prototype.removeItem;
  let clickedAt = -Infinity;

  const keeper = createLoginKeeper({
    local: localStorage,
    session: sessionStorage,
    page: {
      isConnected: () => !!client.getStore()?.getState().server.connected,
      isWanted: () => performance.now() - clickedAt < CLICK_MS,
      // someone types a password already
      isBusy: () => !!document.querySelector('input[type="password"]')?.value,
      isServerThere: () =>
        fetch('/info', { cache: 'no-store' }).then(
          ({ ok }) => ok,
          () => false
        ),
      reload: () => location.reload(),
      wait: (time) => new Promise((resolve) => setTimeout(resolve, time))
    }
  });

  keeper.restore(window.__sharkordHost.config.login);

  Storage.prototype.removeItem = function removeItem(name) {
    const token = this === localStorage && name === TOKEN ? this.getItem(TOKEN) : undefined;

    remove.call(this, name);

    if (token !== undefined) {
      keeper.onRemoved(token);
    }
  };

  window.addEventListener(
    'click',
    ({ isTrusted, target }) => {
      if (isTrusted && target instanceof Element && target.closest('button, [role="menuitem"]')) {
        clickedAt = performance.now();
      }
    },
    true
  );

  client.waitForStore().then((store) => {
    let wasConnected = false;

    const update = () => {
      const isConnected = !!store.getState().server.connected;

      if (isConnected && !wasConnected) {
        keeper.onConnected();
      }

      wasConnected = isConnected;
    };

    store.subscribe(update);
    update();
  });
}
