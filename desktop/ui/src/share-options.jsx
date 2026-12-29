import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@sharkord/ui';
import { useTranslation } from 'react-i18next';
import { send } from './app-bridge';

const HEIGHTS = [720, 1080, 1440];

export const saveShareSettings = (share) => send('set_share_settings', { share });

export const QualitySelect = ({ share }) => {
  const { t } = useTranslation();

  return (
    <div className="flex items-center gap-2">
      <Label>{t('quality')}</Label>
      <Select
        value={String(share.height)}
        onValueChange={(height) => saveShareSettings({ ...share, height: Number(height) })}
      >
        <SelectTrigger className="w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {HEIGHTS.map((height) => (
            <SelectItem key={height} value={String(height)}>
              {height}p 60 FPS
            </SelectItem>
          ))}
          <SelectItem value="0">{t('sourceQuality')}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
};
