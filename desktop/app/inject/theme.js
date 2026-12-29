// Draws the page in the theme chosen in the app, with the animations of the
// Themes plugin. `colors` and `motion` are finished CSS, see ui/src/themes.

const host = window.__sharkordHost;

// one of its own wins over the page's styles, the plugin on a server included
const sheet = new CSSStyleSheet();

document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

const POPUPS =
  '[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=tooltip],[aria-modal=true],dialog[open],[popover],[data-radix-popper-content-wrapper]';
const NEVER = '[data-sonner-toast],[data-sonner-toaster]';
const NO_POPUP_TAG = /^(STYLE|SCRIPT|LINK|META|NOSCRIPT|TEMPLATE)$/;

let animatesPopups = false;

const isClear = (color) => !color || color === 'transparent' || /(,\s*0|\/\s*0)\)$/.test(color);

const isFloating = (element) => {
  const { position, zIndex } = getComputedStyle(element);

  return ['fixed', 'absolute'].includes(position) && (parseInt(zIndex, 10) || 0) >= 40;
};

const coversScreen = (element) => {
  const { width, height } = element.getBoundingClientRect();

  return width >= innerWidth * 0.95 && height >= innerHeight * 0.95;
};

const markPopup = (element) => {
  if (!element || element.dataset.thmPop) {
    return;
  }

  // the wrapper is moved by a transform, so what is inside gets animated
  if (element.hasAttribute('data-radix-popper-content-wrapper')) {
    markPopup(element.firstElementChild);

    return;
  }

  element.dataset.thmPop = '1';

  if (element.matches('[data-slot$="-overlay"]')) {
    return;
  }

  if (element.matches('[role=tooltip],[data-slot="tooltip-content"]')) {
    element.classList.add('thm-tip');

    return;
  }

  const isModal = element.matches('[role=dialog],[role=alertdialog],[aria-modal=true],dialog');

  if (isModal || !coversScreen(element)) {
    element.classList.add('thm-pop');

    return;
  }

  if (!isClear(getComputedStyle(element).backgroundColor)) {
    element.classList.add('thm-backdrop');
  }

  [...element.children].filter((child) => !coversScreen(child)).forEach(markPopup);
};

const inspect = (element) => {
  if (NO_POPUP_TAG.test(element.tagName) || element.closest(NEVER)) {
    return;
  }

  if (element.matches(POPUPS)) {
    markPopup(element);

    return;
  }

  const parent = element.parentElement;
  const isPortal = parent === document.body || parent?.parentElement === document.body;

  if (isPortal) {
    if (element.id !== 'root') {
      markPopup(isFloating(element) ? element : element.querySelector(POPUPS));
    }

    return;
  }

  if (/\b(fixed|absolute)\b/.test(element.getAttribute('class') ?? '') && isFloating(element)) {
    markPopup(element);
  }
};

const apply = ({ colors, motion, animatesPopups: animates }) => {
  sheet.replaceSync(`${colors}\n${motion}`);
  animatesPopups = animates;
};

new MutationObserver((changes) => {
  if (!animatesPopups) {
    return;
  }

  for (const { addedNodes } of changes) {
    for (const node of addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        inspect(node);
      }
    }
  }
}).observe(document, { childList: true, subtree: true });

apply(host.config.theme);
host.on('theme', apply);
