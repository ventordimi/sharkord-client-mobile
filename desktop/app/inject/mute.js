// A server the user has muted. The app holds back its notifications, here it
// is about the sound of new messages. The sounds of a call stay.

const host = window.__sharkordHost;
const client = window.__sharkordClient;

let isMuted = host.config.isMuted;

host.on('muted', (value) => {
  isMuted = value;
});

client.waitForStore().then((store) => {
  const { dispatch } = store;
  const setSounds = (payload) => dispatch({ type: 'app/setNotificationSounds', payload });

  // the client looks at the setting right after it has taken a new message
  store.dispatch = (action) => {
    const result = dispatch(action);

    if (
      isMuted &&
      action?.type === 'server/addMessages' &&
      action.payload.isLive &&
      store.getState().app.notificationSounds
    ) {
      setSounds(false);
      queueMicrotask(() => setSounds(true));
    }

    return result;
  };
});
