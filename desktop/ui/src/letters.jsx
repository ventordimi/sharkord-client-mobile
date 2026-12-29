// The notifications of messages in the corner of the screen, see app/src/popups.rs.

import { cn } from '@sharkord/ui';
import { SendHorizontal, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke, listen, send } from './app-bridge';
import { showTheme } from './themes';

// windows are not see-through there
const IS_FLAT = !navigator.userAgent.includes('Windows');
const MAX_FIELD_PX = 120;

const CARD = 'relative border border-border bg-popover text-popover-foreground';
const LOOSE = 'rounded-md shadow-lg';

const toInitials = (name) =>
  name
    .replace(/^#/, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0].toUpperCase())
    .join('');

const toHue = (name) => [...name].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 360, 7);

const Face = ({ picture, name }) =>
  picture ? (
    <img src={picture} alt="" className="size-14 shrink-0 rounded-full object-cover" />
  ) : (
    <span
      className="flex size-14 shrink-0 items-center justify-center rounded-full text-xl font-semibold text-white"
      style={{
        background: `linear-gradient(hsl(${toHue(name)} 55% 58%), hsl(${toHue(name)} 60% 42%))`
      }}
    >
      {toInitials(name)}
    </span>
  );

const Field = ({ id, onClose }) => {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const field = useRef();

  useEffect(() => {
    invoke('type_in_letter', { isTyping: true }).finally(() => field.current?.focus());
    field.current.focus();
  }, []);

  useLayoutEffect(() => {
    field.current.style.height = 'auto';
    field.current.style.height = `${Math.min(MAX_FIELD_PX, field.current.scrollHeight)}px`;
  }, [text]);

  const answer = () => text.trim() && send('answer_letter', { id, text });

  return (
    <div className="flex items-end gap-1 px-2 pb-2">
      <textarea
        ref={field}
        rows={1}
        value={text}
        placeholder={t('letterMessage')}
        className="min-w-0 flex-1 resize-none bg-transparent px-1 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
        onChange={({ target }) => setText(target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }

          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            answer();
          } else if (event.key === 'Escape') {
            onClose();
          }
        }}
      />
      <button
        title={t('letterSend')}
        className="shrink-0 p-1.5 text-primary disabled:opacity-40"
        disabled={!text.trim()}
        onClick={answer}
      >
        <SendHorizontal className="size-5" />
      </button>
    </div>
  );
};

const Card = ({ card, isAnswering, onAnswer, onClose }) => {
  const { t } = useTranslation();
  const { id, title, source, text, picture, canAnswer } = card;

  return (
    <article className={cn('group', CARD, !IS_FLAT && LOOSE)}>
      <div
        className="flex cursor-pointer items-center gap-3 p-2.5 pr-8"
        onClick={() => send('open_letter', { id })}
      >
        <Face picture={picture} name={title} />
        <div className="min-w-0 flex-1 self-start pt-0.5">
          <h2 className="truncate text-sm font-semibold">
            {title}
            {source && <span className="font-normal text-muted-foreground"> · {source}</span>}
          </h2>
          <p className="line-clamp-2 text-sm break-words whitespace-pre-line text-muted-foreground">
            {text}
          </p>
        </div>
      </div>
      <button
        className="absolute top-1.5 right-1.5 p-1 text-muted-foreground hover:text-foreground"
        onClick={() => send('close_letter', { id })}
      >
        <X className="size-4" />
      </button>
      {canAnswer && !isAnswering && (
        <button
          className="absolute right-2 bottom-2 hidden rounded bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground group-hover:block"
          onClick={() => onAnswer(id)}
        >
          {t('reply')}
        </button>
      )}
      {isAnswering && <Field id={id} onClose={onClose} />}
    </article>
  );
};

export const Letters = () => {
  const { t } = useTranslation();
  const [{ cards, count }, setLetters] = useState({ cards: [], count: 0 });
  // the card with the field
  const [answering, setAnswering] = useState(null);
  const frame = useRef();

  useEffect(() => {
    const show = (letters) => {
      showTheme();
      setLetters(letters);
    };

    // the window is up to a pixel larger than what is in it
    if (IS_FLAT) {
      document.body.style.setProperty('background', 'var(--popover)', 'important');
    }

    listen('letters', ({ payload }) => show(payload)).then(() => invoke('get_letters').then(show));

    const observer = new ResizeObserver(() => {
      const { width, height } = frame.current.getBoundingClientRect();

      if (height > 0) {
        send('show_letters', { width: Math.ceil(width), height: Math.ceil(height) });
      }
    });

    observer.observe(frame.current);

    return () => observer.disconnect();
  }, []);

  const isEmpty = cards.length === 0;

  // the same size as last time would not be told
  useLayoutEffect(() => {
    if (!isEmpty) {
      const { width, height } = frame.current.getBoundingClientRect();

      send('show_letters', { width: Math.ceil(width), height: Math.ceil(height) });
    }
  }, [isEmpty]);

  const stop = () => {
    setAnswering(null);
    send('type_in_letter', { isTyping: false });
  };

  return (
    <div
      ref={frame}
      className={cn('flex flex-col', isEmpty && 'hidden', IS_FLAT ? 'w-80' : 'w-86 gap-1.5 p-3')}
      onMouseEnter={() => send('hold_letters', { isHeld: true })}
      onMouseLeave={() => send('hold_letters', { isHeld: false })}
    >
      {count > 1 && (
        <button
          className={cn('py-2 text-sm text-primary hover:bg-accent', CARD, !IS_FLAT && LOOSE)}
          onClick={() => send('close_letters')}
        >
          {t('lettersHide')}
          {count > cards.length && ` (${count})`}
        </button>
      )}
      {/* the oldest one is in the corner */}
      {cards.toReversed().map((card) => (
        <Card
          key={card.id}
          card={card}
          isAnswering={answering === card.id}
          onAnswer={setAnswering}
          onClose={stop}
        />
      ))}
    </div>
  );
};
