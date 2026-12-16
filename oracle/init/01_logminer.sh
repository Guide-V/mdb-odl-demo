#!/bin/bash
# Sourced by the Oracle AI Database 26ai Free entrypoint from
# /opt/oracle/scripts/setup on the first database creation.
# exit 1 stops the container. Do not exit 0: that would end the entrypoint.

INIT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MARKER=/opt/oracle/oradata/.telco-odl-init

if [ -f "${MARKER}" ]; then
  echo "telco-odl: init already complete, skipping $(basename "${BASH_SOURCE[0]}")"
  return 0
fi

source "${INIT_DIR}/sql/seed-config.sh" || exit 1

if [ -z "${ORACLE_HOME:-}" ]; then
  echo "telco-odl: ORACLE_HOME is not set"
  exit 1
fi
if [ -z "${DBZ_PASSWORD:-}" ]; then
  echo "telco-odl: DBZ_PASSWORD is not set"
  exit 1
fi

export ORACLE_SID="${ORACLE_SID:-FREE}"
export NLS_LANG="${NLS_LANG:-AMERICAN_AMERICA.AL32UTF8}"
export LANG="${LANG:-C.UTF-8}"
export LC_ALL="${LC_ALL:-C.UTF-8}"

SQLPLUS="${ORACLE_HOME}/bin/sqlplus"

banner="$(
  "${SQLPLUS}" -s / as sysdba <<'EOF'
SET HEADING OFF FEEDBACK OFF PAGESIZE 0 LINESIZE 300 TRIMSPOOL ON VERIFY OFF
SELECT banner FROM v$version WHERE banner LIKE 'Oracle%';
EXIT
EOF
)"
banner="$(printf '%s\n' "${banner}" | tr -d '\r' | sed '/^[[:space:]]*$/d' | head -1 | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
echo "telco-odl: banner=${banner}"
case "${banner}" in
  *26ai*|*23.26*) ;;
  *)
    echo "telco-odl: expected Oracle AI Database 26ai (banner containing 26ai or 23.26). Got: ${banner}"
    exit 1
    ;;
esac

log_mode="$(
  "${SQLPLUS}" -s / as sysdba <<'EOF'
SET HEADING OFF FEEDBACK OFF PAGESIZE 0 LINESIZE 40 TRIMSPOOL ON VERIFY OFF
SELECT log_mode FROM v$database;
EXIT
EOF
)"
log_mode="$(printf '%s\n' "${log_mode}" | tr -d '[:space:]')"
echo "telco-odl: log_mode=${log_mode}"

if [ "${log_mode}" != "ARCHIVELOG" ]; then
  echo "telco-odl: enabling ARCHIVELOG"
  mkdir -p /opt/oracle/oradata/FREE/fast_recovery_area
  "${SQLPLUS}" -s / as sysdba <<'EOF'
WHENEVER SQLERROR EXIT SQL.SQLCODE
ALTER SYSTEM SET db_recovery_file_dest_size=10G SCOPE=BOTH;
ALTER SYSTEM SET db_recovery_file_dest='/opt/oracle/oradata/FREE/fast_recovery_area' SCOPE=BOTH;
SHUTDOWN IMMEDIATE;
STARTUP MOUNT;
ALTER DATABASE ARCHIVELOG;
ALTER DATABASE OPEN;
BEGIN
  EXECUTE IMMEDIATE 'ALTER PLUGGABLE DATABASE FREEPDB1 OPEN';
EXCEPTION
  WHEN OTHERS THEN
    IF SQLCODE != -65019 THEN
      RAISE;
    END IF;
END;
/
ALTER PLUGGABLE DATABASE FREEPDB1 SAVE STATE;
EXIT
EOF
  rc=$?
  if [ "${rc}" -ne 0 ]; then
    echo "telco-odl: init failed while enabling ARCHIVELOG (sqlplus exit ${rc})"
    exit 1
  fi
fi

"${SQLPLUS}" -s / as sysdba <<EOF
WHENEVER SQLERROR EXIT SQL.SQLCODE
DEFINE dbz_password=${DBZ_PASSWORD}
@${INIT_DIR}/sql/01_logminer.sql
EXIT
EOF
rc=$?
if [ "${rc}" -ne 0 ]; then
  echo "telco-odl: init failed in 01_logminer.sql (sqlplus exit ${rc})"
  exit 1
fi
echo "telco-odl: logminer user ready"
