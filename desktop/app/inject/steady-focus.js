// Some window managers of Linux take the keyboard from the page with every
// click, and app/src/keyboard_focus.rs gives it back at once. Lists that are
// open would close in between, so a page only hears of it when it was for real.
// Also used by the app's screens.

const PATIENCE_MS = 120;

if (navigator.userAgent.includes('Linux')) {
  let isTold = false;

  window.addEventListener(
    'blur',
    (event) => {
      if (event.target !== window || !event.isTrusted) {
        return;
      }

      event.stopImmediatePropagation();
      setTimeout(() => {
        if (!document.hasFocus()) {
          isTold = true;
          window.dispatchEvent(new FocusEvent('blur'));
        }
      }, PATIENCE_MS);
    },
    true
  );
  window.addEventListener(
    'focus',
    (event) => {
      if (event.target !== window || !event.isTrusted) {
        return;
      }

      if (!isTold) {
        event.stopImmediatePropagation();
      }

      isTold = false;
    },
    true
  );
}
