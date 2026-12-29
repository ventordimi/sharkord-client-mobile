// How the parts taken over from Sharkord's client are found. `features` is what
// stands in for those of the client.

import { existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const here = import.meta.dirname;
const client = resolve(here, 'vendor/sharkord/client');
const ui = resolve(here, 'vendor/sharkord/ui');

const findFile = (path) =>
  ['', '.ts', '.tsx', '.js', '/index.ts', '/index.tsx']
    .map((ending) => path + ending)
    .find((file) => existsSync(file) && statSync(file).isFile());

const toPattern = (names) => new RegExp(`^@/(${names.join('|')})(/|$)`);

export const sharkord = ({ replaced, features }) => {
  const isReplaced = toPattern(replaced);

  return {
    name: 'sharkord',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === '@sharkord/ui') {
        return resolve(ui, 'index.ts');
      }

      if (source === '@sharkord/shared') {
        return resolve(here, 'src/sharkord/shared.js');
      }

      const isInClient = importer?.startsWith(`${client}/`);

      const name =
        source.startsWith('.') && isInClient
          ? resolve(dirname(importer), source).replace(`${client}/`, '@/')
          : source;

      if (isReplaced.test(name)) {
        return features;
      }

      if (!source.startsWith('@/')) {
        return undefined;
      }

      const [path, query] = source.slice(2).split('?');
      const file = findFile(resolve(importer?.startsWith(ui) ? ui : client, path));

      return file && (query ? `${file}?${query}` : file);
    }
  };
};
