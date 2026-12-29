// The client opens a dialog with share settings before it asks for a source.
// The app's picker has all there is to choose, so that dialog is confirmed
// before it can be seen.

const DIALOG = '[data-slot="alert-dialog-content"]:has(#share-system-audio)';

const style = new CSSStyleSheet();

style.replaceSync(`
  ${DIALOG},
  [data-slot="alert-dialog-overlay"]:has(+ ${DIALOG}) {
    display: none !important;
  }
`);

const confirm = () => {
  const dialog = document.querySelector(`${DIALOG}[data-state="open"]`);

  if (!dialog || dialog.dataset.isConfirmed) {
    return;
  }

  dialog.dataset.isConfirmed = 'true';
  // cancel comes first, then confirm
  [...dialog.querySelectorAll('[data-slot="alert-dialog-footer"] button')].at(-1)?.click();
};

document.adoptedStyleSheets = [...document.adoptedStyleSheets, style];
new MutationObserver(confirm).observe(document, { childList: true, subtree: true });
