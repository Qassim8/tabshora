#!/bin/bash
# Sends one line, "<unit> failed on <host>", to every address in ALERT_URLS.
# Called by tabshora-alert@.service. No log text and no data of the school
# leave the machine: whoever is told reads the journal.
#
# ALERT_URLS: addresses separated by spaces, each takes a form field `text`.
# Telegram: https://api.telegram.org/bot<token>/sendMessage?chat_id=<id>
set -euo pipefail

unit=${1:?unit name}
text="Tabshora: ${unit} failed on $(uname -n). See: journalctl -u ${unit} -n 50"
echo "<3>${text}"

# The same unit is reported once an hour, not every five minutes.
stamp="${STATE_DIRECTORY:-/tmp}/${unit}"
if [[ -n $(find "$stamp" -mmin -60 2>/dev/null) ]]; then exit 0; fi

if [[ -z ${ALERT_URLS:-} ]]; then
  echo "<4>ALERT_URLS is not set: nobody was told"
  exit 0
fi
sent=0
for url in $ALERT_URLS; do
  # The address holds a token: curl reads it from stdin, not from its arguments.
  if printf 'url = "%s"\n' "$url" |
    curl --config - --silent --show-error --fail --max-time 30 --output /dev/null --data-urlencode "text=${text}"; then
    sent=1
  fi
done
[[ $sent = 1 ]] || { echo "<3>the alert reached nobody"; exit 1; }
touch "$stamp"
