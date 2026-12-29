import { Button, Card } from '@sharkord/ui';
import { useTranslation } from 'react-i18next';
import { send } from './app-bridge';

const answer = (id) => send('answer_pick', { id });

// the picture was chosen in Chromium's own picker, on Linux
export const SoundChoice = ({ all }) => {
  const { t } = useTranslation();

  return (
    <div className="flex h-full items-center justify-center p-6">
    <Card role="dialog" className="max-h-full w-full max-w-md gap-4 p-6 text-left">
      <h1 className="text-xl font-semibold">{t('pickSoundTitle')}</h1>
      <div className="flex flex-col gap-1 overflow-y-auto">
        {all.map(({ id, title }) => (
          <Button
            key={id}
            variant="secondary"
            className="justify-start"
            onClick={() => answer(id)}
          >
            <span className="truncate">{title || t('allSound')}</span>
          </Button>
        ))}
      </div>
      <Button variant="outline" onClick={() => answer(null)}>
        {t('noSound')}
      </Button>
    </Card>
    </div>
  );
};
