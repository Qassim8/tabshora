#!/bin/bash
# Every 5 minutes, as postgres: is every change older than 5 minutes outside
# this machine, and is there room on the disk? A failure alerts (OnFailure).
#
# It counts finished WAL segments that still wait. The time of the last archived
# one would not do: at night nothing changes, so nothing is archived.
set -euo pipefail

MAX_WAIT="${1:-5 minutes}"
bad=0

state=$(psql -XAtq -v ON_ERROR_STOP=1 -v wait="$MAX_WAIT" <<'SQL'
SELECT current_setting('archive_mode'),
       (SELECT count(*) FROM pg_ls_archive_statusdir()
         WHERE name LIKE '%.ready' AND modification < now() - :'wait'::interval);
SQL
)
IFS='|' read -r mode waiting <<<"$state"
if [[ $mode = off ]]; then
  echo "<3>archive_mode is off: changes since the last backup are not safe"
  bad=1
fi
if ((waiting > 0)); then
  echo "<3>${waiting} WAL segments have waited longer than ${MAX_WAIT}: the RPO is broken"
  bad=1
fi

used=$(df --output=pcent /var/lib/postgresql | tail -1 | tr -dc 0-9)
if ((used >= 80)); then
  echo "<3>the disk is ${used}% full"
  bad=1
fi
exit $bad
