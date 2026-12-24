#!/bin/bash
# Loads the demo school «النيلين الأهلية» into a DEMO installation. Never on the
# production machine: the data is invented and every demo user has one password.
# Three things must be true: this machine says it is a demo (/etc/tabshora/DEMO
# exists), the database has no school yet (load-seed.ts checks), and the person
# typing knows the owner's password of the demo database.
set -euo pipefail

[[ $EUID = 0 ]] || { echo "run it with sudo" >&2; exit 1; }
[[ -e /etc/tabshora/DEMO ]] || {
  echo "refused: /etc/tabshora/DEMO does not exist, so this is not a demo installation" >&2
  exit 1
}
read -rsp "password of tabshora_owner (demo database): " pw && echo
[[ $pw =~ ^[A-Za-z0-9_-]+$ ]] || { echo "expected letters, digits, - and _ only" >&2; exit 2; }
cd /opt/tabshora/current/server
# FILES_DIR and RECEIPT_TOKEN_KEYS are the server's own. NODE_ENV given here wins
# over the file's `production`, which load-seed.ts refuses. The password goes in
# by the environment, not by the arguments that every user of the machine sees.
export SEED_DATABASE_URL="postgres://tabshora_owner:${pw}@127.0.0.1:5432/tabshora"
export NODE_ENV=development TSX_TSCONFIG_PATH=tsconfig.parity.json
exec runuser -u tabshora -- /usr/bin/node --env-file=/etc/tabshora/env --import tsx scripts/load-seed.ts
