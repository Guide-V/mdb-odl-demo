#!/usr/bin/env bash
# Telco ODL demo control script.
# up | status | sql | mongo | logs | reset | oracle-down | oracle-up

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
      SEED_ACCOUNTS=*) [ -n "${SEED_ACCOUNTS:-}" ] && continue ;;
      SEED_PROFILE=*) [ -n "${SEED_PROFILE:-}" ] && continue ;;
    esac
    if [[ "${line}" =~ ^[A-Za-z_][A-Za-z0-9_]*= ]]; then
      export "${line}"
    fi
  done < "${file}"
}

load_env .env

CPDB_PASSWORD="${CPDB_PASSWORD:-Cpdb26ai}"
MONGO_USER="${MONGO_USER:-admin}"
MONGO_PASSWORD="${MONGO_PASSWORD:-admin}"
ORACLE_CONTAINER="${ORACLE_CONTAINER:-telco-odl-oracle}"
CONNECT_URL="${CONNECT_URL:-http://localhost:${CONNECT_PORT:-8083}}"
MONGO_URI="mongodb://${MONGO_USER}:${MONGO_PASSWORD}@127.0.0.1:27017/?authSource=admin"

RAW_TABLES=(
  CP_ACCOUNT
  CP_ADDRESS
  CP_ACCNT_ADDR
  CP_ZIPCODE
  CP_BILL_PROFILE
  CP_ASSET_INSTANCE
)

compose() {
  docker compose "$@"
}

usage() {
  cat <<'EOF'
Usage: ./scripts/demo.sh <command>

  up       Build and start the stack, then wait for the Oracle seed and the CDC snapshot
           ./scripts/demo.sh up --lite   starts the same stack
  check    Docker is running, has about 10 GB, and the demo ports are free or already ours
  pull-oracle
           On Apple Silicon, pull the arm64 Oracle image. Elsewhere, pull the native image
  ready    Wait until connectors, Customer 360, mongot search, the SQL schema, and the API are up
  demo-clean
           Three voting members, no mongo4, an empty outbox, Oracle up, Live phase
  down     Stop the stack and keep the data volumes
  status   Containers, LogMiner, connector states, Oracle rows, and telco_raw counts
  sql      Open SQL*Plus as CPDB, or run one statement:
           ./scripts/demo.sh sql "SELECT COUNT(*) FROM cp_account;"
  mongo    Open mongosh, or run one expression:
           ./scripts/demo.sh mongo "db.getSiblingDB('telco_raw').CP_ACCOUNT.countDocuments()"
  logs     Logs for every service, or: ./scripts/demo.sh logs connect
  reset    Stop the stack and delete all data volumes

  oracle-down  Stop Oracle. MongoDB writes keep succeeding.
  oracle-up    Start Oracle again and wait until CPDB accepts SQL.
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

trim_lines() {
  sed 's/^[[:space:]]*//;s/[[:space:]]*$//' | grep -v '^$' || true
}

oracle_counts() {
  cpdb_sql "SET HEADING OFF FEEDBACK OFF PAGESIZE 0 LINESIZE 80
SELECT 'CP_ACCOUNT|' || TRIM(TO_CHAR(COUNT(*), 'FM999999999')) FROM cp_account;
SELECT 'CP_ADDRESS|' || TRIM(TO_CHAR(COUNT(*), 'FM999999999')) FROM cp_address;
SELECT 'CP_ACCNT_ADDR|' || TRIM(TO_CHAR(COUNT(*), 'FM999999999')) FROM cp_accnt_addr;
SELECT 'CP_ZIPCODE|' || TRIM(TO_CHAR(COUNT(*), 'FM999999999')) FROM cp_zipcode;
SELECT 'CP_BILL_PROFILE|' || TRIM(TO_CHAR(COUNT(*), 'FM999999999')) FROM cp_bill_profile;
SELECT 'CP_ASSET_INSTANCE|' || TRIM(TO_CHAR(COUNT(*), 'FM999999999')) FROM cp_asset_instance;" | trim_lines
}

mongo_node() {
  local host
  for host in mongo1 mongo2 mongo3; do
    if compose exec -T "$host" mongosh --quiet --eval 'quit(db.hello().ok ? 0 : 1)' >/dev/null 2>&1; then
      echo "$host"
      return 0
    fi
  done
  return 1
}

mongo_eval() {
  local host
  host="$(mongo_node)" || {
    echo "No MongoDB node is accepting connections." >&2
    return 1
  }
  compose exec -T "$host" mongosh "${MONGO_URI}" --quiet --eval "$1"
}

mongo_counts() {
  mongo_eval "const names = ['CP_ACCOUNT','CP_ADDRESS','CP_ACCNT_ADDR','CP_ZIPCODE','CP_BILL_PROFILE','CP_ASSET_INSTANCE'];
const raw = db.getSiblingDB('telco_raw');
for (const name of names) print(name + '|' + raw.getCollection(name).countDocuments());" | trim_lines
}

connector_status_json() {
  local name="$1"
  curl -sf "${CONNECT_URL}/connectors/${name}/status" || true
}

print_connectors() {
  echo "-- Connectors --"
  local names
  names="$(curl -sf "${CONNECT_URL}/connectors" || true)"
  if [ -z "${names}" ]; then
    echo "Connect is not reachable at ${CONNECT_URL}"
    return 1
  fi
  python3 - "${CONNECT_URL}" "${names}" <<'PY'
import json, sys, urllib.request
base, raw = sys.argv[1], sys.argv[2]
for name in json.loads(raw):
    with urllib.request.urlopen(base + "/connectors/" + name + "/status") as resp:
        status = json.load(resp)
    tasks = status.get("tasks") or []
    states = " ".join(task.get("state", "?") for task in tasks) or "none"
    print("%s: %s tasks=%s" % (status["name"], status["connector"]["state"], states))
PY
}

counts_match() {
  local oracle mongo
  oracle="$(oracle_counts | sort)"
  mongo="$(mongo_counts | sort)"
  if [ -z "${oracle}" ] || [ -z "${mongo}" ]; then
    return 1
  fi
  if [ "${oracle}" = "${mongo}" ]; then
    echo "${mongo}"
    return 0
  fi
  echo "oracle:"
  echo "${oracle}"
  echo "telco_raw:"
  echo "${mongo}"
  return 1
}

wait_oracle() {
  local deadline=$((SECONDS + 3000))
  local last_beat=-1
  while [ "${SECONDS}" -lt "${deadline}" ]; do
    local state
    state="$(oracle_state)"
    if [ "${state}" = "exited" ] || [ "${state}" = "dead" ]; then
      echo "Oracle container stopped before init finished."
      compose logs --tail=80 oracle || true
      return 1
    fi
    if compose logs oracle 2>/dev/null | grep -E -q "telco-odl: init complete|telco-odl: init already complete"; then
      local attempt
      for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
        if cpdb_sql "SELECT 'telco-odl: sqlplus ok' AS marker FROM dual;" >/tmp/telco-odl-sql-ok.txt 2>/tmp/telco-odl-sql-err.txt; then
          if grep -q "telco-odl: sqlplus ok" /tmp/telco-odl-sql-ok.txt; then
            echo "Oracle is ready."
            return 0
          fi
        fi
        sleep 5
      done
      echo "Oracle init marker found but CPDB login did not succeed."
      cat /tmp/telco-odl-sql-err.txt /tmp/telco-odl-sql-ok.txt || true
      return 1
    fi
    if [ $((SECONDS - last_beat)) -ge 30 ]; then
      last_beat=${SECONDS}
      echo "  still waiting for Oracle (${SECONDS}s, container=${state:-starting})"
      compose logs --tail=2 oracle 2>/dev/null | sed 's/^/  | /' || true
    fi
    sleep 10
  done
  echo "Timed out waiting for Oracle."
  compose logs --tail=80 oracle || true
  return 1
}

wait_snapshot() {
  local deadline=$((SECONDS + 1200 + SEED_GRACE_SECONDS))
  local last_beat=-1
  echo "Waiting for the CDC snapshot to land in telco_raw."
  while [ "${SECONDS}" -lt "${deadline}" ]; do
    local names_json name status_json
    names_json="$(curl -sf "${CONNECT_URL}/connectors" || true)"
    if [ -n "${names_json}" ]; then
      while IFS= read -r name; do
        [ -n "${name}" ] || continue
        status_json="$(connector_status_json "${name}")"
        if echo "${status_json}" | grep -q '"state"[[:space:]]*:[[:space:]]*"FAILED"'; then
          echo "${name} FAILED"
          echo "${status_json}" | head -c 2000
          echo
          compose logs --tail=40 connect || true
          return 1
        fi
      done < <(python3 -c 'import json,sys; print("\n".join(json.load(sys.stdin)))' <<<"${names_json}")
    fi
    local matched=""
    if matched="$(counts_match 2>/dev/null)"; then
      echo "telco_raw matches Oracle:"
      echo "${matched}"
      print_connectors || true
      return 0
    fi
    if [ $((SECONDS - last_beat)) -ge 20 ]; then
      last_beat=${SECONDS}
      echo "  snapshot still running (${SECONDS}s)"
      print_connectors || true
      echo "${matched}"
    fi
    sleep 8
  done
  echo "Timed out waiting for the CDC snapshot."
  print_connectors || true
  compose logs --tail=100 odl-init connect || true
  return 1
}

ensure_mongot_password() {
  local file="${ROOT}/mongo/secrets/mongot-password"
  mkdir -p "${ROOT}/mongo/secrets"
  if [ ! -s "${file}" ]; then
    umask 077
    head -c 24 /dev/urandom | base64 | tr -d '\n' > "${file}"
    chmod 400 "${file}"
    echo "Generated mongo/secrets/mongot-password (not committed)."
  fi
}

# Pull only when the image is not already local, so a later offline `up` still works.
ensure_sql_tools() {
  local dir="${ROOT}/odl/sql"
  local cache="${ROOT}/cache/sql"
  mkdir -p "${dir}" "${cache}"
  local jar="${dir}/mongodb-jdbc-4.0.3-all.jar"
  local schema="${cache}/mongodb-schema-manager"
  if [ ! -s "${jar}" ]; then
    echo "Downloading the MongoDB JDBC driver."
    curl -fL --retry 3 -o "${jar}" https://repo1.maven.org/maven2/org/mongodb/mongodb-jdbc/4.0.3/mongodb-jdbc-4.0.3-all.jar
  fi
  if [ ! -s "${schema}" ]; then
    local os arch url
    os="$(uname -s)"
    arch="$(uname -m)"
    case "${os}:${arch}" in
      Darwin:arm64)
        url="https://downloads.mongodb.org/mongodb-schema-manager/arm64/macos/mongodb-schema-manager-v2.0.1" ;;
      Darwin:x86_64)
        url="https://downloads.mongodb.org/mongodb-schema-manager/x86_64/macos/mongodb-schema-manager-v2.0.1" ;;
      Linux:aarch64|Linux:arm64)
        url="https://downloads.mongodb.org/mongodb-schema-manager/arm64/linux/openssl3/mongodb-schema-manager-v2.0.1" ;;
      *)
        url="https://downloads.mongodb.org/mongodb-schema-manager/x86_64/linux/openssl3/mongodb-schema-manager-v2.0.1" ;;
    esac
    echo "Downloading the MongoDB SQL Schema Builder for ${os} ${arch}."
    curl -fL --retry 3 -o "${schema}" "${url}"
    chmod +x "${schema}"
  fi
  if [ ! -s "${dir}/LegacyQuery.class" ]; then
    javac --release 17 -encoding UTF-8 -cp "${jar}" "${dir}/LegacyQuery.java"
  fi
}

ensure_sql_schema() {
  local count
  count="$(mongo_eval 'print(db.getSiblingDB("telco_odl").getCollection("__sql_schemas").countDocuments({_id:"customer360"}))' 2>/dev/null | tail -1 || true)"
  if [ "${count}" = "1" ]; then
    return 0
  fi
  echo "Generating the SQL schema for customer360."
  "${ROOT}/cache/sql/mongodb-schema-manager" \
    --uri "mongodb://${MONGO_USER}:${MONGO_PASSWORD}@127.0.0.1:${MONGO_PORT:-27017}/telco_odl?authSource=admin&directConnection=true" \
    --ns-include "telco_odl.customer360" --jobs 1 --quiet
}

ensure_cached_image() {
  local image="$1"
  if docker image inspect "${image}" >/dev/null 2>&1; then
    echo "Image already cached: ${image}"
    return 0
  fi
  echo "Pulling ${image} into the local cache."
  docker pull "${image}"
}

cmd_up() {
  local lite=0
  local arg
  for arg in "$@"; do
    if [ "${arg}" = "--lite" ]; then lite=1; fi
  done
  if [ "${LITE:-0}" = "1" ]; then lite=1; fi
  case "${MONGO_IMAGE:-}" in
    ""|mongo:8.0|mongodb/mongodb-atlas-local*|mongodb/mongodb-community-server:*)
      MONGO_IMAGE="mongodb/mongodb-enterprise-server:8.3.18-ubuntu2204"
      export MONGO_IMAGE
      ;;
  esac
  MONGOT_IMAGE="${MONGOT_IMAGE:-mongodb/mongodb-community-search:1.79.1}"
  export MONGOT_IMAGE
  ensure_mongot_password
    ensure_cached_image "${MONGO_IMAGE}"
  ensure_cached_image "${MONGOT_IMAGE}"
  ensure_sql_tools
  local -a args=(up -d --build)
  if [ "${lite}" = "1" ]; then
    echo "Starting the telco ODL stack."
  else
    echo "Starting the telco ODL stack."
  fi
  if ! compose "${args[@]}"; then
    echo "First start did not settle. Trying once more."
    compose "${args[@]}"
  fi
  wait_oracle || return 1
  wait_snapshot || return 1
  ensure_sql_schema || echo "SQL schema was not generated. The billing report stays on the nightly file until it is."
  echo "Stack is ready. UI is on http://localhost:${ODL_PORT:-3000}"
}

cmd_status() {
  compose ps
  local state
  state="$(oracle_state)"
  echo "oracle=${state:-absent}"
  if [ "${state}" != "running" ]; then
    echo "Oracle is not running."
    return 1
  fi
  echo
  echo "-- LogMiner --"
  sys_sql "SELECT name, log_mode, supplemental_log_data_min FROM v\$database;"
  echo
  echo "-- Oracle CPDB --"
  oracle_counts
  echo
  print_connectors || true
  echo
  echo "-- telco_raw --"
  if mongo_counts; then
    true
  else
    echo "MongoDB is not ready for counts."
  fi
  echo
  echo "-- customer360 --"
  mongo_eval 'const n = db.getSiblingDB("telco_odl").customer360.countDocuments(); print("customer360|" + n);' || echo "customer360 not ready"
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

cmd_mongo() {
  if [ "$#" -eq 0 ]; then
    local host
    host="$(mongo_node)" || return 1
    compose exec "$host" mongosh "${MONGO_URI}"
    return
  fi
  mongo_eval "$1"
}

cmd_logs() {
  if [ "$#" -eq 0 ]; then
    compose logs --tail=200
  else
    compose logs --tail=200 "$@"
  fi
}

cmd_oracle_down() {
  echo "Stopping Oracle. Create Account still commits to MongoDB."
  compose stop oracle
}

cmd_oracle_up() {
  echo "Starting Oracle."
  compose start oracle
  local deadline=$((SECONDS + 180))
  while [ "${SECONDS}" -lt "${deadline}" ]; do
    if cpdb_sql "SELECT 'telco-odl: oracle up' AS marker FROM dual;" >/tmp/telco-odl-oracle-up.txt 2>/dev/null; then
      if grep -q "telco-odl: oracle up" /tmp/telco-odl-oracle-up.txt; then
        echo "Oracle is accepting connections."
        return 0
      fi
    fi
    sleep 5
  done
  echo "Oracle did not become ready."
  return 1
}

cmd_reset() {
  echo "Stopping the stack and deleting Oracle, Kafka, and MongoDB volumes."
  compose --profile load down -v --remove-orphans
  docker rm -f telco-odl-mongo4 >/dev/null 2>&1 || true
}

cmd_down() {
  echo "Stopping the stack. Data volumes stay."
  compose --profile load down --remove-orphans
  docker rm -f telco-odl-mongo4 >/dev/null 2>&1 || true
}

port_belongs_to_demo() {
  local port="$1"
  docker ps --format '{{.Names}} {{.Ports}}' 2>/dev/null | grep -E 'telco-odl' | grep -Eq ":${port}->"
}

port_listeners() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -H -ltn "sport = :${port}" 2>/dev/null || true
    return 0
  fi
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"${port}" -sTCP:LISTEN 2>/dev/null || true
    return 0
  fi
  echo "neither ss nor lsof is available to check port ${port}" >&2
  return 1
}

cmd_check() {
  if ! docker info >/dev/null 2>&1; then
    echo "Docker is not running. Start Docker Desktop, wait until it says it is running, then run make up-local again."
    return 1
  fi
  if [ ! -s "${ROOT}/odl/sql/LegacyQuery.class" ] && ! command -v javac >/dev/null 2>&1; then
    echo "The SQL billing query is compiled on the first start."
    echo "Install a JDK 17 or newer so javac is on your PATH, then run make up-local again."
    return 1
  fi
  local mem need gib
  mem="$(docker info -f '{{.MemTotal}}' 2>/dev/null || echo 0)"
  mem="${mem:-0}"
  need=$((10 * 1024 * 1024 * 1024))
  gib=$((mem / 1024 / 1024 / 1024))
  if [ "${mem}" -lt "${need}" ]; then
    echo "Docker has ${gib} GB of memory. This stack needs about 10 GB."
    echo "On a 16 GB Mac, open Docker Desktop, then Settings, Resources, Memory, and set it to 10 GB or more."
    echo "Apply and restart Docker, then run make up-local again."
    return 1
  fi
  local port label
  for port in \
    "${ORACLE_PORT:-1521}" \
    "${KAFKA_PORT:-9092}" \
    "${CONNECT_PORT:-8083}" \
    "${KAFKA_UI_PORT:-8080}" \
    "${MONGO_PORT:-27017}" \
    "${ODL_PORT:-3000}"
  do
    if [ -n "$(port_listeners "${port}")" ]; then
      if port_belongs_to_demo "${port}"; then
        continue
      fi
      echo "Port ${port} is already in use by another program."
      port_listeners "${port}" || true
      echo "Stop that program, or change the port in .env, then run make up-local again."
      return 1
    fi
  done
  echo "Prerequisites look fine. Docker has ${gib} GB."
}

cmd_pull_oracle() {
  local image arch current
  image="${ORACLE_IMAGE:-container-registry.oracle.com/database/free:latest}"
  arch="$(uname -m)"
  case "${arch}" in
    arm64|aarch64)
      current="$(docker image inspect -f '{{.Architecture}}' "${image}" 2>/dev/null || true)"
      if [ "${current}" = "arm64" ]; then
        echo "arm64 Oracle image is already local: ${image}"
        return 0
      fi
      echo "Apple Silicon: pulling the native arm64 Oracle image (${image})."
      docker pull --platform linux/arm64 "${image}"
      ;;
    *)
      if docker image inspect "${image}" >/dev/null 2>&1; then
        echo "Oracle image is already local: ${image}"
        return 0
      fi
      echo "Pulling the native Oracle image (${image})."
      docker pull "${image}"
      ;;
  esac
}

connectors_running() {
  local names
  names="$(curl -sf "${CONNECT_URL}/connectors" || true)"
  [ -n "${names}" ] || return 1
  python3 - "${CONNECT_URL}" "${names}" <<'PY'
import json, sys, urllib.request
base, raw = sys.argv[1], sys.argv[2]
names = json.loads(raw)
if not names:
    sys.exit(1)
for name in names:
    with urllib.request.urlopen(base + "/connectors/" + name + "/status", timeout=5) as resp:
        status = json.load(resp)
    state = status.get("connector", {}).get("state")
    tasks = status.get("tasks") or []
    if state != "RUNNING" or not tasks or any(task.get("state") != "RUNNING" for task in tasks):
        print("%s is %s" % (name, state))
        sys.exit(1)
print("connectors running: %d" % len(names))
PY
}

cmd_ready() {
  local deadline=$((SECONDS + 600 + SEED_GRACE_SECONDS))
  local base="http://127.0.0.1:${ODL_PORT:-3000}"
  echo "Waiting until Customer 360, search, the SQL schema, and the API are ready."
  ensure_sql_tools
  while [ "${SECONDS}" -lt "${deadline}" ]; do
    local census=""
    census="$(mongo_eval '
      const db360 = db.getSiblingDB("telco_odl");
      const n = db360.customer360.countDocuments();
      const schemas = db360.getCollection("__sql_schemas").countDocuments({_id:"customer360"});
      const persona = db360.customer360.findOne({_id:"CA00000020"});
      const probe = db360.customer360.findOne({_id:"CA00000010"});
      const lines = (doc) => (doc?.billingAccounts ?? []).flatMap(b =>
        b.serviceAccounts.flatMap(s => s.assets.map(a => a.rowId)));
      const ids = lines(persona);
      const ready = ["AI00000020", "AJ00000020", "AL00000020"].every(id => ids.includes(id))
        && lines(probe).includes("AJ00000010");
      print(n + "|" + schemas + "|" + (ready ? persona.name : ""));
    ' 2>/dev/null | tail -1 || true)"
    local count schemas name
    count="${census%%|*}"
    local rest="${census#*|}"
    schemas="${rest%%|*}"
    name="${rest#*|}"
    if [ "${schemas}" != "1" ]; then
      ensure_sql_schema || true
    fi
    if [ "${count:-0}" -ge "${SEED_ACCOUNTS}" ] 2>/dev/null \
      && [ "${schemas}" = "1" ] \
      && [ "${name}" = "อัง นาคินทร์" ] \
      && connectors_running >/dev/null \
      && curl -sf --get --max-time 10 "${base}/api/search" --data-urlencode "q=อัง" | grep -q "อัง" \
      && curl -sf --max-time 20 -H "x-api-key: odl-demo" "${base}/api/v1/customers/CA00000020" | grep -q "อัง"
    then
      echo "Ready: customer360=${count}, search answers, SQL schema is present, API accepts odl-demo."
      connectors_running || true
      return 0
    fi
    echo "  still waiting (${SECONDS}s) customer360=${count:-0} schema=${schemas:-0}"
    sleep 8
  done
  echo "Timed out waiting for a ready demo."
  print_connectors || true
  return 1
}

cmd_demo_clean() {
  local state
  state="$(oracle_state)"
  if [ "${state}" != "running" ]; then
    cmd_oracle_up
  else
    echo "Oracle is up."
  fi
  mongo_eval 'const cfg = rs.conf();
const next = cfg.members.filter((member) => member.host !== "mongo4:27017");
if (next.length === cfg.members.length) {
  print("mongo4 absent");
} else {
  cfg.members = next;
  cfg.version = cfg.version + 1;
  rs.reconfig(cfg);
  print("mongo4 removed");
}'
  docker rm -f telco-odl-mongo4 >/dev/null 2>&1 || true
  local members
  members="$(mongo_eval 'print(rs.status().members.map((member) => member.name + " " + member.stateStr).join(" | "))' | tail -1)"
  echo "Replica set: ${members}"
  case "${members}" in
    *mongo4*) echo "mongo4 is still in the replica set." ; return 1 ;;
  esac
  mongo_eval 'const result = db.getSiblingDB("telco_odl").outbox.deleteMany({}); print("outbox deleted " + result.deletedCount);'
  local base="http://127.0.0.1:${ODL_PORT:-3000}"
  curl -sf -X POST -H "content-type: application/json" -d '{"phase":"live"}' "${base}/api/architecture/phase" >/dev/null || true
  echo "Demo start: three voting members, no mongo4, outbox empty, Oracle up, Live."
}

main() {
  local cmd="${1:-}"
  if [ -z "${cmd}" ]; then
    usage
    return 1
  fi
  shift
  case "${cmd}" in
    check|up|ready)
      source "${ROOT}/oracle/init/sql/seed-config.sh" || return 1
      # Allow an extra second per 100 customers above the laptop size for
      # each of the CDC snapshot and the Customer 360 projection.
      SEED_GRACE_SECONDS=$((SEED_ACCOUNTS > 20000 ? (SEED_ACCOUNTS - 20000) / 100 : 0))
      ;;
  esac
  case "${cmd}" in
    up) cmd_up "$@" ;;
    check) cmd_check "$@" ;;
    pull-oracle) cmd_pull_oracle "$@" ;;
    ready) cmd_ready "$@" ;;
    demo-clean) cmd_demo_clean "$@" ;;
    down) cmd_down "$@" ;;
    status) cmd_status "$@" ;;
    sql) cmd_sql "$@" ;;
    mongo) cmd_mongo "$@" ;;
    logs) cmd_logs "$@" ;;
    oracle-down) cmd_oracle_down "$@" ;;
    oracle-up) cmd_oracle_up "$@" ;;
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
