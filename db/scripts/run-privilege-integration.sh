#!/usr/bin/bash -p

set -Eeuo pipefail
umask 077

ROOT="$(
  builtin cd -P -- "${BASH_SOURCE[0]%/*}/../.." &&
    builtin pwd -P
)"

exec /usr/bin/env -i \
  PATH=/usr/bin:/bin \
  LANG=C \
  LC_ALL=C \
  TZ=UTC \
  /usr/bin/node \
  "$ROOT/db/scripts/run-privilege-integration.js" \
  "$@"
