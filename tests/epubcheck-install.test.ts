import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { ZipWriter } from '../src/account/zip.js';

/**
 * deploy/epubcheck-sync.sh makes tools-bin/ hold the EPUBCheck version
 * EPUBCHECK_VERSION names. Before it, install.sh downloaded only when no
 * jar was there, so a box on 5.2.1 stayed on 5.2.1 whatever the knob said.
 * The script is run for real here against a fake release zip served as a
 * file:// URL (EPUBCHECK_URL is its test seam); only the network is faked.
 */

const ROOT = process.cwd();
const SCRIPT = path.join(ROOT, 'deploy', 'epubcheck-sync.sh');

function has(cmd: string, args: string[]): boolean {
  return spawnSync(cmd, args, { encoding: 'utf8' }).status === 0;
}
const SKIP =
  !has('bash', ['-c', 'true']) ? 'bash is not available here'
  : !has('unzip', ['-v']) ? 'unzip is not available here'
  : !has('curl', ['--version']) ? 'curl is not available here'
  : !has('sha256sum', ['--version']) ? 'sha256sum is not available here'
  : false;

async function zipBytes(files: Record<string, string | Buffer>): Promise<Buffer> {
  const sink = new PassThrough();
  const chunks: Buffer[] = [];
  sink.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<void>((r) => sink.on('end', () => r()));
  const z = new ZipWriter(sink);
  for (const [name, data] of Object.entries(files)) await z.add(name, data);
  await z.finish();
  sink.end();
  await done;
  return Buffer.concat(chunks);
}

const pom = (v: string) => `#Created by test\nartifactId=epubcheck\ngroupId=org.w3c\nversion=${v}\n`;
const fakeJar = (v: string) => zipBytes({ 'META-INF/maven/org.w3c/epubcheck/pom.properties': pom(v) });

/** A fake release zip: epubcheck-<v>/epubcheck.jar (+ a lib file that names the version). */
async function releaseZip(v: string, jarSays = v): Promise<Buffer> {
  return zipBytes({
    [`epubcheck-${v}/epubcheck.jar`]: await fakeJar(jarSays),
    [`epubcheck-${v}/lib/marker-${v}.txt`]: v,
  });
}

function fileUrl(p: string): string {
  const posix = p.replace(/\\/g, '/');
  return 'file://' + (posix.startsWith('/') ? posix : '/' + posix);
}

function sync(dir: string, version: string, env: Record<string, string>) {
  const r = spawnSync('bash', [SCRIPT.replace(/\\/g, '/'), dir.replace(/\\/g, '/'), version], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

/** A tools-bin that already holds `v`, as an older install.sh left it. */
async function boxWith(base: string, v: string): Promise<string> {
  const dir = path.join(base, 'tools-bin');
  mkdirSync(path.join(dir, 'lib'), { recursive: true });
  writeFileSync(path.join(dir, 'epubcheck.jar'), await fakeJar(v));
  writeFileSync(path.join(dir, 'lib', `marker-${v}.txt`), v);
  return dir;
}

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const installedVersion = (dir: string) => {
  const r = spawnSync('unzip', ['-p', path.join(dir, 'epubcheck.jar').replace(/\\/g, '/'), 'META-INF/maven/org.w3c/epubcheck/pom.properties'], { encoding: 'utf8' });
  return /^version=(.*)$/m.exec(r.stdout || '')?.[1]?.trim() ?? null;
};

test('install: a box on another EPUBCheck version is switched to the one asked for, and nothing is left beside it', { skip: SKIP }, async () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'beuk-ecs-'));
  try {
    const dir = await boxWith(base, '5.2.1');
    const zip = await releaseZip('9.9.9');
    writeFileSync(path.join(base, 'rel.zip'), zip);
    const r = sync(dir, '9.9.9', { EPUBCHECK_URL: fileUrl(path.join(base, 'rel.zip')), EPUBCHECK_SHA256: sha(zip) });
    assert.equal(r.code, 0, r.out);
    assert.equal(installedVersion(dir), '9.9.9');
    assert.ok(existsSync(path.join(dir, 'lib', 'marker-9.9.9.txt')));
    assert.ok(!existsSync(path.join(dir, 'lib', 'marker-5.2.1.txt')), 'the old tree is gone, not merged into');
    assert.deepEqual(readdirSync(base).sort(), ['rel.zip', 'tools-bin'], 'no temp, .next or .old directory is left behind');
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('install: a stale .next or .old left by a crashed run is replaced, never nested into', { skip: SKIP }, async () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'beuk-ecs-'));
  try {
    const dir = await boxWith(base, '5.2.1');
    for (const stale of ['tools-bin.next', 'tools-bin.old']) {
      mkdirSync(path.join(base, stale), { recursive: true });
      writeFileSync(path.join(base, stale, 'epubcheck.jar'), await fakeJar('0.0.1'));
    }
    const zip = await releaseZip('9.9.9');
    writeFileSync(path.join(base, 'rel.zip'), zip);
    const r = sync(dir, '9.9.9', { EPUBCHECK_URL: fileUrl(path.join(base, 'rel.zip')), EPUBCHECK_SHA256: sha(zip) });
    assert.equal(r.code, 0, r.out);
    assert.equal(installedVersion(dir), '9.9.9');
    assert.ok(!existsSync(path.join(dir, 'epubcheck-9.9.9')), 'nothing nested inside the installed directory');
    assert.deepEqual(readdirSync(base).sort(), ['rel.zip', 'tools-bin']);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('install: a jar with no pom.properties is logged as unknown, and / is refused as the directory', { skip: SKIP }, async () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'beuk-ecs-'));
  try {
    const dir = path.join(base, 'tools-bin');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'epubcheck.jar'), await zipBytes({ 'x.txt': 'x' }));
    const r = sync(dir, '9.9.9', { EPUBCHECK_URL: fileUrl(path.join(base, 'nope.zip')) });
    assert.notEqual(r.code, 0);
    assert.match(r.out, /installed: unknown \(no pom\.properties\)/);
    const root = sync('/', '9.9.9', {});
    assert.notEqual(root.code, 0);
    assert.match(root.out, /refusing to use \//);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('install: a re-run on the version already there changes nothing and downloads nothing', { skip: SKIP }, async () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'beuk-ecs-'));
  try {
    const dir = await boxWith(base, '9.9.9');
    const before = readFileSync(path.join(dir, 'epubcheck.jar'));
    const r = sync(dir, '9.9.9', { EPUBCHECK_URL: fileUrl(path.join(base, 'does-not-exist.zip')) });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /already installed/);
    assert.ok(readFileSync(path.join(dir, 'epubcheck.jar')).equals(before));
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('install: a first install (no tools-bin yet) downloads and installs', { skip: SKIP }, async () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'beuk-ecs-'));
  try {
    const zip = await releaseZip('9.9.9');
    writeFileSync(path.join(base, 'rel.zip'), zip);
    const dir = path.join(base, 'tools-bin');
    const r = sync(dir, '9.9.9', { EPUBCHECK_URL: fileUrl(path.join(base, 'rel.zip')), EPUBCHECK_SHA256: sha(zip) });
    assert.equal(r.code, 0, r.out);
    assert.equal(installedVersion(dir), '9.9.9');
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('install: a checksum mismatch fails and leaves the installed copy exactly as it was', { skip: SKIP }, async () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'beuk-ecs-'));
  try {
    const dir = await boxWith(base, '5.2.1');
    const zip = await releaseZip('9.9.9');
    writeFileSync(path.join(base, 'rel.zip'), zip);
    const r = sync(dir, '9.9.9', { EPUBCHECK_URL: fileUrl(path.join(base, 'rel.zip')), EPUBCHECK_SHA256: '0'.repeat(64) });
    assert.notEqual(r.code, 0);
    assert.match(r.out, /SHA-256 mismatch/);
    assert.equal(installedVersion(dir), '5.2.1');
    assert.ok(existsSync(path.join(dir, 'lib', 'marker-5.2.1.txt')));
    assert.deepEqual(readdirSync(base).sort(), ['rel.zip', 'tools-bin'], 'the temp directory is cleaned up on failure');
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('install: a zip whose jar names a different version is refused and the installed copy stays', { skip: SKIP }, async () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'beuk-ecs-'));
  try {
    const dir = await boxWith(base, '5.2.1');
    const zip = await releaseZip('9.9.9', '1.0.0');
    writeFileSync(path.join(base, 'rel.zip'), zip);
    const r = sync(dir, '9.9.9', { EPUBCHECK_URL: fileUrl(path.join(base, 'rel.zip')), EPUBCHECK_SHA256: sha(zip) });
    assert.notEqual(r.code, 0);
    assert.match(r.out, /says version '1\.0\.0'/);
    assert.equal(installedVersion(dir), '5.2.1');
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('install: a download that fails leaves the installed copy in place', { skip: SKIP }, async () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'beuk-ecs-'));
  try {
    const dir = await boxWith(base, '5.2.1');
    const r = sync(dir, '9.9.9', { EPUBCHECK_URL: fileUrl(path.join(base, 'nope.zip')) });
    assert.notEqual(r.code, 0);
    assert.equal(installedVersion(dir), '5.2.1');
    assert.deepEqual(readdirSync(base).sort(), ['tools-bin']);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('install.sh: the default version is the one the sync script has a SHA-256 pinned for, and it calls the sync script', () => {
  const install = readFileSync(path.join(ROOT, 'deploy', 'install.sh'), 'utf8');
  const def = /EPUBCHECK_VERSION="\$\{EPUBCHECK_VERSION:-([0-9.]+)\}"/.exec(install)?.[1];
  assert.ok(def, 'install.sh sets a default EPUBCHECK_VERSION');
  const sync = readFileSync(SCRIPT, 'utf8');
  assert.match(sync, new RegExp(`${def.replace(/\./g, '\\.')}\\) echo "[0-9a-f]{64}"`), `a SHA-256 is pinned for ${def}`);
  assert.match(install, /epubcheck-sync\.sh" tools-bin "\$\{EPUBCHECK_VERSION\}"/);
  assert.doesNotMatch(install, /if \[ ! -f tools-bin\/epubcheck\.jar \]/, 'the skip-if-a-jar-is-present is gone');
});
