#!/bin/bash
# The attachment files and the secrets, encrypted, to the store of restic.env.
# Run by tabshora-files-backup.service as root (it only reads).
set -euo pipefail

FILES=/var/lib/tabshora/files
SECRETS=/etc/tabshora/env
fail() { echo "<3>$*"; exit 1; }

# A backup of the wrong folder looks like a good one until the day it is needed.
grep -qxF "FILES_DIR=${FILES}" "$SECRETS" || fail "FILES_DIR in $SECRETS is not $FILES"
[[ -d $FILES ]] || fail "$FILES does not exist"
# Without these keys no old receipt can be printed again (DEC-044). Not printed.
grep -qE '^RECEIPT_TOKEN_KEYS=v[1-9]:[^,]{32,}' "$SECRETS" || fail "RECEIPT_TOKEN_KEYS is missing from $SECRETS"

# All of /etc/tabshora but restic.env: a key inside the box that it opens.
restic backup --host tabshora --tag tabshora --exclude /etc/tabshora/restic.env \
  "$FILES" /etc/tabshora /etc/pgbackrest
restic forget --host tabshora --tag tabshora --keep-daily 14 --keep-weekly 8 --keep-monthly 12 --prune
