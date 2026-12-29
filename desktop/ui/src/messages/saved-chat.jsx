// The notes on this device as a chat, and the part of the messages it belongs to. That has
// the shape of one of a plugin.

import { Button, IconButton } from '@sharkord/ui';
import { Bookmark, Download, Paperclip, Send, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { invoke } from '../app-bridge';
import { byApp, showMenu } from '../menus';
import { addNote, notes, removeNote, SAVED } from './saved';

const LINK = /(https?:\/\/[^\s<>"]+)/g;
const MAX_ROWS_PX = 160;

const formatTime = new Intl.DateTimeFormat(window.__sharkordLanguage, {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit'
});

export const SavedPicture = ({ className = 'size-8' }) => (
  <span
    className={`flex shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground ${className}`}
  >
    <Bookmark className="size-1/2 fill-current" />
  </span>
);

const saveFile = async ({ name, blob }) =>
  invoke('save_file', new Uint8Array(await blob.arrayBuffer()), {
    headers: {
      name: new URLSearchParams([[name, '']]).toString().slice(0, -1),
      type: blob.type || 'application/octet-stream'
    }
  });

const useFail = () => {
  const { t } = useTranslation();

  return (error) => toast.error(t('failed', { reason: String(error?.message ?? error) }));
};

const Attachment = ({ file }) => {
  const url = useMemo(() => URL.createObjectURL(file.blob), [file.blob]);
  const fail = useFail();

  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  if (file.type.startsWith('image/')) {
    return (
      <img
        src={url}
        alt={file.name}
        className="max-h-80 max-w-full cursor-pointer rounded object-contain"
        onClick={() => saveFile(file).catch(fail)}
      />
    );
  }

  return (
    <button
      className="flex max-w-full items-center gap-2 rounded bg-background/40 px-3 py-2 text-sm"
      onClick={() => saveFile(file).catch(fail)}
    >
      <Download className="size-4 shrink-0" />
      <span className="truncate">{file.name}</span>
    </button>
  );
};

const Note = ({ note }) => {
  const { t } = useTranslation();
  const fail = useFail();

  return (
    <li
      className="ml-auto flex w-fit max-w-[85%] flex-col gap-2 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground"
      onContextMenu={(event) =>
        showMenu(
          event,
          { 'copy-text': note.text && byApp, erase: () => removeNote(note.id).catch(fail) },
          { text: note.text }
        )
      }
    >
      {note.files.map((file) => (
        <Attachment key={file.name} file={file} />
      ))}
      {note.text && (
        <p className="break-words whitespace-pre-wrap select-text">
          {note.text.split(LINK).map((part, index) =>
            index % 2 ? (
              <a
                key={index}
                href={part}
                target="_blank"
                rel="noreferrer"
                className="text-primary underline"
              >
                {part}
              </a>
            ) : (
              part
            )
          )}
        </p>
      )}
      <time className="self-end text-[11px] text-muted-foreground" title={t('savedHere')}>
        {formatTime.format(note.at)}
      </time>
    </li>
  );
};

const Conversation = () => {
  const { t } = useTranslation();
  const all = useSyncExternalStore(notes.subscribe, notes.get);
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const list = useRef();
  const field = useRef();
  const picker = useRef();
  const fail = useFail();
  const isEmpty = !text.trim() && files.length === 0;

  useLayoutEffect(() => {
    list.current.scrollTop = list.current.scrollHeight;
  }, [all.length]);

  useLayoutEffect(() => {
    field.current.style.height = 'auto';
    field.current.style.height = `${Math.min(MAX_ROWS_PX, field.current.scrollHeight)}px`;
  }, [text]);

  const add = async () => {
    if (isEmpty) {
      return;
    }

    try {
      await addNote({ text: text.trim(), files });
      setText('');
      setFiles([]);
    } catch (error) {
      fail(error);
    }
  };

  const take = (event, found) => {
    if (found?.length > 0) {
      event.preventDefault();
      setFiles((known) => [...known, ...found]);
    }
  };

  return (
    <section
      className="flex min-w-0 flex-1 flex-col"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => take(event, [...event.dataTransfer.files])}
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <SavedPicture className="size-7" />
        <h2 className="truncate font-semibold">{t('saved')}</h2>
      </div>
      <ul ref={list} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-4">
        {all.length === 0 && (
          <li className="m-auto max-w-sm text-center text-sm text-muted-foreground">
            {t('savedHint')}
          </li>
        )}
        {all.map((note) => (
          <Note key={note.id} note={note} />
        ))}
      </ul>
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2 px-4 pb-2">
          {files.map((file, index) => (
            <li
              key={index}
              className="flex max-w-full items-center gap-1 rounded bg-secondary py-1 pl-3 text-sm"
            >
              <span className="truncate">{file.name}</span>
              <IconButton
                icon={X}
                variant="ghost"
                size="sm"
                title={t('cancel')}
                onClick={() => setFiles(files.filter((entry) => entry !== file))}
              />
            </li>
          ))}
        </ul>
      )}
      <div className="flex shrink-0 items-end gap-1 border-t border-border p-2">
        <input
          ref={picker}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            take(event, [...event.target.files]);
            event.target.value = '';
          }}
        />
        <Button
          variant="ghost"
          size="icon"
          title={t('attach')}
          onClick={() => picker.current.click()}
        >
          <Paperclip className="size-5" />
        </Button>
        <textarea
          ref={field}
          rows={1}
          value={text}
          placeholder={t('savedPlaceholder')}
          className="min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none"
          onChange={({ target }) => setText(target.value)}
          onPaste={(event) => take(event, [...event.clipboardData.files])}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button variant="ghost" size="icon" title={t('save')} disabled={isEmpty} onClick={add}>
          <Send className="size-5" />
        </Button>
      </div>
    </section>
  );
};

export const savedParts = {
  messages: {
    owns: (serverId) => serverId === SAVED,
    findPeople: async () => [],
    resolvePerson: async (person) => person,
    getActions: () => [],
    onAction: () => true,
    Conversation
  }
};
