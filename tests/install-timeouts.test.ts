import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

/**
 * deploy/install.sh hung twice on production (2026-12-24) after compose had
 * listed its containers: nothing after `up` had a time limit. The real script
 * runs here against a fake `docker` that never returns from a chosen command.
 */

const ROOT = process.cwd();

function has(cmd: string, args: string[]): boolean {
  return spawnSync(cmd, args, { encoding: 'utf8' }).status === 0;
}
const SKIP =
  process.platform === 'win32' ? 'Windows cannot exec the fake docker shell script'
  : !has('timeout', ['--foreground', '5', 'true']) ? 'GNU timeout is not available here'
  : !has('sha256sum', ['--version']) ? 'sha256sum is not available here'
  : false;

// Every call is appended to calls.log. HANG names the one command that never
// returns; the FAKE_* variables shape what the containers look like.
const FAKE_DOCKER = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG"
hang() { if [ "\${HANG:-}" = "$1" ]; then exec sleep 120; fi; }
case "$*" in
  "compose version"*) echo "Docker Compose version v0-fake" ;;
  *" build"*) ;;
  *" up -d"*) hang up; exit "\${FAKE_UP_EXIT:-0}" ;;
  *"config --services") printf 'app\\ncaddy\\n' ;;
  *"ps -q --status running "*) svc="\${@: -1}"; [ "$svc" = "\${FAKE_DOWN:-}" ] || echo "id-$svc" ;;
  "inspect "*) echo "sha256:\${FAKE_RUNNING_IMAGE:-new} some:latest" ;;
  "image inspect "*) echo "sha256:new" ;;
  *"printenv BUILD_STAMP") if [ -n "\${FAKE_STAMP:-}" ]; then echo "$FAKE_STAMP"; else grep '^BUILD_STAMP=' .env | cut -d= -f2-; fi ;;
  *"exec -T caddy sha256sum"*) hang sha; if [ -n "\${FAKE_OLD_CADDYFILE:-}" ]; then echo "0000  x"; else sha256sum Caddyfile; fi ;;
  *"exec -T caddy caddy reload"*) hang reload ;;
  *"restart caddy") hang restart ;;
  *"exec -T app node"*) hang health; echo '{"ok":true}' ;;
esac
`;

function install(env: Record<string, string>) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'beuk-install-'));
  try {
    for (const f of ['deploy/install.sh', '.env.example', 'Caddyfile']) {
      mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      cpSync(path.join(ROOT, f), path.join(dir, f));
    }
    const bin = path.join(dir, 'bin');
    mkdirSync(bin);
    writeFileSync(path.join(bin, 'docker'), FAKE_DOCKER);
    writeFileSync(path.join(bin, 'sudo'), '#!/usr/bin/env bash\nexec "$@"\n');
    for (const f of ['docker', 'sudo']) chmodSync(path.join(bin, f), 0o755);
    const log = path.join(dir, 'calls.log');
    writeFileSync(log, '');
    const r = spawnSync('bash', [path.join(dir, 'deploy/install.sh')], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        PATH: `${bin}:${process.env.PATH}`, HOME: dir, FAKE_LOG: log,
        DEPLOY_DOMAIN: 'beuk.test', INSTALL_TOOLS: '0', UP_TIMEOUT: '1', EXEC_TIMEOUT: '1', ...env,
      },
    });
    return { status: r.status, out: r.stdout + r.stderr, calls: readFileSync(log, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('install.sh: a healthy run reloads Caddy and finishes', { skip: SKIP }, () => {
  const r = install({ UP_TIMEOUT: '30', EXEC_TIMEOUT: '30' });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Caddy config reloaded/);
  assert.match(r.out, /Done — Beuk is up/);
  assert.doesNotMatch(r.calls, /restart caddy/);
});

test('install.sh: a changed Caddyfile restarts Caddy', { skip: SKIP }, () => {
  const r = install({ UP_TIMEOUT: '30', EXEC_TIMEOUT: '30', FAKE_OLD_CADDYFILE: '1' });
  assert.equal(r.status, 0, r.out);
  assert.match(r.calls, /restart caddy/);
  assert.doesNotMatch(r.calls, /caddy reload/);
});

test('install.sh: `up` that never returns is stopped, and a current stack carries on', { skip: SKIP }, () => {
  const r = install({ HANG: 'up' });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /had not returned after 1s/);
  assert.match(r.out, /every service is running on the image just built/);
  assert.match(r.out, /Done — Beuk is up/);
});

for (const [what, env, says] of [
  ['a service that is down', { FAKE_DOWN: 'caddy' }, /caddy is not running/],
  ['a container on its old image', { FAKE_RUNNING_IMAGE: 'old' }, /app still runs its previous image/],
  ['an app on the old build', { FAKE_STAMP: 'old' }, /app still runs the previous build/],
] as const) {
  test(`install.sh: \`up\` that never returns with ${what} is a failed deploy`, { skip: SKIP }, () => {
    const r = install({ HANG: 'up', ...env });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, says);
    assert.doesNotMatch(r.out, /Done — Beuk is up/);
  });
}

test('install.sh: `up` that fails stops the deploy', { skip: SKIP }, () => {
  const r = install({ UP_TIMEOUT: '30', FAKE_UP_EXIT: '17' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /failed \(exit 17\)/);
});

for (const hang of ['sha', 'reload']) {
  test(`install.sh: a Caddy step that never returns (${hang}) ends in a Caddy restart`, { skip: SKIP }, () => {
    const r = install({ HANG: hang });
    assert.equal(r.status, 0, r.out);
    assert.match(r.calls, /restart caddy/);
    assert.match(r.out, /Done — Beuk is up/);
  });
}

test('install.sh: a Caddy restart that never returns fails with the command to run', { skip: SKIP }, () => {
  const r = install({ HANG: 'restart', FAKE_OLD_CADDYFILE: '1' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /Caddy did not restart\. Run it by hand/);
});
