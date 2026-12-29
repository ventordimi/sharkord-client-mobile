// The right click where the client has no menu: on pictures and files, links,
// messages and people. The menu is a window of the app, this does what was
// picked there: a file comes through the page, which has the way to the server,
// a proxy too. A click on the card of a file saves it as well.

// emojis and avatars are smaller, those have the menus of the client
const SMALLEST_PICTURE = 64;
// a picture of 40 megapixels, larger ones are scaled down in the clipboard
const MOST_PIXELS = 40_000_000;

const parseUrl = (address) => {
  try {
    const url = new URL(address, location.href);

    return ['http:', 'https:', 'blob:'].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
};

const isUpload = (url) => url.origin === location.origin && url.pathname.startsWith('/public/');

// the client puts a link below everything that was sent
const hasLink = (element, url) =>
  [...(element.closest('div:has(> div > a)')?.querySelectorAll('a[href]') ?? [])].some(
    ({ href }) => href === url.href
  );

const findMedia = (target) => {
  const element = target.closest('img, video, audio');

  // calls and shares are streams, which have no address
  if (element?.currentSrc && !element.srcObject) {
    const url = parseUrl(element.currentSrc);
    const { width, height } = element.getBoundingClientRect();
    const isPicture = element instanceof HTMLImageElement;

    if (
      url &&
      (!isPicture || Math.max(width, height) >= SMALLEST_PICTURE || hasLink(element, url))
    ) {
      return { url, picture: isPicture ? element : null };
    }
  }

  const url = parseUrl(target.closest('a[href]')?.href);

  return url && isUpload(url) ? { url, picture: null } : null;
};

const click = (href, name) => {
  const link = document.createElement('a');

  link.href = href;
  // the name the server gives goes first
  link.download = name;
  link.click();
};

const nameOf = ({ pathname }) => {
  try {
    return decodeURIComponent(pathname.split('/').pop());
  } catch {
    return '';
  }
};

const download = async (url) => {
  if (url.origin === location.origin) {
    click(url.href, nameOf(url));

    return;
  }

  try {
    // links to other sites only lead there, unless the page has the file itself
    const response = await fetch(url, { credentials: 'omit' });

    if (!response.ok) {
      throw new Error(response.statusText);
    }

    const file = URL.createObjectURL(await response.blob());

    click(file, nameOf(url));
    setTimeout(() => URL.revokeObjectURL(file), 60_000);
  } catch {
    // the app opens it in the browser
    window.open(url.href);
  }
};

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const copyPicture = async ({ url }) => {
  // drawn anew, the one on the page may not be read when it is from elsewhere
  const picture = new Image();

  picture.crossOrigin = 'anonymous';
  picture.src = url.href;
  await picture.decode();

  const { naturalWidth, naturalHeight } = picture;
  const scale = Math.min(1, Math.sqrt(MOST_PIXELS / (naturalWidth * naturalHeight)));
  const canvas = document.createElement('canvas');

  canvas.width = Math.max(1, Math.round(naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(naturalHeight * scale));
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

  await window.__sharkordHost.invoke('page_picture', {
    png: await toBase64(blob)
  });
};

// the buttons the client shows above a message, by their pictures. the button is
// gone once the mouse is on the menu, what it does stays
const BUTTONS = {
  reply: 'reply',
  thread: 'message-square-text',
  edit: 'pencil',
  'pin-message': 'pin',
  'unpin-message': 'pin-off',
  erase: 'trash'
};

const toTask = (button) => {
  const key = Object.keys(button).find((name) => name.startsWith('__reactProps$'));
  const { onClick } = button[key] ?? {};

  return typeof onClick === 'function' && !button.disabled ? onClick : null;
};

const describeMessage = (target) => {
  const message = target.closest('[data-testid="message-item"]');

  if (!message || message.querySelector('[contenteditable="true"]')) {
    return { tasks: {}, text: '' };
  }

  const tasks = Object.fromEntries(
    Object.entries(BUTTONS)
      .map(([action, picture]) => {
        const button = message.querySelector(`button:has(> svg.lucide-${picture})`);

        return [action, button && toTask(button)];
      })
      .filter(([, task]) => task)
  );

  return { tasks, text: message.querySelector('.msg-content')?.innerText.trim() ?? '' };
};

const describePerson = (target) => {
  const person = target.closest('[data-testid="member-item"], [data-testid="dm-item"]');
  const text = person?.querySelector('.truncate')?.textContent.trim();

  return text ? { tasks: { open: () => person.click() }, text } : null;
};

let tasks = {};

const open = (menu, { url = '', text = '' } = {}) => {
  tasks = menu;
  window.__sharkordHost.send('show_items_menu', {
    items: { actions: Object.keys(menu), url, text }
  });
};

// these are done by the app itself
const byApp = () => {};

const listen = (isEarly, describe) =>
  window.addEventListener(
    'contextmenu',
    (event) => {
      const { target } = event;

      // the client, or a plugin on the server, has a menu there
      if (event.defaultPrevented || !(target instanceof Element) || !describe(target)) {
        return;
      }

      event.preventDefault();

      if (isEarly) {
        event.stopImmediatePropagation();
      }
    },
    isEarly
  );

// before the client: these are inside of messages
listen(true, (target) => {
  const media = findMedia(target);

  if (!media) {
    return false;
  }

  const { tasks: ofMessage } = describeMessage(target);

  open(
    {
      download: () => download(media.url),
      ...(media.picture && { 'copy-picture': () => copyPicture(media) }),
      'copy-link': byApp,
      ...ofMessage
    },
    { url: media.url.href }
  );

  return true;
});

listen(false, (target) => {
  const person = describePerson(target);

  if (person) {
    open({ ...person.tasks, 'copy-name': byApp }, person);

    return true;
  }

  const link = target.closest('a[href]');
  const url = link && parseUrl(link.href);
  const isLink = url && url.protocol !== 'blob:' && url.origin !== location.origin;
  const { tasks: ofMessage, text } = describeMessage(target);
  const menu = {
    ...(isLink && { 'open-link': byApp, 'copy-link': byApp }),
    ...(text && { 'copy-text': byApp, 'save-text': byApp }),
    ...ofMessage
  };

  if (Object.keys(menu).length === 0) {
    return false;
  }

  open(menu, { url: isLink ? url.href : '', text });

  return true;
});

window.__sharkordHost.on('menu-action', async (action) => {
  try {
    await tasks[action]?.();
  } catch (error) {
    console.warn(`[sharkord app] ${action} failed`, error);
  }
});

// older clients have no name for it, other links to files are text
const FILE_CARD = 'a[data-testid="file-card"], a.rounded-lg[href]';

// after the client and its plugins, the button to remove a file is on the card too
window.addEventListener('click', (event) => {
  const link = event.target instanceof Element ? event.target.closest(FILE_CARD) : null;
  const url = link && parseUrl(link.href);

  if (!event.defaultPrevented && url && isUpload(url)) {
    event.preventDefault();
    click(url.href, nameOf(url));
  }
});
