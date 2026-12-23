#!/bin/bash
# Applies the migrations of a release as tabshora_owner. The owner's password
# is not kept on this machine (docs/server/03-auth-security.md §9): it is asked
# for here and lives only as long as this command.
#   deploy/bin/migrate.sh            applies what is new
#   deploy/bin/migrate.sh status     only shows what is applied and what is not
set -euo pipefail

server=$(cd "$(dirname "$0")/../../server" && pwd)
read -rsp "password of tabshora_owner: " pw && echo
[[ $pw =~ ^[A-Za-z0-9_-]+$ ]] || { echo "expected letters, digits, - and _ only (06-deploy.md §4)" >&2; exit 2; }
# No TLS: the database listens on this machine only.
export DATABASE_URL="postgres://tabshora_owner:${pw}@127.0.0.1:5432/${TABSHORA_DB:-tabshora}?sslmode=disable"
cd "$server"
exec ./node_modules/.bin/dbmate --migrations-dir ./migrations --no-dump-schema "${1:-up}"
