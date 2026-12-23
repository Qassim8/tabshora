#!/bin/bash
# The monthly restore test (docs/server/06-deploy.md §11), on a TEMPORARY
# machine: everything the school would need after losing its server, from the
# backup store and from what the owner keeps outside the server.
#
#   sudo deploy/backup/restore-test.sh "<moment>" <expected.txt> <restic.env>
#
#   moment        restore to this time, e.g. "2027-01-03 01:00:00+03"
#   expected.txt  restore-counts.sql run on production with the same moment
#   restic.env    from the owner's password manager, NOT copied from the server:
#                 that it is there and opens the backup is part of the test
#
# Before it: the packages and the release are installed (§2, §7), and there is
# no PostgreSQL cluster and no /etc/tabshora/env. Exits with 0 only if every
# check passed. It writes nothing to the backup store.
set -euo pipefail

until=${1:?moment}; expected=${2:?expected.txt}; restic_env=${3:?restic.env}
here=$(cd "$(dirname "$0")" && pwd)
server=/opt/tabshora/current/server
files=/var/lib/tabshora/files
failed=0
say() { printf '[%4ds] %s\n' "$SECONDS" "$*"; }
bad() { say "FAILED: $*"; failed=1; }
refuse() { echo "refused: $*" >&2; exit 2; }

[[ $EUID = 0 ]] || refuse "run it with sudo"
# Production has both of these. The script never clears them away by itself.
[[ ! -e /etc/tabshora/env ]] || refuse "/etc/tabshora/env exists: this looks like the production server"
[[ ! -e /var/lib/postgresql/17/main ]] || refuse "/var/lib/postgresql/17/main exists: use a new machine, or drop an empty test cluster yourself"
[[ -r $expected && -r $restic_env ]] || refuse "cannot read $expected or $restic_env"
[[ -f $server/dist/index.js ]] || refuse "no built release at $server"
for c in pgbackrest restic jq curl pg_createcluster; do command -v "$c" >/dev/null || refuse "$c is not installed"; done

work=$(mktemp -d /root/restore-test.XXXXXX)
node_pid=
cleanup() { [[ -z $node_pid ]] || kill "$node_pid" 2>/dev/null || true; }
trap cleanup EXIT

say "1. files and secrets (restic)"
set -a; . "$restic_env"; set +a
taken=$(restic --no-lock snapshots --host tabshora --tag tabshora --latest 1 --json | jq -r 'max_by(.time).time')
say "   newest snapshot: $taken"
restic --no-lock restore latest --host tabshora --tag tabshora --target "$work"
install -d -o root -g tabshora -m 0750 /etc/tabshora
install -o root -g tabshora -m 0640 "$work/etc/tabshora/env" /etc/tabshora/env
install -d -o postgres -g postgres -m 0750 /etc/pgbackrest
install -o postgres -g postgres -m 0600 "$work/etc/pgbackrest/pgbackrest.conf" /etc/pgbackrest/pgbackrest.conf
install -d -o tabshora -g tabshora -m 0750 /var/lib/tabshora
cp -a "$work$files" /var/lib/tabshora/
chown -R tabshora:tabshora "$files"

say "2. database to $until (pgBackRest)"
pg_createcluster --port 5432 17 main >/dev/null
# archive-mode=off: this copy must never push its WAL into production's store.
sudo -u postgres pgbackrest --stanza=tabshora --delta --type=time "--target=$until" \
  --target-action=promote --archive-mode=off restore
systemctl start postgresql@17-main
query() { sudo -u postgres psql -XAtq -d tabshora -v ON_ERROR_STOP=1 "$@"; }
for ((i = 0; ; i++)); do
  [[ $(query -c 'select pg_is_in_recovery()' 2>/dev/null || true) != f ]] || break
  ((i < 900)) || { bad "the database is not ready after 30 minutes"; exit 1; }
  sleep 2
done
say "   the database is open"

say "3. the same rows as production"
query -v until="$until" -f "$here/restore-counts.sql" >"$work/actual.txt"
if diff -u "$expected" "$work/actual.txt"; then say "   identical: $(wc -l <"$expected") figures"; else bad "the figures differ"; fi

say "4. the database's own rules, and its pages and indexes"
query -f "$here/restore-check.sql" | tee "$work/check.txt"
[[ $(grep -c '^ok|' "$work/check.txt") = 5 ]] && ! grep -q '^BAD' "$work/check.txt" || bad "restore-check.sql"
sudo -u postgres /usr/lib/postgresql/17/bin/pg_amcheck -d tabshora --install-missing --heapallindexed || bad "pg_amcheck"

say "5. the attachment files"
missing=0 checked=0
while IFS='|' read -r key sum; do
  [[ -n $key ]] || continue
  checked=$((checked + 1))
  [[ $(sha256sum "$files/$key" 2>/dev/null | cut -d' ' -f1) = "$sum" ]] || missing=$((missing + 1))
done < <(query -v taken="$taken" <<<"select storage_key, encode(sha256,'hex') from attachments where created_at <= :'taken'")
if ((missing)); then bad "$missing of $checked files are missing or damaged"; else say "   $checked files are as they were stored"; fi

say "6. the server starts with the restored keys"
# It refuses to start when RECEIPT_TOKEN_KEYS is not the one of the saved
# receipts, so an answer here means that old receipts print and verify.
cd "$server"
runuser -u tabshora -- env -i PATH=/usr/bin:/bin /usr/bin/node --env-file=/etc/tabshora/env dist/index.js >"$work/server.log" 2>&1 &
node_pid=$!
for ((i = 0; i < 30; i++)); do
  curl -fsS --max-time 2 http://127.0.0.1:3000/api/health >/dev/null 2>&1 && break
  sleep 1
done
if curl -fsS --max-time 2 http://127.0.0.1:3000/api/health; then echo; else bad "no answer: $work/server.log"; fi

if ((failed)); then say "RESULT: FAILED"; exit 1; fi
say "RESULT: PASSED. Write the date, the moment and these $((SECONDS / 60)) minutes in the restore log, then delete this machine."
