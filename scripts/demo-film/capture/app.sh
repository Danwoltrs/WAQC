#!/bin/sh
# The guarded local copy of the app that the film is shot from.
#
#   capture/app.sh          build and start it on http://localhost:3000
#   capture/app.sh stop     stop it and take the QR patch back out of src/
#
# Every Node process it starts loads guard/server-preload.mjs first: reads from
# the database come back with invented identities, writes never leave this
# machine, and no other host can be reached (no email, no Graph, no AI calls).
# It never prints the environment.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
TOOLS="$(cd "$HERE/.." && pwd)"
ROOT="$(cd "$TOOLS/../.." && pwd)"
PRIVATE="$TOOLS/.private"
PATCH="$HERE/qr-safe-url.patch"
PIDFILE="$PRIVATE/app.pid"
PORT=3000

patch_out() {
  if git -C "$ROOT" apply -R --check "$PATCH" 2>/dev/null; then
    git -C "$ROOT" apply -R "$PATCH"
    echo "QR patch removed from src/"
  fi
}

stop() {
  if [ -f "$PIDFILE" ]; then
    pid="$(cat "$PIDFILE")"
    pkill -P "$pid" 2>/dev/null || true
    kill "$pid" 2>/dev/null || true
    rm -f "$PIDFILE"
    echo "app stopped"
  fi
  patch_out
}

if [ "${1:-start}" = "stop" ]; then
  stop
  exit 0
fi

[ -f "$ROOT/.env.local" ] || { echo "missing $ROOT/.env.local (Daniel copies it; nothing here reads it aloud)" >&2; exit 1; }
[ -f "$PRIVATE/dictionary.json" ] || { echo "missing the dictionary: run dictionary/build-dictionary.mjs first" >&2; exit 1; }
if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  echo "already running (pid $(cat "$PIDFILE"))" >&2
  exit 1
fi
if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "port $PORT is in use by another program: stop that one first" >&2
  exit 1
fi

# Every QR code the app draws opens www.wolthers.com. The patch is one line and
# is never committed; `stop` takes it out again.
if git -C "$ROOT" apply --check "$PATCH" 2>/dev/null; then
  git -C "$ROOT" apply "$PATCH"
elif ! git -C "$ROOT" apply -R --check "$PATCH" 2>/dev/null; then
  echo "the QR patch no longer fits src/lib/qr-code.ts" >&2
  exit 1
fi

export NEXT_TELEMETRY_DISABLED=1
export NEXT_PUBLIC_DEMO_FILM_QR_URL="https://www.wolthers.com"
export NEXT_PUBLIC_APP_URL="http://localhost:$PORT"
export DEMO_FILM_APP_ORIGIN="http://localhost:$PORT"
export DEMO_FILM_DICT="$PRIVATE/dictionary.json"
export DEMO_FILM_LOG="$PRIVATE/guard.log"
export NODE_OPTIONS="--import $TOOLS/guard/server-preload.mjs"

# --env-file puts the app's settings in the environment before the guard loads,
# so the guard knows which host is the database. Child processes inherit both.
NEXT="$ROOT/node_modules/next/dist/bin/next"
cd "$ROOT"
if [ "${1:-start}" != "start-only" ]; then
  node --env-file="$ROOT/.env.local" "$NEXT" build > "$PRIVATE/build.log" 2>&1 || {
    echo "build failed: see $PRIVATE/build.log" >&2
    patch_out
    exit 1
  }
fi
node --env-file="$ROOT/.env.local" "$NEXT" start -p "$PORT" > "$PRIVATE/app.log" 2>&1 &
echo $! > "$PIDFILE"

for _ in $(seq 1 60); do
  if curl -s -o /dev/null "http://localhost:$PORT/"; then
    echo "Ready on http://localhost:$PORT (pid $(cat "$PIDFILE"))"
    exit 0
  fi
  kill -0 "$(cat "$PIDFILE")" 2>/dev/null || { echo "the app exited: see $PRIVATE/app.log" >&2; rm -f "$PIDFILE"; patch_out; exit 1; }
  sleep 1
done
echo "the app did not answer within a minute: see $PRIVATE/app.log" >&2
exit 1
