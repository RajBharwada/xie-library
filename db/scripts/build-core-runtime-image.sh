#!/usr/bin/bash

set -Eeuo pipefail
umask 077

export PATH=/usr/bin:/bin
export LANG=C
export LC_ALL=C
export TZ=UTC

test "$#" -eq 0

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)"

cd "$root"

common_git_dir="$(
  /usr/bin/git rev-parse --path-format=absolute --git-common-dir
)"

test -d "$common_git_dir"
test ! -L "$common_git_dir"
test -O "$common_git_dir"

lock_file="$common_git_dir/xie-schema-test.lock"

if [ -e "$lock_file" ] || [ -L "$lock_file" ]; then
  test -f "$lock_file"
  test ! -L "$lock_file"
  test -O "$lock_file"
fi

exec 9>>"$lock_file"

test -f "$lock_file"
test ! -L "$lock_file"
test -O "$lock_file"

if ! /usr/bin/flock -n 9; then
  printf 'SCHEMA_TEST_LOCK_BUSY\n' >&2
  exit 1
fi

printf 'CORE_BUILDER_SCHEMA_TEST_LOCK_ACQUIRED\n'

exec /usr/bin/env -i \
  PATH=/usr/bin:/bin \
  LANG=C \
  LC_ALL=C \
  TZ=UTC \
  XIE_CORE_BUILD_LOCK_FD=9 \
  /usr/bin/node \
  db/scripts/build-core-runtime-image.js
