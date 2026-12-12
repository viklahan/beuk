/* One desk at a time (V, 2026-12-07: "make sure that startup kills all orphaned processes and just keeps one"):
   `npm run desk` stops every other desk on the machine before it starts. A desk is a node process running
   tools/blog/desk/desk.ts; nothing else is touched. The last test stops real processes, found by the real process
   list of this machine, but only ones it started itself, under a script path no real desk has. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { desksAmong, parseProcesses, stopOtherDesks } from '../tools/blog/desk/others.js';

test('blog desk, one at a time: a desk is a node process running the desk\'s script, never this one, nothing else', () => {
  const procs = [
    { pid: 10, cmd: 'node  --import tsx tools/blog/desk/desk.ts' }, // npm run desk, as Windows lists it
    { pid: 11, cmd: '"C:\\Program Files\\nodejs\\node.exe" --import tsx C:\\Users\\someone\\beuk\\tools\\blog\\desk\\desk.ts' },
    { pid: 12, cmd: '/usr/bin/node --import tsx /home/someone/beuk/tools/blog/desk/desk.ts' },
    { pid: 13, cmd: 'node --import tsx --test tests/blog-desk.test.ts' }, // a test run
    { pid: 14, cmd: 'node C:\\nodejs\\node_modules\\npm\\bin\\npm-cli.js run desk' }, // npm itself
    { pid: 15, cmd: 'node --import tsx tools/blog/desk/desk.ts' }, // this desk
    { pid: 16, cmd: 'node --import tsx tools/blog/desk/desk.tsx' },
    { pid: 17, cmd: 'node --import tsx other/tools/blog/desk/desk.ts.bak' },
    { pid: 18, cmd: 'node --import tsx "C:\\My Projects\\beuk\\tools\\blog\\desk\\desk.ts"' },
  ];
  assert.deepEqual(desksAmong(procs, 15), [10, 11, 12, 18]);
});

test('blog desk, one at a time: the process list is read as each system writes it, node processes only', () => {
  // Windows: the desk asks for node.exe alone, one "pid<TAB>command line" a line; a process of another user has none
  assert.deepEqual(parseProcesses('4242\tnode  --import tsx tools/blog/desk/desk.ts\r\n77\t\r\n\r\n', 'win32'),
    [{ pid: 4242, cmd: 'node  --import tsx tools/blog/desk/desk.ts' }]);
  // elsewhere: ps lists every process; only node's are kept, so an editor with desk.ts open is never one
  assert.deepEqual(parseProcesses([
    '  101 /usr/bin/node --import tsx tools/blog/desk/desk.ts',
    '  102 code tools/blog/desk/desk.ts',
    '  103 sh -c node --import tsx tools/blog/desk/desk.ts',
    '  104 nodejs tools/blog/desk/desk.ts',
    '',
  ].join('\n'), 'linux'), [
    { pid: 101, cmd: '/usr/bin/node --import tsx tools/blog/desk/desk.ts' },
    { pid: 104, cmd: 'nodejs tools/blog/desk/desk.ts' },
  ]);
});

test('blog desk, one at a time: a desk that cannot list the processes says so and starts', async () => {
  const r = await stopOtherDesks({ list: async () => { throw new Error('no process list here'); } });
  assert.deepEqual(r, { stopped: [], said: 'could not look for other desks (no process list here)' });
});

test('blog desk, one at a time: the other desks are stopped, found in this machine\'s own process list; nothing else is', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'desk-single-'));
  // two stand-ins for desks, under script paths no real desk has, so no desk of a person's is touched
  const mark = `desk-single-${randomBytes(4).toString('hex')}`;
  const sleep = (script: string) => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e9)', path.join(dir, script)], { stdio: 'ignore' });
  const desk = sleep(`${mark}/tools/blog/desk/desk.ts`);
  const other = sleep(`${mark}/tools/blog/desk/notes.ts`);
  const gone = new Promise<void>((resolve) => desk.once('exit', () => resolve()));
  try {
    await new Promise((r) => setTimeout(r, 500));
    const r = await stopOtherDesks({ script: `${mark}/tools/blog/desk/desk.ts` });
    assert.equal(r.said, undefined, r.said);
    assert.deepEqual(r.stopped, [desk.pid]);
    await gone;
    assert.equal(desk.exitCode !== null || desk.signalCode !== null, true, 'the desk has stopped');
    assert.equal(other.exitCode, null, 'the other node process runs on');
    assert.equal(other.signalCode, null);
  } finally {
    desk.kill();
    other.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});
