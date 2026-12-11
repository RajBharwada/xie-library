#!/usr/bin/env bash

set -Eeuo pipefail

CONTAINER=xie-library-legacy-test-postgres-1

test "$(docker inspect "$CONTAINER" \
    --format '{{index .Config.Labels "com.docker.compose.project"}}')" \
    = "xie-library-legacy-test"

test "$(docker inspect "$CONTAINER" \
    --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}')" \
    = "xie-library-legacy-test_postgres_data"

test "$(docker inspect "$CONTAINER" \
    --format '{{len .NetworkSettings.Networks}}')" \
    = "0"

test -z "$(docker port "$CONTAINER")"

docker exec -u postgres "$CONTAINER" sh -eu -c '
    HBA=/var/lib/postgresql/data/pg_hba.conf
    BACKUP="${HBA}.pre-upgrade"
    TEMP="${HBA}.upgrade-tmp"

    test -f "$HBA"
    test ! -e "$BACKUP"
    test ! -e "$TEMP"

    umask 077

    COUNT=$(awk '"'"'
        $1 == "local" && $4 == "trust" {
            count++
        }
        END {
            print count + 0
        }
    '"'"' "$HBA")

    test "$COUNT" = "2"

    cp -p "$HBA" "$BACKUP"

    trap '"'"'rm -f "$TEMP"'"'"' EXIT

    awk '"'"'
        $1 == "local" && $4 == "trust" {
            sub(/trust([[:space:]]|$)/, "scram-sha-256 ")
        }
        { print }
    '"'"' "$HBA" > "$TEMP"

    chmod 600 "$TEMP"

    mv "$TEMP" "$HBA"

    echo "Local HBA rules changed to SCRAM"
'

echo "HBA modification completed; reload required"
