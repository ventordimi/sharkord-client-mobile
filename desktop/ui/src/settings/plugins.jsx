import { Plugins as SharkordPlugins } from '@/components/server-screens/server-settings/plugins';
import { Alert, AlertDescription } from '@sharkord/ui';
import { Info } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { listPlugins } from '../sharkord/plugins';

export const Plugins = () => {
  const { t } = useTranslation();
  const [plugins, setPlugins] = useState(null);
  const refetch = useCallback(async () => setPlugins(await listPlugins()), []);

  useEffect(() => {
    refetch();
  }, [refetch]);

  return (
    <div className="space-y-4">
      <Alert variant="info">
        <Info />
        <AlertDescription>{t('pluginsNote')}</AlertDescription>
      </Alert>
      <SharkordPlugins plugins={plugins ?? []} loading={!plugins} refetch={refetch} />
    </div>
  );
};
