// The client throws its login away when the network is bad for a while, which on a phone is
// every day. The app has a copy and puts it where keep-login.js looks for one, unless the
// user signed out by themselves. Runs before that.

const TOKEN = 'sharkord-auto-login-token';
const KEPT = 'sharkord-app-kept-login';

if (
  config.login &&
  !localStorage.getItem(TOKEN) &&
  !sessionStorage.getItem('sharkord-app-has-left') &&
  localStorage.getItem('sharkord-auto-login') !== 'false'
) {
  localStorage.setItem(KEPT, config.login);
}
