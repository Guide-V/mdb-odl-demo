#!/usr/bin/env bash
# Telco ODL demo control script.
# This change: up | status | sql | logs | reset
# Later changes add oracle-down, oracle-up, and mongo.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}"

if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
  echo "Created .env from .env.example"
fi

load_env() {
  local file="$1"
  [ -f "${file}" ] || return 0
  local line
  while IFS= read -r line || [ -n "${line}" ]; do
    case "${line}" in
      ''|\#*) continue ;;
    esac
    if [[ "${line}" =~ ^[A-Za-z_][A-Za-z0-9_]*= ]]; then
      export "${line}"
    fi
  done < "${file}"
}

load_env .env

CPDB_PASSWORD="${CPDB_PASSWORD:-Cpdb26ai}"
ORACLE_CONTAINER="${ORACLE_CONTAINER:-telco-odl-oracle}"

compose() {
  docker compose "$@"
}

usage() {
  cat <<'EOF'
Usage: ./scripts/demo.sh <command>

  up       Start Oracle AI Database 26ai Free and wait until the seed finishes
  status   Container state, LogMiner prerequisites, and row counts
  sql      Open SQL*Plus as CPDB, or run one statement:
           ./scripts/demo.sh sql "SELECT COUNT(*) FROM cp_account;"
  logs     Oracle container logs (pass -f to follow)
  reset    Stop the stack and delete the Oracle data volume

oracle-down, oracle-up, and mongo are added in a later change.
EOF
}

oracle_state() {
  docker inspect -f '{{.State.Status}}' "${ORACLE_CONTAINER}" 2>/dev/null || true
}

sys_sql() {
  compose exec -T \
    -e NLS_LANG=AMERICAN_AMERICA.AL32UTF8 \
    -e LANG=C.UTF-8 \
    oracle bash -lc 'sqlplus -s / as sysdba' <<EOF
SET HEADING ON FEEDBACK OFF PAGESIZE 100 LINESIZE 220 TRIMSPOOL ON VERIFY OFF
${1}
EXIT
EOF
}

cpdb_sql() {
  compose exec -T \
    -e NLS_LANG=AMERICAN_AMERICA.AL32UTF8 \
    -e LANG=C.UTF-8 \
    oracle bash -lc "sqlplus -s CPDB/${CPDB_PASSWORD}@//localhost:1521/FREEPDB1" <<EOF
SET HEADING ON FEEDBACK ON PAGESIZE 200 LINESIZE 220 TRIMSPOOL ON VERIFY OFF
${1}
EXIT
EOF
}

cmd_up() {
  echo "Starting Oracle AI Database 26ai Free."
  echo "The first start creates the database, enables LogMiner, and seeds CPDB."
  echo "That usually takes 10-20 minutes. Later starts reuse the volume."
  compose up -d oracle

  local deadline=$((SECONDS + 3000))
  local last_beat=-1
  while [ "${SECONDS}" -lt "${deadline}" ]; do
    local state
    state="$(oracle_state)"
    if [ "${state}" = "exited" ] || [ "${state}" = "dead" ]; then
      echo "Oracle container stopped before init finished."
      compose logs --tail=120 oracle || true
      return 1
    fi
    if compose logs oracle 2>/dev/null | grep -q "telco-odl: init complete"; then
      echo "Init marker found. Checking that SQL*Plus can connect as CPDB..."
      local attempt
      for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
        if cpdb_sql "SELECT 'telco-odl: sqlplus ok' AS marker FROM dual;" >/tmp/telco-odl-sql-ok.txt 2>/tmp/telco-odl-sql-err.txt; then
          if grep -q "telco-odl: sqlplus ok" /tmp/telco-odl-sql-ok.txt; then
            echo "Oracle is ready."
            compose logs oracle 2>/dev/null | grep "telco-odl:" || true
            return 0
          fi
        fi
        sleep 5
      done
      echo "Init finished but CPDB login did not succeed."
      cat /tmp/telco-odl-sql-err.txt /tmp/telco-odl-sql-ok.txt || true
      return 1
    fi
    if [ $((SECONDS - last_beat)) -ge 30 ]; then
      last_beat=${SECONDS}
      echo "  still waiting ($((SECONDS))s, container=${state:-starting})"
      compose logs --tail=2 oracle 2>/dev/null | sed 's/^/  | /' || true
    fi
    sleep 10
  done
  echo "Timed out waiting for the telco-odl init marker."
  compose logs --tail=80 oracle || true
  return 1
}

cmd_status() {
  compose ps
  local state
  state="$(oracle_state)"
  echo "container=${state:-absent}"
  if [ "${state}" != "running" ]; then
    echo "Oracle is not running."
    return 1
  fi
  echo
  echo "-- LogMiner --"
  sys_sql "SELECT name, log_mode, supplemental_log_data_min, supplemental_log_data_all FROM v\$database;
SELECT username, common FROM cdb_users WHERE username IN ('C##DBZUSER','CPDB');"
  echo
  echo "-- CPDB rows --"
  cpdb_sql "SELECT table_name, num_rows FROM (
  SELECT 'CP_ACCOUNT' AS table_name, COUNT(*) AS num_rows FROM cp_account
  UNION ALL SELECT 'CP_ADDRESS', COUNT(*) FROM cp_address
  UNION ALL SELECT 'CP_ACCNT_ADDR', COUNT(*) FROM cp_accnt_addr
  UNION ALL SELECT 'CP_ZIPCODE', COUNT(*) FROM cp_zipcode
  UNION ALL SELECT 'CP_BILL_PROFILE', COUNT(*) FROM cp_bill_profile
  UNION ALL SELECT 'CP_ASSET_INSTANCE', COUNT(*) FROM cp_asset_instance
) ORDER BY table_name;"
}

cmd_sql() {
  if [ "$#" -eq 0 ]; then
    compose exec \
      -e NLS_LANG=AMERICAN_AMERICA.AL32UTF8 \
      -e LANG=C.UTF-8 \
      oracle bash -lc "sqlplus CPDB/${CPDB_PASSWORD}@//localhost:1521/FREEPDB1"
    return
  fi
  cpdb_sql "$1"
}

cmd_logs() {
  compose logs --tail=200 "$@" oracle
}

cmd_reset() {
  echo "Stopping the stack and deleting the Oracle data volume."
  compose down -v --remove-orphans
}

main() {
  local cmd="${1:-}"
  if [ -z "${cmd}" ]; then
    usage
    return 1
  fi
  shift
  case "${cmd}" in
    up) cmd_up "$@" ;;
    status) cmd_status "$@" ;;
    sql) cmd_sql "$@" ;;
    logs) cmd_logs "$@" ;;
    reset) cmd_reset "$@" ;;
    -h|--help|help) usage ;;
    *)
      echo "Unknown command: ${cmd}" >&2
      usage
      return 1
      ;;
  esac
}

main "$@"
