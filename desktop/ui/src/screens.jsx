import { Button, Card, cn, Input, Label, Spinner } from '@sharkord/ui';
import { ChevronRight } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke, send, setScreen, suggestedServer } from './app-bridge';

const Centered = ({ children }) => (
  <section className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
    {children}
  </section>
);

const Title = ({ children }) => <h1 className="text-xl font-semibold">{children}</h1>;
const Hint = ({ children }) => <p className="text-sm text-muted-foreground">{children}</p>;

export const Welcome = () => {
  const { t } = useTranslation();

  return (
    <Centered>
      <img src="icon.png" alt="" width="96" height="96" />
      <Title>{t('welcome')}</Title>
      <Hint>{t('welcomeHint')}</Hint>
      <Button onClick={() => setScreen('add-server')}>{t('addServer')}</Button>
    </Centered>
  );
};

export const Connecting = () => {
  const { t } = useTranslation();

  return (
    <Centered>
      <Spinner />
      <Hint>{t('connecting')}</Hint>
    </Centered>
  );
};

export const Unreachable = ({ app }) => {
  const { t } = useTranslation();

  return (
    <Centered>
      <Title>{t('unreachableTitle')}</Title>
      <Hint>{t('unreachableHint')}</Hint>
      <Button onClick={() => send('select_server', { id: app.selectedId })}>{t('retry')}</Button>
    </Centered>
  );
};

const NO_PROXY = { address: '', username: '', password: '' };

const ProxyFields = ({ proxy, onChange }) => {
  const { t } = useTranslation();
  const field = (name) => ({
    id: `proxy-${name}`,
    autoComplete: 'off',
    spellCheck: false,
    value: proxy[name],
    onChange: ({ target }) => onChange({ ...proxy, [name]: target.value })
  });

  return (
    <div className="flex flex-col gap-3">
      <Label htmlFor="proxy-address">{t('proxy')}</Label>
      <Input {...field('address')} placeholder="127.0.0.1:1080" />
      <div className="flex gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Label htmlFor="proxy-username">{t('proxyUsername')}</Label>
          <Input {...field('username')} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Label htmlFor="proxy-password">{t('proxyPassword')}</Label>
          <Input {...field('password')} type="password" autoComplete="new-password" />
        </div>
      </div>
      <Hint>{t('proxyHint')}</Hint>
    </div>
  );
};

const toProxy = (fields) => (fields.address.trim() ? fields : null);

// a form that waits for the app and shows why it did not work
const ServerForm = ({ title, submitLabel, onSubmit, children }) => {
  const { t } = useTranslation();
  const [error, setError] = useState(null);
  const [isBusy, setIsBusy] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);

    try {
      await onSubmit();
    } catch (reason) {
      setError(t(`error_${String(reason).replaceAll('-', '_')}`));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Centered>
      <Card className="w-full max-w-md gap-4 p-6 text-left">
        <form className="contents" onSubmit={handleSubmit}>
          <Title>{title}</Title>
          {children}
          <p role="alert" className="min-h-5 text-sm text-destructive">
            {error}
          </p>
          <footer className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setScreen('none')}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={isBusy}>
              {submitLabel}
            </Button>
          </footer>
        </form>
      </Card>
    </Centered>
  );
};

export const AddServer = () => {
  const { t } = useTranslation();
  const suggested = useSyncExternalStore(suggestedServer.subscribe, suggestedServer.get);
  const [address, setAddress] = useState(suggested);
  const [proxy, setProxy] = useState(NO_PROXY);
  const [showsMore, setShowsMore] = useState(false);

  useEffect(() => setAddress(suggested), [suggested]);

  const handleSubmit = async () => {
    await invoke('add_server', { address, proxy: toProxy(proxy) });
    suggestedServer.set('');
  };

  return (
    <ServerForm title={t('addServer')} submitLabel={t('add')} onSubmit={handleSubmit}>
      <Label htmlFor="address">{t('address')}</Label>
      <Input
        id="address"
        autoFocus
        autoComplete="off"
        spellCheck={false}
        placeholder="chat.example.com"
        value={address}
        onChange={({ target }) => setAddress(target.value)}
      />
      <button
        type="button"
        aria-expanded={showsMore}
        className="flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
        onClick={() => setShowsMore(!showsMore)}
      >
        <ChevronRight className={cn('size-4 transition-transform', showsMore && 'rotate-90')} />
        {t('more')}
      </button>
      {showsMore && <ProxyFields proxy={proxy} onChange={setProxy} />}
    </ServerForm>
  );
};

export const Connection = ({ app: { servers, selectedId } }) => {
  const { t } = useTranslation();
  const server = servers.find(({ id }) => id === selectedId);
  const [proxy, setProxy] = useState(server?.proxy ?? NO_PROXY);

  return (
    <ServerForm
      title={t('connectionOf', { server: server?.name })}
      submitLabel={t('save')}
      onSubmit={() => invoke('set_server_proxy', { id: selectedId, proxy: toProxy(proxy) })}
    >
      <Hint>{server?.url}</Hint>
      <ProxyFields proxy={proxy} onChange={setProxy} />
    </ServerForm>
  );
};
