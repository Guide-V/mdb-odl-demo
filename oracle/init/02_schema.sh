#!/bin/bash
# Sourced by the Oracle Free entrypoint after 01_logminer.sh.

INIT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MARKER=/opt/oracle/oradata/.telco-odl-init

if [ -f "${MARKER}" ]; then
  echo "telco-odl: init already complete, skipping $(basename "${BASH_SOURCE[0]}")"
  return 0
fi

if [ -z "${ORACLE_HOME:-}" ] || [ -z "${CPDB_PASSWORD:-}" ]; then
  echo "telco-odl: ORACLE_HOME or CPDB_PASSWORD is not set"
  exit 1
fi

export ORACLE_SID="${ORACLE_SID:-FREE}"
export NLS_LANG="${NLS_LANG:-AMERICAN_AMERICA.AL32UTF8}"
export LANG="${LANG:-C.UTF-8}"
export LC_ALL="${LC_ALL:-C.UTF-8}"

"${ORACLE_HOME}/bin/sqlplus" -s / as sysdba <<EOF
WHENEVER SQLERROR EXIT SQL.SQLCODE
DEFINE cpdb_password=${CPDB_PASSWORD}
@${INIT_DIR}/sql/02_schema.sql
EXIT
EOF
rc=$?
if [ "${rc}" -ne 0 ]; then
  echo "telco-odl: init failed in 02_schema.sql (sqlplus exit ${rc})"
  exit 1
fi
echo "telco-odl: CPDB schema created"
