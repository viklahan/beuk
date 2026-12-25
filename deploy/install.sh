#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Beuk SaaS — one-command install for a fresh Hetzner box (Debian/Ubuntu).
#
#   1. Copy this whole directory (beuk-saas/) onto the box.
#   2. Point DNS for your domain at the box (A/AAAA records).
#   3. Run:
#        DEPLOY_DOMAIN=beuk.studio ./deploy/install.sh
#
# What it does:
#   • installs Docker + the Compose plugin if they are missing
#   • writes a real .env from .env.example (generating a strong Postgres
#     password; an existing .env is respected and NEVER overwritten, and an
#     existing real password is never rotated — the database volume is
#     initialized with it)
#   • stamps the build (git SHA when available) and marks the tree clean
#     for Housekeeping's promotion gate
#   • builds and starts the stack (db + app + Caddy); migrations run on boot
#   • unless INSTALL_TOOLS=0: downloads EPUBCheck and builds the tools
#     overlay image (JRE + Ghostscript + ICC profiles) plus the isolated
#     renderer service (headless Chromium in its own locked-down container)
#     so EPUBCheck and PDF/X jobs run for real; if the tools step fails,
#     the deploy still completes and the jobs honestly report "not configured"
#   • verifies the app answers /api/health from inside the stack and
#     prints a summary with the next steps
#
# Optional knobs (environment variables):
#   DEPLOY_DOMAIN       default: the DOMAIN already in .env, else
#                       beuk.studio (use "localhost" for a first
#                       look over the raw IP — see the note at the end)
#   SUPPORT_EMAIL / SUPPORT_NAME / SUPPORT_REPLY_PROMISE   Help-page contact
#   KOFI_URL            Ko-fi page; unset → no tip jar is rendered anywhere
#   SMTP_URL / MAIL_FROM  outgoing email for password-reset links, e.g.
#                       SMTP_URL=smtp://user:pass@smtp.example.com:587
#                       MAIL_FROM="Beuk <no-reply@beuk.studio>"; unset →
#                       no email is sent (Housekeeping: "email not configured")
#   APP_TIMEZONE        default UTC (e.g. America/Los_Angeles)
#   DEPLOY_WWW          default 1: also serve www.<domain> and redirect it
#                       to <domain> (needs a www DNS record too); 0 = apex only
#   INSTALL_TOOLS       default 1; set 0 to skip EPUBCheck/Ghostscript
#   EPUBCHECK_VERSION   default 5.4.0; a box holding another version is
#                       switched to it (deploy/epubcheck-sync.sh)
#   UP_TIMEOUT          default 300: seconds `docker compose up -d` may take
#                       after the images are built (it waits for the health
#                       checks). Past it the script stops waiting and checks
#                       the containers itself
#   EXEC_TIMEOUT        default 30: the same limit for each short docker
#                       command after that
#
# Idempotent: safe to re-run (e.g. after editing knobs) — it rebuilds and
# restarts the stack with the current tree and .env.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

# Compose project name. It is ALSO written into .env (below) so that a
# bare `docker compose …` typed later in this directory talks to the same
# stack: without it Compose falls back to the directory's basename (e.g.
# "beuk-saas" for a git clone) and `docker compose exec app …` finds no
# container, while `docker compose up -d` would start a SECOND, empty
# stack. https://docs.docker.com/compose/how-tos/environment-variables/envvars/
if [ -z "${COMPOSE_PROJECT_NAME:-}" ] && [ -f .env ]; then
  COMPOSE_PROJECT_NAME="$(grep '^COMPOSE_PROJECT_NAME=' .env | tail -n 1 | cut -d= -f2- || true)"
fi
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-beuk}"

# A re-run (e.g. after `git pull`) keeps the domain already in .env
# unless DEPLOY_DOMAIN says otherwise; only a first install defaults to
# beuk.studio.
if [ -z "${DEPLOY_DOMAIN:-}" ] && [ -f .env ]; then
  DEPLOY_DOMAIN="$(grep '^DOMAIN=' .env | tail -n 1 | cut -d= -f2- || true)"
fi
DEPLOY_DOMAIN="${DEPLOY_DOMAIN:-beuk.studio}"
APP_TIMEZONE="${APP_TIMEZONE:-UTC}"
INSTALL_TOOLS="${INSTALL_TOOLS:-1}"
EPUBCHECK_VERSION="${EPUBCHECK_VERSION:-5.4.0}"
UP_TIMEOUT="${UP_TIMEOUT:-300}"
EXEC_TIMEOUT="${EXEC_TIMEOUT:-30}"

log()  { printf '\n\033[1m== %s\033[0m\n' "$*"; }
note() { printf '   %s\n' "$*"; }
warn() { printf '   \033[33m! %s\033[0m\n' "$*"; }
die()  { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# sudo for docker/apt when not root
SUDO=""
if [ "$(id -u)" -ne 0 ]; then
  command -v sudo >/dev/null 2>&1 && SUDO="sudo"
fi

# ── 0. Local-only files must not ride along to a real server ─────────────
# docker-compose.override.yml is written by start-local.ps1 for a dev box
# (Caddy on 127.0.0.1:8090 only). Compose loads it automatically for any
# bare `docker compose up` in this directory, which on a server would
# take the site off 80/443. This script always passes -f explicitly, but
# a later hand-typed command would not — so refuse instead of guessing.
if [ "${DEPLOY_DOMAIN}" != "localhost" ] && [ -f docker-compose.override.yml ]; then
  die "docker-compose.override.yml is present (a LOCAL dev file from start-local.ps1). Deploy from a fresh 'git clone', or move that file out of this directory, then re-run."
fi

# ── 1. Docker ────────────────────────────────────────────────────────────────
log "Docker"
if command -v docker >/dev/null 2>&1; then
  note "docker already installed: $(docker --version)"
else
  note "installing Docker (get.docker.com)…"
  curl -fsSL https://get.docker.com | ${SUDO} sh
  ${SUDO} systemctl enable --now docker 2>/dev/null || true
fi
if ${SUDO} docker compose version >/dev/null 2>&1; then
  COMPOSE="${SUDO} docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE="${SUDO} docker-compose"
else
  die "Docker Compose plugin not found. Install docker-compose-plugin and re-run."
fi
note "compose: $(${COMPOSE} version 2>/dev/null | head -n 1)"

# compose_within SECONDS ARGS… — `docker compose ARGS` that cannot wait for
# ever: 124 or 137 when it was stopped for taking too long (see timed_out).
#   • `timeout` runs INSIDE sudo: sudo does not pass on a signal that comes
#     from its own process group, so a timeout around it would not stop docker.
#   • --foreground keeps Ctrl+C working and lets compose draw on the terminal.
#   • Never call it in $(…) or a pipe: a killed docker can leave its compose
#     plugin behind holding the pipe open, and the shell would wait on that.
compose_within() {
  local secs="$1"; shift
  ${SUDO} timeout --foreground -k 10 "${secs}" ${COMPOSE#"${SUDO} "} "${COMPOSE_FILES[@]}" "$@" </dev/null
}
timed_out() { [ "$1" -eq 124 ] || [ "$1" -eq 137 ]; }
CMD_OUT="$(mktemp)"
trap 'rm -f "${CMD_OUT}"' EXIT

# ── 2. .env ──────────────────────────────────────────────────────────────────
log "Configuration (.env)"
FRESH_ENV=0
if [ ! -f .env ]; then
  cp .env.example .env
  FRESH_ENV=1
  note "created .env from .env.example"
else
  note "keeping the existing .env (values are respected, never overwritten)"
fi

set_env() { # set_env KEY VALUE — replace the KEY= line or append it
  local key="$1" val="$2" esc
  esc="$(printf '%s' "${val}" | sed -e 's/[|&]/\\&/g')"
  if grep -q "^${key}=" .env; then
    sed -i "s|^${key}=.*|${key}=${esc}|" .env
  else
    printf '%s=%s\n' "${key}" "${val}" >> .env
  fi
}
get_env() { grep "^$1=" .env | tail -n 1 | cut -d= -f2- || true; }

# Postgres password: generate once, never rotate afterwards (the pgdata
# volume is initialized with the first password it ever sees).
CURRENT_PW="$(get_env POSTGRES_PASSWORD)"
if [ -z "${CURRENT_PW}" ] || [ "${CURRENT_PW}" = "change-me-local-only" ]; then
  if command -v openssl >/dev/null 2>&1; then
    NEW_PW="$(openssl rand -hex 24)"
  else
    NEW_PW="$(od -An -tx1 -N24 /dev/urandom | tr -d ' \n')"
  fi
  set_env POSTGRES_PASSWORD "${NEW_PW}"
  note "generated a strong POSTGRES_PASSWORD (stored only in .env)"
else
  note "POSTGRES_PASSWORD already set — leaving it untouched"
fi

set_env COMPOSE_PROJECT_NAME "${COMPOSE_PROJECT_NAME}"
set_env DOMAIN "${DEPLOY_DOMAIN}"
if [ "${DEPLOY_DOMAIN}" = "localhost" ]; then
  set_env COOKIE_SECURE "false"
  set_env APP_BASE_URL "https://localhost"
  set_env WWW_DOMAIN ""
else
  set_env COOKIE_SECURE "true"
  set_env APP_BASE_URL "https://${DEPLOY_DOMAIN}"
  if [ "${DEPLOY_WWW:-1}" = "1" ]; then
    set_env WWW_DOMAIN "www.${DEPLOY_DOMAIN}"
  else
    set_env WWW_DOMAIN ""
  fi
fi
set_env APP_TIMEZONE "${APP_TIMEZONE}"
[ -n "${SUPPORT_EMAIL:-}" ]          && set_env SUPPORT_EMAIL "${SUPPORT_EMAIL}"
[ -n "${SUPPORT_NAME:-}" ]           && set_env SUPPORT_NAME "${SUPPORT_NAME}"
[ -n "${SUPPORT_REPLY_PROMISE:-}" ]  && set_env SUPPORT_REPLY_PROMISE "${SUPPORT_REPLY_PROMISE}"
[ -n "${KOFI_URL:-}" ]               && set_env KOFI_URL "${KOFI_URL}"
[ -n "${SMTP_URL:-}" ]               && set_env SMTP_URL "${SMTP_URL}"
[ -n "${MAIL_FROM:-}" ]              && set_env MAIL_FROM "${MAIL_FROM}"
# A localhost install is a local stack: show reset links in the app log
# while email is unconfigured. A real domain never logs them.
if [ "${DEPLOY_DOMAIN}" = "localhost" ]; then
  [ -z "$(get_env MAIL_LOG_LINKS)" ] && set_env MAIL_LOG_LINKS "true"
else
  set_env MAIL_LOG_LINKS "false"
fi
if [ -n "$(get_env SMTP_URL)" ] && [ -n "$(get_env MAIL_FROM)" ]; then
  MAIL_STATE="configured (run Housekeeping's mail test to verify delivery)"
else
  MAIL_STATE="NOT configured — password-reset emails are not sent until SMTP_URL and MAIL_FROM are set"
fi

# Build stamp for Housekeeping self-checks / promotion manifest.
PREV_STAMP="$(get_env BUILD_STAMP)"
if git -C "${REPO_ROOT}" rev-parse --short HEAD >/dev/null 2>&1; then
  SHA="$(git -C "${REPO_ROOT}" rev-parse --short HEAD)"
  set_env GIT_SHA "${SHA}"
  # the commit's date (YYYY-MM-DD): with GIT_SHA, a build arg the studio prints in its side strip
  set_env GIT_DATE "$(git -C "${REPO_ROOT}" log -1 --format=%cs)"
  set_env BUILD_STAMP "${SHA}"
else
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
  set_env BUILD_STAMP "${STAMP}"
fi
# APP_VERSION (GET /api/status) follows the build stamp unless the
# operator set their own: one this script wrote earlier equals the
# previous stamp and is moved on, so a redeploy never reports the first
# install's version.
CUR_VERSION="$(get_env APP_VERSION)"
if [ -z "${CUR_VERSION}" ] || [ "${CUR_VERSION}" = "${PREV_STAMP}" ]; then
  set_env APP_VERSION "$(get_env BUILD_STAMP)"
fi
# Deploying this tree IS the clean-tree attestation the promotion gate asks for.
set_env TREE_CLEAN "true"
chmod 600 .env
note "DOMAIN=${DEPLOY_DOMAIN}  WWW_DOMAIN=$(get_env WWW_DOMAIN)  APP_TIMEZONE=${APP_TIMEZONE}  BUILD_STAMP=$(get_env BUILD_STAMP)"

[ -f client/index.html ] || warn "client/index.html is missing — the studio bundle is not in this tree; Caddy will have nothing to serve at /."

# ── 3. Build the stock app image ─────────────────────────────────────────────
log "Build (stock app image)"
${COMPOSE} -f docker-compose.yml build app

# ── 4. Job tools (EPUBCheck + Ghostscript) ───────────────────────────────────
COMPOSE_FILES=(-f docker-compose.yml)
TOOLS_STATE="skipped (INSTALL_TOOLS=0) — jobs will report \"not configured\""
if [ "${INSTALL_TOOLS}" = "1" ]; then
  log "Job tools (EPUBCheck ${EPUBCHECK_VERSION} + Ghostscript + isolated Chromium renderer for PDF rendition)"
  TOOLS_OK=1
  (
    set -e
    # Best effort: the sync script says so and fails cleanly if unzip is
    # missing, and a jar already in tools-bin/ then keeps being used.
    (command -v unzip >/dev/null 2>&1 || ${SUDO} apt-get install -y unzip >/dev/null) || true
    # Installs EPUBCheck ${EPUBCHECK_VERSION} into tools-bin/, replacing a
    # different installed version (download -> sha256 -> unpack -> swap).
    # If the swap fails but a jar is already there, keep serving with it
    # (the script leaves it untouched) and say so, rather than dropping the
    # whole tools overlay.
    bash "${SCRIPT_DIR}/epubcheck-sync.sh" tools-bin "${EPUBCHECK_VERSION}" || {
      [ -f tools-bin/epubcheck.jar ] || exit 1
      warn "could not install EPUBCheck ${EPUBCHECK_VERSION}; keeping the jar already in tools-bin/ (see above)"
    }
    [ -f tools-bin/epubcheck.jar ]
  ) || TOOLS_OK=0
  if [ "${TOOLS_OK}" = "1" ]; then
    COMPOSE_FILES+=(-f deploy/docker-compose.tools.yml)
    TOOLS_STATE="enabled — app image rebuilt with JRE + Ghostscript + EPUBCheck (PDF/X press profile SWOP2006_Coated3v2.icc, CGATS TR 003, sha256-pinned); print-html renders in the isolated renderer service"
    note "tools overlay will be used"
  else
    TOOLS_STATE="FAILED to prepare — deploy continues; jobs will report \"not configured\" until fixed"
    warn "EPUBCheck download/prep failed; continuing without the tools overlay."
  fi
fi

# The same file set, written to .env as COMPOSE_FILE, so a bare
# `docker compose up -d` / `exec` / `logs` typed later in this directory
# uses exactly these files: without it Compose would load
# docker-compose.yml (+ any docker-compose.override.yml) and NOT the
# tools overlay, silently swapping the app back to the stock image
# (EPUBCheck / PDF/X "not configured"). Paths are ':'-separated, the
# default COMPOSE_PATH_SEPARATOR on Linux:
# https://docs.docker.com/compose/how-tos/environment-variables/envvars/
# ==== BEUK:tunnel ==== A box served through Cloudflare Tunnel (CLOUDFLARED_DIR
# set in .env) must always carry deploy/docker-compose.tunnel.yml: without it
# Caddy loses SITE_PREFIX=http://, answers the tunnel's plain-HTTP requests
# with a 308 to https, and every visitor gets a redirect loop (prod outage,
# 2026-11-15). The overlay goes last so its Caddy/app settings win.
CLOUDFLARED_DIR_SET="${CLOUDFLARED_DIR:-}"
if [ -z "${CLOUDFLARED_DIR_SET}" ] && [ -f .env ]; then
  CLOUDFLARED_DIR_SET="$(grep '^CLOUDFLARED_DIR=' .env | tail -n 1 | cut -d= -f2- || true)"
fi
if [ -n "${CLOUDFLARED_DIR_SET}" ]; then
  COMPOSE_FILES+=(-f deploy/docker-compose.tunnel.yml)
  note "Cloudflare Tunnel overlay will be used (CLOUDFLARED_DIR is set)"
fi

COMPOSE_FILE_LIST="$(printf '%s\n' "${COMPOSE_FILES[@]}" | grep -v '^-f$' | paste -sd: -)"
set_env COMPOSE_FILE "${COMPOSE_FILE_LIST}"

# ── 5. Up ────────────────────────────────────────────────────────────────────
log "Starting the stack"
# Built on its own first, so the time limit below covers starting, not building.
${COMPOSE} "${COMPOSE_FILES[@]}" build

# After `up` was stopped for taking too long: is every service running, on
# the image just built? A container still on the old image is a failed deploy.
stack_is_current() {
  local svc id want have
  compose_within "${EXEC_TIMEOUT}" config --services > "${CMD_OUT}" || return 1
  local services; services="$(cat "${CMD_OUT}")"
  [ -n "${services}" ] || return 1
  for svc in ${services}; do
    compose_within "${EXEC_TIMEOUT}" ps -q --status running "${svc}" > "${CMD_OUT}" || return 1
    id="$(head -n 1 "${CMD_OUT}")"
    [ -n "${id}" ] || { warn "${svc} is not running"; return 1; }
    ${SUDO} timeout --foreground -k 10 "${EXEC_TIMEOUT}" docker inspect -f '{{.Image}} {{.Config.Image}}' "${id}" > "${CMD_OUT}" </dev/null || return 1
    read -r have want < "${CMD_OUT}"
    ${SUDO} timeout --foreground -k 10 "${EXEC_TIMEOUT}" docker image inspect -f '{{.Id}}' "${want}" > "${CMD_OUT}" </dev/null || return 1
    [ "${have}" = "$(cat "${CMD_OUT}")" ] || { warn "${svc} still runs its previous image"; return 1; }
  done
  # The stamp is new with every commit, also when no image changed.
  compose_within "${EXEC_TIMEOUT}" exec -T app printenv BUILD_STAMP > "${CMD_OUT}" || return 1
  [ "$(cat "${CMD_OUT}")" = "$(get_env BUILD_STAMP)" ] || { warn "app still runs the previous build"; return 1; }
}

note "starting the containers (up to ${UP_TIMEOUT}s)…"
RC=0
compose_within "${UP_TIMEOUT}" up -d || RC=$?
if timed_out "${RC}"; then
  warn "'docker compose up -d' had not returned after ${UP_TIMEOUT}s — stopped waiting; checking the containers"
  stack_is_current || die "the stack did not start completely. Inspect with: ${COMPOSE} ps   then re-run this script (UP_TIMEOUT=900 allows more time)"
  note "every service is running on the image just built — carrying on"
elif [ "${RC}" -ne 0 ]; then
  die "'docker compose up -d' failed (exit ${RC}) — see its output above"
fi

# Caddyfile is a single-file bind mount: `git pull`/`git checkout`
# replace the file (new inode), and a running Caddy keeps reading the
# OLD one — `up -d` does not recreate it because the compose config did
# not change (measured in the round-6 rehearsal). Restart Caddy when the
# file it sees differs from the tree's.
HOST_CADDY_SHA="$(sha256sum Caddyfile | cut -d' ' -f1)"
note "asking Caddy which Caddyfile it sees…"
RC=0
compose_within "${EXEC_TIMEOUT}" exec -T caddy sha256sum /etc/caddy/Caddyfile > "${CMD_OUT}" 2>/dev/null || RC=$?
if timed_out "${RC}"; then warn "no answer from the caddy container after ${EXEC_TIMEOUT}s"; fi
LIVE_CADDY_SHA="$(cut -d' ' -f1 "${CMD_OUT}")"
restart_caddy() {
  compose_within "$((EXEC_TIMEOUT * 2))" restart caddy \
    || die "Caddy did not restart. Run it by hand: ${COMPOSE} restart caddy"
}
# Same file but edited in place (same inode): the container sees the new
# text, yet Caddy only reads it on (re)load — so reload it gracefully
# (identical config = no reload; only --force reloads that).
# https://caddyserver.com/docs/command-line#caddy-reload
if [ "${HOST_CADDY_SHA}" != "${LIVE_CADDY_SHA}" ]; then
  note "Caddy does not have the current Caddyfile — restarting it"
  restart_caddy
else
  note "reloading Caddy's config…"
  RC=0
  compose_within "${EXEC_TIMEOUT}" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || RC=$?
  if [ "${RC}" -eq 0 ]; then
    note "Caddy config reloaded"
  elif timed_out "${RC}"; then
    warn "caddy reload had not returned after ${EXEC_TIMEOUT}s — restarting Caddy instead"
    restart_caddy
  else
    warn "caddy reload failed — check: ${COMPOSE} logs --tail=50 caddy"
  fi
fi

# ── 6. Health ────────────────────────────────────────────────────────────────
log "Health check"
HEALTH=""
HEALTH_UNTIL=$((SECONDS + 60))
while [ "${SECONDS}" -lt "${HEALTH_UNTIL}" ]; do
  if compose_within "${EXEC_TIMEOUT}" exec -T app node -e \
      "fetch('http://127.0.0.1:3000/api/health').then(r=>r.text()).then(t=>{console.log(t)}).catch(()=>process.exit(1))" \
      > "${CMD_OUT}" 2>/dev/null; then
    HEALTH="$(cat "${CMD_OUT}")"
    break
  fi
  HEALTH=""
  sleep 2
done
if [ -n "${HEALTH}" ]; then
  note "app /api/health answered: ${HEALTH}"
else
  compose_within "${EXEC_TIMEOUT}" ps || true
  die "the app did not answer /api/health within ~60s. Inspect with: ${COMPOSE} logs --tail=100 app"
fi

# ── 7. Summary ───────────────────────────────────────────────────────────────
# .env now carries COMPOSE_PROJECT_NAME and COMPOSE_FILE, so the plain
# command reaches this exact stack from this directory.
COMPOSE_CMD="${COMPOSE}"

{
  echo "Beuk install — $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "  domain:        ${DEPLOY_DOMAIN}"
  echo "  www redirect:  $(get_env WWW_DOMAIN)"
  echo "  compose proj:  ${COMPOSE_PROJECT_NAME}"
  echo "  build stamp:   $(get_env BUILD_STAMP)"
  echo "  tools:         ${TOOLS_STATE}"
  echo "  email:         ${MAIL_STATE}"
  echo "  compose cmd:   ${COMPOSE_CMD}"
} > deploy/last-install.txt

log "Done — Beuk is up"
if [ "${DEPLOY_DOMAIN}" = "localhost" ]; then
  note "Site: https://localhost (Caddy internal cert — expect a browser warning)"
  note "For a look over the raw IP instead, browse https://<box-ip> the same way."
else
  note "Site:        https://${DEPLOY_DOMAIN}/"
  note "Help:        https://${DEPLOY_DOMAIN}/help"
  note "Status line: https://${DEPLOY_DOMAIN}/api/status"
  note "Caddy fetches the Let's Encrypt certificate automatically once DNS resolves here."
fi
note "Next steps:"
note "  1. Register your account in the app, then make it the Housekeeping admin:"
note "       ${COMPOSE_CMD} exec app node dist/admin-cli.js grant <your-email>"
note "  2. Run Housekeeping (API only, no UI) from this directory:"
note "       ./deploy/hk.sh <your-email> rehearse     then:  ./deploy/hk.sh <your-email> self-checks"
note "     Step-by-step launch list: docs/launch-checklist.md"
note "  3. Write something and watch for \"On your shelf ✓\" (cloud sync working)."
note "Tools: ${TOOLS_STATE}"
note "Email: ${MAIL_STATE}"
note "Secrets live only in .env (chmod 600) — it was never printed. Day-to-day:"
note "  logs:    ${COMPOSE_CMD} logs -f app"
note "  restart: ${COMPOSE_CMD} up -d        (re-run ./deploy/install.sh after pulling changes)"
note "This summary is also saved to deploy/last-install.txt (no secrets in it)."
[ "${FRESH_ENV}" = "1" ] && note "First boot: the database volume initialized with the generated password — do not change POSTGRES_PASSWORD in .env afterwards."
exit 0
