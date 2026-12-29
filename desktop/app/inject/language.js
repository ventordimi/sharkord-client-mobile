// The client keeps a language per server and takes that of the browser at
// first, which it then stores as if it was chosen. The app's language stands in
// for the browser's, until the user picks another one on that server.

const host = window.__sharkordHost;
const client = window.__sharkordClient;

const LANGUAGE = 'sharkord-language';
// the one the app has put there
const FROM_APP = 'sharkord-app-language';

const apply = (language) => {
  const current = localStorage.getItem(LANGUAGE);
  const last = localStorage.getItem(FROM_APP);
  const isChosen = current && last && current !== last;

  if (isChosen || (current === language && last === language)) {
    return false;
  }

  localStorage.setItem(LANGUAGE, language);
  localStorage.setItem(FROM_APP, language);

  return current !== language;
};

// `config` stays as it was when the page was opened first, also when it is
// loaded again. what came since then lasts as long as the page
try {
  apply(sessionStorage.getItem(FROM_APP) ?? host.config.language);
} catch (error) {
  console.warn('[sharkord app] the language could not be set', error);
}

// the client reads it when it starts
host.on('language', (language) => {
  sessionStorage.setItem(FROM_APP, language);

  if (apply(language)) {
    client.reloadUnnoticed();
  }
});
