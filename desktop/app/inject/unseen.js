// The page of a server that is not on screen keeps its connection, for the
// messages, the counters and the notifications. The engine does not paint it
// then, this spares the layout and the styles of all that nobody sees as well.
// The place in the lists stays as it was.

const UNSEEN = 'data-app-unseen';
const style = document.createElement('style');

style.textContent = `
  [${UNSEEN}] body { content-visibility: hidden !important; }
  [${UNSEEN}] *, [${UNSEEN}] *::before, [${UNSEEN}] *::after { animation-play-state: paused !important; }
`;

const update = () => {
  if (!document.documentElement) {
    return;
  }

  if (!style.isConnected) {
    (document.head ?? document.documentElement).append(style);
  }

  document.documentElement.toggleAttribute(UNSEEN, document.hidden);
};

document.addEventListener('visibilitychange', update);
document.addEventListener('DOMContentLoaded', update);
update();
