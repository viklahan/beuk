/* The typesetting engine runs in a sandboxed frame without allow-same-origin (studio/src/typesetting/host.ts): there
   `navigator.serviceWorker` and `localStorage` throw a SecurityError. The scripts these tests plant in every frame read
   both: Playwright's own for `serviceWorkers: 'block'`, and the addInitScript calls that seed the storage. Such an
   error is the harness's, not the studio's: an empty sandboxed frame gives the same one, and none with `'allow'`.
   Only those two are set aside, and only while the engine's own file reads neither. */
import { readFileSync } from 'node:fs';

const FRAME = readFileSync(new URL('../../client/assets/typeset/frame.js', import.meta.url), 'utf8');
if (/serviceWorker|localStorage/.test(FRAME)) throw new Error('client/assets/typeset/frame.js reads navigator.serviceWorker or localStorage: its errors would pass for the harness\'s (studio/e2e/planted.mjs)');

const PLANTED = /^SecurityError: Failed to read the '(serviceWorker|localStorage)' property from '(Navigator|Window)': .*\bsandboxed and lacks the 'allow-same-origin' flag\.?$/;
/** Whether a page error is one the test's own planted script raised in the engine's frame. */
export const planted = (e) => PLANTED.test(String(e).split('\n')[0]);
