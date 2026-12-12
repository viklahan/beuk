// node --import <this file>: TypeScript in a worktree of main that has no node_modules of its own, run with the
// packages of the desk's checkout (DESK_PACKAGES). Nothing is linked into the worktree, so removing it can never
// reach the checkout's packages. tsx is loaded as `node --import tsx` loads it; then a package the worktree
// cannot find is looked up from the checkout's package.json.
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

const packages = process.env.DESK_PACKAGES;
if (!packages) throw new Error('DESK_PACKAGES is not set: the folder whose node_modules the worktree uses');
await import(pathToFileURL(`${packages}/node_modules/tsx/dist/loader.mjs`).href);
register(new URL('./fallback.mjs', import.meta.url).href, { data: { root: pathToFileURL(`${packages}/package.json`).href } });
