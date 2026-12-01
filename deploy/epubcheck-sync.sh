#!/usr/bin/env bash
# Make <dir> hold exactly EPUBCheck <version>.
#
#   bash deploy/epubcheck-sync.sh <dir> <version>
#
# install.sh used to download EPUBCheck only when <dir>/epubcheck.jar was
# missing, so a box that already held 5.2.1 stayed on 5.2.1 whatever
# EPUBCHECK_VERSION said. This reads the version out of the installed jar
# (META-INF/maven/org.w3c/epubcheck/pom.properties, the same place the test
# fixtures' README names), and when it differs from the one asked for:
#   1. downloads the release zip into a temp dir beside <dir>,
#   2. verifies its SHA-256 (pinned below; EPUBCHECK_SHA256 overrides, and a
#      version with no pin proceeds with a warning),
#   3. unpacks it and checks the unpacked jar says the version asked for,
#   4. only then swaps <dir>. The old tree is moved aside first and removed
#      last, so a failure at any earlier step leaves the installed copy
#      untouched. Nothing is read from <dir> by the running app: the tools
#      overlay COPYs it into the image at build time.
# Exit 0 = <dir> now holds <version>. Non-zero = it was left as it was.
#
# Test seams: EPUBCHECK_URL replaces the release URL (a file:// URL works).
set -euo pipefail

DIR="${1:?usage: epubcheck-sync.sh <dir> <version>}"
VER="${2:?usage: epubcheck-sync.sh <dir> <version>}"
DIR="${DIR%/}"
[ -n "${DIR}" ] || { echo "   ✗ refusing to use / as the EPUBCheck directory" >&2; exit 1; }

# SHA-256 of epubcheck-<version>.zip, as published by GitHub for the release
# asset (https://github.com/w3c/epubcheck/releases) and re-computed locally
# on the downloaded bytes. Add a line when the default version moves.
pinned_sha() {
  case "$1" in
    5.4.0) echo "33350c61038e71dfb3d45a76aed04bf5481e6d5500cb780f6e98db8bbd15a28c" ;;
    *) echo "" ;;
  esac
}

jar_version() { # $1 = a jar; prints its Maven version, or nothing
  unzip -p "$1" META-INF/maven/org.w3c/epubcheck/pom.properties 2>/dev/null \
    | tr -d '\r' | sed -n 's/^version=//p' | head -n 1 || true
}

command -v unzip >/dev/null 2>&1 || { echo "   unzip is required" >&2; exit 1; }

HAVE=""
[ -f "${DIR}/epubcheck.jar" ] && HAVE="$(jar_version "${DIR}/epubcheck.jar")"
if [ "${HAVE}" = "${VER}" ]; then
  echo "   EPUBCheck ${VER} already installed"
  exit 0
fi
if [ -n "${HAVE}" ]; then INST="${HAVE}"; elif [ -f "${DIR}/epubcheck.jar" ]; then INST="unknown (no pom.properties)"; else INST="none"; fi
echo "   EPUBCheck installed: ${INST}; wanted: ${VER}"

URL="${EPUBCHECK_URL:-https://github.com/w3c/epubcheck/releases/download/v${VER}/epubcheck-${VER}.zip}"
WANT_SHA="${EPUBCHECK_SHA256:-$(pinned_sha "${VER}")}"

mkdir -p "$(dirname "${DIR}")"
TMPD="$(mktemp -d "${DIR}.tmp.XXXXXX")"
trap 'rm -rf "${TMPD}"' EXIT

echo "   downloading EPUBCheck v${VER}…"
curl -fsSL -o "${TMPD}/epubcheck.zip" "${URL}"

if [ -n "${WANT_SHA}" ]; then
  GOT_SHA="$(sha256sum "${TMPD}/epubcheck.zip" | cut -d' ' -f1)"
  if [ "${GOT_SHA}" != "${WANT_SHA}" ]; then
    echo "   ✗ SHA-256 mismatch for EPUBCheck ${VER}: got ${GOT_SHA}, expected ${WANT_SHA}" >&2
    exit 1
  fi
  echo "   sha256 ok"
else
  echo "   ! no SHA-256 pinned for EPUBCheck ${VER}; the download is not checksum-verified" >&2
fi

unzip -q "${TMPD}/epubcheck.zip" -d "${TMPD}/x"
SRC="${TMPD}/x/epubcheck-${VER}"
[ -f "${SRC}/epubcheck.jar" ] || { echo "   ✗ the zip has no epubcheck-${VER}/epubcheck.jar" >&2; exit 1; }
GOT_VER="$(jar_version "${SRC}/epubcheck.jar")"
[ "${GOT_VER}" = "${VER}" ] || { echo "   ✗ the downloaded jar says version '${GOT_VER}', not ${VER}" >&2; exit 1; }

# Swap. mv within one filesystem; the old tree goes last.
# A crash on an earlier run can leave these behind; mv would then nest
# the new tree inside them instead of replacing them.
rm -rf "${DIR}.next" "${DIR}.old"
mv "${SRC}" "${DIR}.next"
if [ -e "${DIR}" ]; then mv "${DIR}" "${DIR}.old"; fi
mv "${DIR}.next" "${DIR}"
rm -rf "${DIR}.old"
echo "   EPUBCheck ${VER} installed"
