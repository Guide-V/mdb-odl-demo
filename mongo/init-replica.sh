#!/bin/bash
# Runs in mongo1's network namespace so the first connection is localhost.
set -eu
USER_NAME="${MONGO_USER:-admin}"
PASS="${MONGO_PASSWORD:-admin}"

wait_host() {
  local host="$1"
  local i
  for i in $(seq 1 90); do
    if mongosh --quiet --host "$host" --eval 'quit(db.hello().ok ? 0 : 1)' >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  echo "telco-odl: $host did not answer hello" >&2
  return 1
}

wait_host 127.0.0.1
wait_host mongo2
wait_host mongo3

export MONGO_USER="$USER_NAME"
export MONGO_PASSWORD="$PASS"
if [ ! -s /secrets/mongot-password ]; then
  echo "telco-odl: missing /secrets/mongot-password. Run ./scripts/demo.sh up so it can generate one." >&2
  exit 1
fi
MONGOT_PASSWORD="$(tr -d '\n' < /secrets/mongot-password)"
export MONGOT_PASSWORD
mongosh --quiet --host 127.0.0.1 --file /init/init-rs.js
echo "telco-odl: replica set init finished"
