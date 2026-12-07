#!/usr/bin/env bash
# Specsight: set up the desktop app, open it, and check one project's files.
#
#   specsight.sh ensure              clone/update Specsight in ~/.specsight/app, then install & build if needed
#   specsight.sh open  [root] [file] open <root>/.specsight in the desktop app, on <file> (path inside .specsight/)
#   specsight.sh check [root]        check all files in <root>/.specsight (valid JSON, embeds, Doc content)
#   specsight.sh feedback [root]     open comments + developer changes since the last read
#
# Optional env: SPECSIGHT_REPO (repo URL/path, default GitHub), SPECSIGHT_REF (tag/branch, default this skill's version),
#               SPECSIGHT_HOME (default ~/.specsight)
set -euo pipefail

# App version that matches this skill. Bump it together with a new tag on release.
VERSION="v0.5.0"
REPO="${SPECSIGHT_REPO:-https://github.com/raisulkhairi/specsight.git}"
REF="${SPECSIGHT_REF:-$VERSION}"
HOME_DIR="${SPECSIGHT_HOME:-$HOME/.specsight}"
APP="$HOME_DIR/app"

die() { echo "specsight: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "requires '$1' — install it and try again"; }

build() {
  echo "specsight: install & build in $APP …" >&2
  (cd "$APP" && npm ci --no-audit --no-fund --loglevel=error && npm run build --silent && npm run build:desktop --silent) >&2
}

built() { [ -d "$APP/dist" ] && [ -d "$APP/dist-desktop" ] && [ -d "$APP/node_modules" ]; }

ensure() {
  need git; need node; need npm
  local major
  major=$(node -p 'process.versions.node.split(".")[0]')
  [ "$major" -ge 20 ] || die "requires Node.js 20 or newer (currently $(node -v))"
  mkdir -p "$HOME_DIR"
  if [ ! -d "$APP/.git" ]; then
    git clone --quiet --depth 1 --branch "$REF" "$REPO" "$APP" >&2 2>/dev/null \
      || die "could not fetch Specsight $REF from $REPO"
    echo "$REF" >"$HOME_DIR/app-ref"
    build
  else
    local before after
    before=$(git -C "$APP" rev-parse HEAD)
    # fetch exactly version $REF (tag or branch); the app does not change on every new push
    if git -C "$APP" fetch --quiet --depth 1 "$REPO" "$REF" >&2 2>/dev/null; then
      git -C "$APP" checkout --quiet --force FETCH_HEAD >&2
      echo "$REF" >"$HOME_DIR/app-ref"
    else
      echo "specsight: failed to fetch $REF, using the existing version" >&2
    fi
    after=$(git -C "$APP" rev-parse HEAD)
    if [ "$before" != "$after" ] || ! built; then build; fi
  fi
  echo "Specsight ready: $APP ($(cat "$HOME_DIR/app-ref" 2>/dev/null || echo '?'), $(git -C "$APP" rev-parse --short HEAD))"
}

project_dir() {
  local root
  root=$(cd "${1:-.}" && pwd)
  # project from an older version (named Specloop / Syntext): move its folder to .specsight/ once
  local old
  for old in .specloop .syntext; do
    if [ -d "$root/$old" ] && [ ! -e "$root/.specsight" ]; then
      mv "$root/$old" "$root/.specsight"
      echo "specsight: folder $old/ moved to .specsight/ (new name); commit this change in git" >&2
    fi
  done
  echo "$root/.specsight"
}
# open the desktop app; if it is already running, the new process hands the folder over to it and exits
open_app() {
  built || ensure >/dev/null
  local dir file="${2:-}" log="$HOME_DIR/logs/desktop.log" pid
  dir=$(project_dir "${1:-.}")
  [ -z "$file" ] || [ -f "$dir/$file" ] || die "no such file: $dir/$file"
  mkdir -p "$dir" "$HOME_DIR/logs"
  local args=("$APP" "--dir=$dir")
  [ -z "$file" ] || args+=("--file=$file")
  nohup "$APP/node_modules/.bin/electron" "${args[@]}" >"$log" 2>&1 &
  pid=$!
  sleep 2
  if ! kill -0 "$pid" 2>/dev/null; then
    wait "$pid" || die "the desktop app did not start — see log: $log"
  fi
  echo "specsight: opened ${file:-$dir} in the desktop app"
}

check() {
  [ -d "$APP/node_modules" ] || ensure >/dev/null
  npm --prefix "$APP" run --silent check -- --dir "$(project_dir "${1:-.}")"
}

feedback() {
  [ -d "$APP/node_modules" ] || ensure >/dev/null
  npm --prefix "$APP" run --silent feedback -- --dir "$(project_dir "${1:-.}")"
}

case "${1:-}" in
  ensure) ensure ;;
  open) open_app "${2:-.}" "${3:-}" ;;
  check) check "${2:-.}" ;;
  feedback) feedback "${2:-.}" ;;
  *) die "usage: specsight.sh ensure | open [root] [file] | check [root] | feedback [root]" ;;
esac
