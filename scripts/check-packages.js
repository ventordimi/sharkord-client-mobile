// The phone needs what the blocks of the desktop client need, in the same versions.
import { readFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const own = read('../package.json');
const theirs = read('../desktop/ui/package.json');
const has = { ...own.dependencies, ...own.devDependencies };
const wrong = Object.entries({ ...theirs.dependencies, ...theirs.devDependencies }).filter(
  ([name, version]) => name !== '@tauri-apps/cli' && has[name] !== version
);

for (const [name, version] of wrong) {
  console.error(`package.json: ${name} should be ${version}, not ${has[name]}`);
}

process.exit(wrong.length > 0 ? 1 : 0);
