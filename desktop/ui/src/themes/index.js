import {
  allThemes,
  animCss,
  apply,
  applyAnim,
  cssFor,
  getAnim,
  getId
} from '../../vendor/themes/plugin.js';

export { buildPanel } from '../../vendor/themes/plugin.js';

export const isThemeSetting = (name) => name.startsWith('themes-plugin:');

export const showTheme = () => {
  apply(getId());
  applyAnim();
};

// what the servers' pages get, see app/inject/theme.js
export const currentTheme = () => {
  const theme = allThemes().find(({ id }) => id === getId());
  const animation = getAnim();

  return {
    colors: theme && theme.id !== 'default' ? cssFor(theme) : '',
    motion: animation.on ? animCss(animation) : '',
    animatesPopups: animation.on && animation.custom
  };
};
