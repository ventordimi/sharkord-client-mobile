import { useEffect, useRef } from 'react';
import { connectThemes } from '../shared-settings';
import { buildPanel } from '../themes';

// the plugin builds its panel without React
export const Themes = () => {
  const place = useRef(null);

  useEffect(() => {
    const show = () => place.current?.replaceChildren(buildPanel());

    show();
    connectThemes(show);

    return () => connectThemes(() => {});
  }, []);

  return <div ref={place} />;
};
