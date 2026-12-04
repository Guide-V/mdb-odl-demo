#!/bin/bash
# Sourced by the Oracle Free entrypoint after 02_schema.sh.

INIT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SEED_ACCOUNTS="${SEED_ACCOUNTS:-20000}"
MARKER=/opt/oracle/oradata/.telco-odl-init

if [ -f "${MARKER}" ]; then
  echo "telco-odl: init already complete, skipping $(basename "${BASH_SOURCE[0]}")"
  return 0
fi

if [ -z "${ORACLE_HOME:-}" ]; then
  echo "telco-odl: ORACLE_HOME is not set"
  exit 1
fi
case "${SEED_ACCOUNTS}" in
  ''|*[!0-9]*)
    echo "telco-odl: SEED_ACCOUNTS must be an integer (got '${SEED_ACCOUNTS}')"
    exit 1
    ;;
esac

export ORACLE_SID="${ORACLE_SID:-FREE}"
export NLS_LANG="${NLS_LANG:-AMERICAN_AMERICA.AL32UTF8}"
export LANG="${LANG:-C.UTF-8}"
export LC_ALL="${LC_ALL:-C.UTF-8}"

echo "telco-odl: seeding ${SEED_ACCOUNTS} customer accounts"

"${ORACLE_HOME}/bin/sqlplus" -s / as sysdba <<EOF
WHENEVER SQLERROR EXIT SQL.SQLCODE
DEFINE seed_n=${SEED_ACCOUNTS}
@${INIT_DIR}/sql/03_seed.sql
EXIT
EOF
rc=$?
if [ "${rc}" -ne 0 ]; then
  echo "telco-odl: init failed in 03_seed.sql (sqlplus exit ${rc})"
  exit 1
fi
echo "telco-odl: seed script returned"
echo "seeded ${SEED_ACCOUNTS} customer accounts" > "${MARKER}"
echo "telco-odl: wrote ${MARKER}"
