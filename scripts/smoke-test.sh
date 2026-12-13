#!/usr/bin/env bash
# End-to-end checks for both stages. The stack must already be up.
set -euo pipefail

BASE="${ODL_URL:-http://localhost:3000}"
CONNECT="${CONNECT_URL:-http://localhost:8083}"
PROBE_CUSTOMER="CA00000010"
PROBE_ASSET="AJ00000010"

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

need() {
  command -v "$1" >/dev/null 2>&1 || fail "missing $1"
}

need curl
need jq
need python3

require_search() {
  local q="$1" needle="$2" label="$3"
  local start=${SECONDS} body=""
  while [ $((SECONDS - start)) -lt 20 ]; do
    if curl -sf --max-time 5 --get "$BASE/api/search" --data-urlencode "q=$q" >"$WORK/search.json"; then
      if [[ "$(jq -r '.source' "$WORK/search.json")" == "search" ]] \
        && jq -e --arg n "$needle" '[.customers[].name] | any(contains($n))' "$WORK/search.json" >/dev/null; then
        echo "ok: $label via search in $((SECONDS - start))s"
        return 0
      fi
    fi
    body="$(cat "$WORK/search.json" 2>/dev/null || true)"
    sleep 0.5
  done
  fail "$label did not return from search: ${body}"
}

code_of() {
  local method="$1" path="$2" body="${3:-}"
  if [[ -n "$body" ]]; then
    curl -sS -o "$WORK/body.json" -w "%{http_code}" -X "$method" \
      -H "content-type: application/json" -d "$body" "$BASE$path"
  else
    curl -sS -o "$WORK/body.json" -w "%{http_code}" -X "$method" "$BASE$path"
  fi
}

expect() {
  local want="$1" id="$2" statement="$3"
  local got id_got statement_got
  got="$(cat "$WORK/body.json")"
  id_got="$(jq -r '.errorDetails[0].id // empty' <<<"$got")"
  statement_got="$(jq -r '.errorDetails[0].statement // empty' <<<"$got")"
  [[ "$id_got" == "$id" && "$statement_got" == "$statement" ]] \
    || fail "expected $want $id ($statement), got $(cat "$WORK/body.json")"
  echo "ok: $want $id"
}

asset_status() {
  curl -sf "$BASE/api/customer360?id=$PROBE_CUSTOMER" \
    | jq -r --arg id "$PROBE_ASSET" '
        .customer.billingAccounts[].serviceAccounts[].assets[]
        | select(.rowId == $id) | .status'
}

wait_for_status() {
  local want="$1" seen="" i
  for i in $(seq 1 40); do
    seen="$(asset_status || true)"
    [[ "$seen" == "$want" ]] && return 0
    sleep 0.5
  done
  fail "asset $PROBE_ASSET stayed '$seen', wanted '$want'"
}

WORK="$(mktemp -d)"
ORIGINAL_STATUS=""
restore() {
  if [[ -n "${ORIGINAL_STATUS}" ]]; then
    curl -sf -X POST -H "content-type: application/json" \
      -d "{\"rowId\":\"${PROBE_ASSET}\",\"status\":\"${ORIGINAL_STATUS}\"}" \
      "$BASE/api/oracle/asset-status" >/dev/null || true
  fi
  if [[ -f "${WORK}/iptables.rules" ]]; then
    sudo -n iptables-legacy-restore < "${WORK}/iptables.rules" || true
  fi
  rm -rf "$WORK"
}
trap restore EXIT

curl -sf -X POST -H "content-type: application/json" -d '{"phase":"live"}' "$BASE/api/architecture/phase" >/dev/null \
  || fail "could not reset the architecture phase"
echo "ok: architecture phase reset to live"

echo "== stage 1: landing zone and Customer 360 =="

states="$(curl -sf "$CONNECT/connectors?expand=status" | jq -r '.[] | "\(.status.name) \(.status.connector.state) \(.status.tasks[0].state // "none")"')"
[[ -n "$states" ]] || fail "no connectors registered"
while read -r name connector task; do
  [[ "$connector" == "RUNNING" && "$task" == "RUNNING" ]] || fail "$name is $connector/$task"
  echo "ok: connector $name RUNNING"
done <<<"$states"

curl -sf "$BASE/api/samples" | jq -e 'map(.accountId) | index("CA00000001") != null' >/dev/null \
  || fail "sample CA00000001 missing"
echo "ok: samples"

require_search "สมชาย" "สมชาย" "name search สมชาย"
require_search "อัง" "อัง" "name search อัง"

read="$(curl -sf "$BASE/api/customer360?id=CA00000020")"
[[ "$(jq -r '.customer.name' <<<"$read")" == "อัง นาคินทร์" ]] || fail "unexpected customer name"
[[ "$(jq -r '.legacy | length' <<<"$read")" -ge 2 ]] || fail "legacy join returned fewer than 2 rows"
[[ "$(jq -r '.timings.customerMs' <<<"$read")" =~ ^[0-9]+$ ]] || fail "missing customer timing"
echo "ok: legacy join and Customer 360 for CA00000020"

echo "== self-care app =="
home="$(curl -sf "$BASE/api/app/home?id=CA00000020")"
[[ "$(jq -r '.source' <<<"$home")" == "customer360" ]] || fail "home did not come from Customer 360"
[[ "$(jq -r '.care.name' <<<"$home")" == "อัง นาคินทร์" ]] || fail "home name"
[[ -n "$(jq -r '.care.plan.name' <<<"$home")" ]] || fail "home plan"
[[ "$(jq -r '.care.lines | length' <<<"$home")" -ge 2 ]] || fail "home lines"
[[ "$(jq -r '.care.bill.amountThb' <<<"$home")" -gt 0 ]] || fail "home bill"
[[ "$(jq -r '.care.balanceThb' <<<"$home")" -ge 0 ]] || fail "home balance"
[[ "$(jq -r '.care.data.remainingMb' <<<"$home")" -ge 0 ]] || fail "home data"
echo "ok: self-care home for อัง"

require_plan() {
  local start=${SECONDS} body=""
  while [ $((SECONDS - start)) -lt 40 ]; do
    if curl -sf --max-time 5 --get "$BASE/api/app/search" --data-urlencode "q=แพ็กเกจ" >"$WORK/catalog.json"; then
      if [[ "$(jq -r '.source' "$WORK/catalog.json")" == "search" ]] \
        && jq -e '[.results[] | select(.kind == "plan")] | length > 0' "$WORK/catalog.json" >/dev/null; then
        echo "ok: Thai plan search แพ็กเกจ in $((SECONDS - start))s"
        return 0
      fi
    fi
    body="$(cat "$WORK/catalog.json" 2>/dev/null || true)"
    sleep 0.5
  done
  fail "Thai plan search did not return a plan: ${body}"
}
require_plan
curl -sf "$BASE/api/architecture" >"$WORK/arch.json"
[[ "$(jq -r '.edges.search.lit' "$WORK/arch.json")" == "true" ]] || fail "architecture did not light mongot after Thai search"
[[ "$(jq -r '.oracle.role' "$WORK/arch.json")" == "system of record" ]] || fail "architecture oracle role"
echo "ok: architecture lit mongot for แพ็กเกจ"
for spec in \
  '1|.topology == "1" and .visible.direct == true and .visible.mongo == true and .visible.cdc == true and .visible.sqlPath == false and .visible.writeback == false and .readPaths.mytelco == "oracle"' \
  '2|.visible.mongo == true and .visible.cdc == true and .visible.writeback == false and .visible.sqlPath == true and .visible.direct == false and .visible.migrated == true' \
  '3|.topology == "3" and .visible.writeback == true and .visible.cdc == true and .visible.direct == false and .visible.mongo == true and .visible.dataApi == true' \
  'live|.phase == "live" and .topology == "3" and .visible.writeback == true'
do
  key="${spec%%|*}"
  expr="${spec#*|}"
  curl -sf "$BASE/api/architecture?phase=$key" >"$WORK/phase.json"
  jq -e "$expr" "$WORK/phase.json" >/dev/null || fail "architecture phase $key: $(cat "$WORK/phase.json")"
  echo "ok: architecture phase $key"
done
curl -sf "$BASE/api/architecture" | jq -e '.phase == "live"' >/dev/null \
  || fail "phase query changed the live default"
curl -sf -X POST -H "content-type: application/json" -d '{"when":"last-night"}' "$BASE/api/legacy/export" >"$WORK/export.json" \
  || fail "nightly export failed $(cat "$WORK/export.json" 2>/dev/null)"
jq -e '.source == "ftp" and (.name | contains("อัง")) and .age == "last night"' "$WORK/export.json" >/dev/null \
  || fail "nightly file is $(cat "$WORK/export.json")"
curl -sf "$BASE/api/legacy/billing?phase=1" | jq -e '.source == "ftp" and (.name | contains("อัง")) and .age == "last night"' >/dev/null \
  || fail "phase 1 billing report did not read the FTP file"
echo "ok: phase 1 billing file is last night's export"
curl -sf "$BASE/api/legacy/billing?phase=2" >"$WORK/sql.json" \
  || fail "SQL billing failed $(cat "$WORK/sql.json" 2>/dev/null)"
jq -e '.source == "sql" and (.name | contains("อัง")) and (.ms | type == "number") and (.via | contains("SQL Interface"))' "$WORK/sql.json" >/dev/null \
  || fail "phase 2 SQL report is $(cat "$WORK/sql.json")"
echo "ok: phase 2 SQL report $(jq -r '.name' "$WORK/sql.json") in $(jq -r '.ms' "$WORK/sql.json") ms, age $(jq -r '.age' "$WORK/sql.json")"
status="$(curl -s -o "$WORK/body.json" -w '%{http_code}' "$BASE/api/v1/customers/CA00000020")"
[[ "$status" == "401" ]] || fail "API without a key returned $status"
curl -sf -H "x-api-key: odl-demo" "$BASE/api/v1/customers/CA00000020" >"$WORK/api.json" \
  || fail "Customer 360 API failed $(cat "$WORK/api.json" 2>/dev/null)"
jq -e '.api == "v1" and (.name | contains("อัง")) and (.ms | type == "number")' "$WORK/api.json" >/dev/null \
  || fail "Customer 360 API is $(cat "$WORK/api.json")"
echo "ok: phase 3 API $(jq -r '.name' "$WORK/api.json") in $(jq -r '.ms' "$WORK/api.json") ms"
curl -sf "$BASE/api/architecture?phase=1" | jq -e '.visible.ftpPath == true and .visible.sqlPath == false and .visible.dataApi == false and .readPaths.mytelco == "oracle"' >/dev/null \
  || fail "phase 1 diagram did not keep the file and the Oracle read path"
curl -sf -X POST -H 'content-type: application/json' -d '{"phase":"1"}' "$BASE/api/architecture/phase" >/dev/null
curl -sf -X POST -H 'content-type: application/json' -d '{"channel":"mytelco","path":"mongo"}' "$BASE/api/architecture/reads" \
  | jq -e '.readPaths.mytelco == "mongo" and .readPaths.agent == "oracle" and .visible.phoneRead == true' >/dev/null \
  || fail "flipping MyTelco to MongoDB did not move only that channel"
curl -sf "$BASE/api/app/home?id=CA00000020" | jq -e '.source == "customer360"' >/dev/null \
  || fail "MyTelco did not read MongoDB after the flip"
curl -sf -X POST -H 'content-type: application/json' -d '{"channel":"mytelco","path":"oracle"}' "$BASE/api/architecture/reads" \
  | jq -e '.readPaths.mytelco == "oracle" and .visible.phoneRead == false' >/dev/null \
  || fail "flipping MyTelco back did not restore the Oracle read"
curl -sf "$BASE/api/app/home?id=CA00000020" | jq -e '.source == "oracle"' >/dev/null \
  || fail "MyTelco did not read Oracle after flipping back"
curl -sf -X POST -H 'content-type: application/json' -d '{"phase":"live"}' "$BASE/api/architecture/phase" >/dev/null
echo "ok: MyTelco read path flipped to MongoDB and back to Oracle"
curl -sf "$BASE/api/architecture?phase=2" | jq -e '.visible.sqlPath == true and .visible.ftpPath == true and .visible.dataApi == false' >/dev/null \
  || fail "phase 2 diagram did not keep FTP beside SQL"
curl -sf "$BASE/api/architecture?phase=3" | jq -e '.visible.dataApi == true and .visible.sqlPath == true' >/dev/null \
  || fail "phase 3 diagram hid the Customer 360 API"

agent="$(curl -sf "$BASE/api/agent/customer?id=CA00000020")"
[[ "$(jq -r '.care.name' <<<"$agent")" == "$(jq -r '.care.name' <<<"$home")" ]] || fail "agent and app disagree on the name"
[[ "$(jq -r '.care.plan.name' <<<"$agent")" == "$(jq -r '.care.plan.name' <<<"$home")" ]] || fail "agent and app disagree on the plan"
[[ "$(jq -r '.source' <<<"$agent")" == "search" || "$(jq -r '.source' <<<"$agent")" == "customer360" ]] || fail "agent source"
agent_search="$(curl -sf --get "$BASE/api/agent/search" --data-urlencode "q=อัง")"
[[ "$(jq -r '.source' <<<"$agent_search")" == "search" ]] || fail "agent search did not use Atlas Search"
jq -e '[.customers[].accountId] | index("CA00000020") != null' <<<"$agent_search" >/dev/null \
  || fail "agent search missed อัง"
echo "ok: agent view matches the app for อัง"
[[ "$(jq -r '.tables.source' <<<"$read")" == "oracle" ]] || fail "side-by-side tables did not come from Oracle"
[[ "$(jq -r '.tables.rows.CP_ACCOUNT | length' <<<"$read")" -ge 3 ]] || fail "expected อัง's account tree"
[[ "$(jq -r '.tables.rows.CP_ASSET_INSTANCE | length' <<<"$read")" -ge 1 ]] || fail "expected อัง's lines"
[[ "$(jq -r '.joinSql' <<<"$read")" == *"cp_zipcode"* ]] || fail "join SQL missing"
echo "ok: Oracle tables beside the join"

addon="$(curl -sf -X POST -H "content-type: application/json" \
  -d '{"accountId":"CA00000020"}' "$BASE/api/customer360/addon")"
[[ "$(jq -r '.extensions.esim5g.productName' <<<"$addon")" == "eSIM 5G add-on" ]] || fail "addon was not stored"
seen="$(curl -sf "$BASE/api/customer360?id=CA00000020")"
[[ "$(jq -r '.customer.extensions.esim5g.productName' <<<"$seen")" == "eSIM 5G add-on" ]] || fail "addon not on the document"
[[ "$(jq -r '.tables.rows.CP_ACCOUNT | length' <<<"$seen")" -ge 3 ]] || fail "Oracle tables changed shape for an ODL field"
echo "ok: eSIM field added with no Oracle migration"

ORIGINAL_STATUS="$(asset_status)"
[[ -n "$ORIGINAL_STATUS" && "$ORIGINAL_STATUS" != "null" ]] || fail "probe asset $PROBE_ASSET not found"
TARGET="Suspend - Debt"
[[ "$ORIGINAL_STATUS" == "$TARGET" ]] && TARGET="Active"
curl -sf -X POST -H "content-type: application/json" \
  -d "{\"rowId\":\"$PROBE_ASSET\",\"status\":\"$TARGET\"}" \
  "$BASE/api/oracle/asset-status" | jq -e '.updated == 1' >/dev/null \
  || fail "Oracle did not update $PROBE_ASSET"
wait_for_status "$TARGET"
echo "ok: Oracle update of $PROBE_ASSET reached Customer 360 as $TARGET"
curl -sf -X POST -H "content-type: application/json" \
  -d "{\"rowId\":\"$PROBE_ASSET\",\"status\":\"$ORIGINAL_STATUS\"}" \
  "$BASE/api/oracle/asset-status" >/dev/null
wait_for_status "$ORIGINAL_STATUS"
ORIGINAL_STATUS=""
echo "ok: probe asset restored"

echo "== stage 2: MongoDB-first create and sync-back =="

status="$(code_of POST /customer-account/v3/customer/accounts \
  '{"activity":"Prospect","idCardNum":"1100400000014","firstName":"A","lastName":"B","houseNo":"1","zipcode":"10330"}')"
[[ "$status" == "422" ]] || fail "bad national ID returned $status"
expect 422 EB0048 "National ID checksum is not valid"

status="$(code_of POST /customer-account/v3/customer/accounts \
  '{"activity":"New","idCardNum":"1100400000013","firstName":"A","lastName":"B","houseNo":"1","zipcode":"10330"}')"
[[ "$status" == "400" ]] || fail "activity New returned $status"
expect 400 EX5007 "Activity New is not supported"

NID="$(python3 - <<'PY'
import random
body = "89" + "".join(str(random.randint(0, 9)) for _ in range(10))
total = sum(int(body[i]) * (13 - i) for i in range(12))
print(body + str((11 - (total % 11)) % 10))
PY
)"

status="$(code_of POST /customer-account/v3/customer/accounts \
  "{\"activity\":\"Prospect\",\"idCardNum\":\"$NID\",\"firstName\":\"A\",\"lastName\":\"B\",\"houseNo\":\"1\",\"zipcode\":\"99999\"}")"
[[ "$status" == "422" ]] || fail "unknown zip returned $status"
expect 422 EX0023 "Zipcode was not found"

status="$(code_of POST /customer-account/v3/customer/accounts \
  "{\"activity\":\"Prospect\",\"idCardNum\":\"$NID\",\"firstName\":\"ควัน\",\"lastName\":\"ทดสอบ\",\"houseNo\":\"1/1\",\"zipcode\":\"10330\"}")"
[[ "$status" == "200" ]] || fail "create returned $status $(cat "$WORK/body.json")"
account_no="$(jq -r '.accountNo' "$WORK/body.json")"
account_id="$(jq -r '.accountId' "$WORK/body.json")"
[[ "$account_no" =~ ^4269[0-9]{10}$ ]] || fail "account number $account_no is outside the ODL range"
[[ "$account_id" == OD* ]] || fail "account id $account_id"
echo "ok: created $account_no"

ready=""
for _ in $(seq 1 40); do
  curl -sf "$BASE/api/timeline?accountId=$account_id" >"$WORK/timeline.json"
  if jq -e '.mongoCommitted and .oracleWritten and .cdcCaptured and .outboxStatus == "DONE"' "$WORK/timeline.json" >/dev/null; then
    ready=yes
    break
  fi
  sleep 0.5
done
[[ -n "$ready" ]] || fail "timeline did not complete: $(cat "$WORK/timeline.json")"
jq -e --arg id "$account_id" '.oracleRows.account[0].ROW_ID == $id and .oracleRows.account[0].STATUS_CD == "Prospect"' "$WORK/timeline.json" >/dev/null \
  || fail "Oracle row missing for $account_id"
echo "ok: outbox merged and CDC captured $account_id"
require_search "ควัน" "ควัน" "search finds the CDC-synced customer"

echo "== peak night =="
load="$(curl -sf "$BASE/api/load" || echo '{"enabled":false}')"
if [[ "$(jq -r '.enabled // false' <<<"$load")" != "true" ]]; then
  echo "ok: lite mode, load generator skipped"
else
  curl -sf -X POST -H "content-type: application/json" \
    -d '{"running":true,"target":"oracle"}' "$BASE/api/load" >/dev/null
  oracle_ops=0
  for _ in $(seq 1 25); do
    oracle_ops="$(curl -sf "$BASE/api/load" | jq -r '.latest.oracleOps // 0')"
    [[ "${oracle_ops}" -gt 0 ]] && break
    sleep 0.4
  done
  [[ "${oracle_ops}" -gt 0 ]] || fail "Oracle spike produced no reads"
  curl -sf -X POST -H "content-type: application/json" \
    -d '{"running":true,"target":"odl"}' "$BASE/api/load" >/dev/null
  odl_ops=0
  oracle_after=1
  for _ in $(seq 1 25); do
    read -r odl_ops oracle_after < <(curl -sf "$BASE/api/load" | jq -r '"\(.latest.odlOps // 0) \(.latest.oracleOps // 0)"')
    [[ "${odl_ops}" -gt 0 && "${oracle_after}" -eq 0 ]] && break
    sleep 0.4
  done
  [[ "${odl_ops}" -gt 0 ]] || fail "ODL spike produced no reads"
  [[ "${oracle_after}" -eq 0 ]] || fail "Oracle was still serving ${oracle_after} reads/s after the switch"
  curl -sf -X POST -H "content-type: application/json" \
    -d '{"running":false,"target":"odl"}' "$BASE/api/load" >/dev/null
  echo "ok: spike moved from Oracle (${oracle_ops}/s) to the ODL (${odl_ops}/s)"
fi

status="$(code_of POST /customer-account/v3/customer/accounts \
  "{\"activity\":\"Prospect\",\"idCardNum\":\"$NID\",\"firstName\":\"ควัน\",\"lastName\":\"ทดสอบ\",\"houseNo\":\"1/1\",\"zipcode\":\"10330\"}")"
[[ "$status" == "422" ]] || fail "duplicate returned $status"
expect 422 EB0698 "Failed Qualification"

echo "== failure drills =="
# A previous run may have left mongo4 able to be elected. Correct that before the drill.
curl -sf -X POST "$BASE/api/scale/node" >"$WORK/scale.json" || fail "could not make mongo4 read-only $(cat "$WORK/scale.json" 2>/dev/null)"
[[ "$(jq -r '.votes' "$WORK/scale.json")" == "0" && "$(jq -r '.priority' "$WORK/scale.json")" == "0" ]] \
  || fail "mongo4 config before the election: $(cat "$WORK/scale.json")"
[[ "$(jq -r '.state' "$WORK/scale.json")" == "SECONDARY" ]] \
  || fail "mongo4 was $(jq -r '.state' "$WORK/scale.json") before the election"
curl -sf -X POST -H "content-type: application/json" -d '{"running":false,"target":"odl"}' "$BASE/api/load" >/dev/null || true
curl -sf -X POST "$BASE/api/drills/kill-primary" >/dev/null || fail "kill primary failed"
election=""
for _ in $(seq 1 50); do
  curl -sf "$BASE/api/drills" >"$WORK/drill.json"
  if [[ "$(jq -r '.mongo.phase' "$WORK/drill.json")" == "serving" ]]; then
    election="$(jq -r '.mongo.electionMs' "$WORK/drill.json")"
    break
  fi
  sleep 0.4
done
[[ "$election" =~ ^[0-9]+$ ]] || fail "primary election did not finish"
name="$(curl -sf --max-time 20 "$BASE/api/customer360?id=CA00000020" | jq -r '.customer.name')"
[[ "$name" == "อัง นาคินทร์" ]] || fail "Customer 360 missed อัง during failover"
curl -sf -X POST "$BASE/api/drills/restore-mongo" >/dev/null || fail "restore mongo failed"
lost="$(curl -sf "$BASE/api/drills" | jq -r '.orders.lost')"
[[ "$lost" == "0" ]] || fail "lost $lost after the primary drill"
echo "ok: primary election ${election}ms, lost ${lost}"
curl -sf "$BASE/api/architecture" >"$WORK/arch.json"
[[ "$(jq -r '.mongo.electionMs' "$WORK/arch.json")" == "$election" ]] || fail "architecture election was $(jq -r '.mongo.electionMs' "$WORK/arch.json")"
primary="$(jq -r '.mongo.primary' "$WORK/arch.json")"
[[ "$primary" == mongo1 || "$primary" == mongo2 || "$primary" == mongo3 ]] \
  || fail "election picked '$primary'; mongo4 must not become primary"
jq -e '.members[] | select(.id == "mongo4" and .votes == 0 and .priority == 0 and .readOnly == true and .primary == false)' "$WORK/arch.json" >/dev/null \
  || fail "mongo4 was eligible during the election: $(jq -c '.members' "$WORK/arch.json")"
jq -e --arg id "$primary" '.members[] | select(.id == $id and .primary == true)' "$WORK/arch.json" >/dev/null \
  || fail "architecture primary marker missing"
echo "ok: architecture primary $primary after election ${election}ms"
require_search "อัง" "อัง" "search after primary election"

curl -sf -X POST "$BASE/api/drills/kill-oracle" >/dev/null || fail "kill oracle failed"
sleep 1
name="$(curl -sf --max-time 20 "$BASE/api/customer360?id=CA00000020" | jq -r '.customer.name')"
[[ "$name" == "อัง นาคินทร์" ]] || fail "Customer 360 missed อัง while Oracle was down"
home_down="$(curl -sf --max-time 20 "$BASE/api/app/home?id=CA00000020")"
[[ "$(jq -r '.care.name' <<<"$home_down")" == "อัง นาคินทร์" ]] || fail "self-care home missed อัง while Oracle was down"
[[ "$(jq -r '.care.balanceThb' <<<"$home_down")" -ge 0 ]] || fail "balance missing while Oracle was down"
status="$(code_of POST /customer-account/v3/customer/accounts \
  "{\"activity\":\"Prospect\",\"idCardNum\":\"$(python3 - <<'PY'
import random
body = "89" + "".join(str(random.randint(0, 9)) for _ in range(10))
total = sum(int(body[i]) * (13 - i) for i in range(12))
print(body + str((11 - (total % 11)) % 10))
PY
)\",\"firstName\":\"คิว\",\"lastName\":\"รอ\",\"houseNo\":\"2/2\",\"zipcode\":\"10330\"}")"
[[ "$status" == "200" ]] || fail "create during Oracle outage returned $status $(cat "$WORK/body.json")"
queued="$(jq -r '.accountId' "$WORK/body.json")"
status="$(code_of POST /api/app/purchase '{"accountId":"CA00000020","sku":"addon-esim"}')"
[[ "$status" == "200" ]] || fail "add-on purchase during Oracle outage returned $status $(cat "$WORK/body.json")"
purchase_id="$(jq -r '.order.id' "$WORK/body.json")"
[[ "$purchase_id" == PO* ]] || fail "purchase id $purchase_id"
activating=""
for _ in $(seq 1 20); do
  curl -sf "$BASE/api/app/home?id=CA00000020" >"$WORK/home.json" || true
  curl -sf "$BASE/api/agent/customer?id=CA00000020" >"$WORK/agent.json" || true
  if jq -e --arg id "$purchase_id" '.care.orders[] | select(.id == $id and .status == "activating")' "$WORK/home.json" >/dev/null \
    && jq -e --arg id "$purchase_id" '.care.orders[] | select(.id == $id and .status == "activating")' "$WORK/agent.json" >/dev/null; then
    activating=yes
    break
  fi
  sleep 0.4
done
[[ -n "$activating" ]] || fail "add-on $purchase_id did not show activating on the app and the agent: $(cat "$WORK/home.json") $(cat "$WORK/agent.json")"
sleep 1
curl -sf "$BASE/api/drills" >"$WORK/drill.json"
[[ "$(jq -r '.orders.lost' "$WORK/drill.json")" == "0" ]] || fail "lost an order while Oracle was down"
[[ "$(jq -r '.orders.retrying' "$WORK/drill.json")" -ge 1 ]] || fail "outage order was not RETRYING"
echo "ok: Oracle down, $queued queued, $purchase_id activating, lost 0"
curl -sf "$BASE/api/architecture" >"$WORK/arch.json"
[[ "$(jq -r '.oracle.phase' "$WORK/arch.json")" == "down" ]] || fail "architecture still says Oracle is $(jq -r '.oracle.phase' "$WORK/arch.json")"
[[ "$(jq -r '.edges.writeback.tone' "$WORK/arch.json")" == "waiting" ]] || fail "architecture write-back was not waiting"
[[ "$(jq -r '.edges.writeback.retrying' "$WORK/arch.json")" -ge 1 ]] || fail "architecture did not count RETRYING"
[[ "$(jq -r '.orders.lost' "$WORK/arch.json")" == "0" ]] || fail "architecture lost $(jq -r '.orders.lost' "$WORK/arch.json")"
echo "ok: architecture shows Oracle down, write-back waiting, lost 0"
curl -sf -X POST "$BASE/api/drills/restore-oracle" >/dev/null || fail "restore oracle failed"
drained=""
for _ in $(seq 1 40); do
  curl -sf "$BASE/api/timeline?accountId=$queued" >"$WORK/timeline.json" || true
  if jq -e '.outboxStatus == "DONE"' "$WORK/timeline.json" >/dev/null; then
    drained=yes
    break
  fi
  sleep 3
done
[[ -n "$drained" ]] || fail "queued order did not drain: $(cat "$WORK/timeline.json")"
active=""
for _ in $(seq 1 40); do
  curl -sf "$BASE/api/app/home?id=CA00000020" >"$WORK/home.json" || true
  curl -sf "$BASE/api/agent/customer?id=CA00000020" >"$WORK/agent.json" || true
  if jq -e --arg id "$purchase_id" '.care.orders[] | select(.id == $id and .status == "active")' "$WORK/home.json" >/dev/null \
    && jq -e --arg id "$purchase_id" '.care.orders[] | select(.id == $id and .status == "active")' "$WORK/agent.json" >/dev/null; then
    active=yes
    break
  fi
  sleep 3
done
[[ -n "$active" ]] || fail "add-on $purchase_id did not become active: $(cat "$WORK/home.json")"
[[ "$(curl -sf "$BASE/api/drills" | jq -r '.orders.lost')" == "0" ]] || fail "lost an order after restore"
echo "ok: Oracle restored, $queued synced, $purchase_id active, lost 0"
drained_arch=""
for _ in $(seq 1 20); do
  curl -sf "$BASE/api/architecture" >"$WORK/arch.json" || true
  if [[ "$(jq -r '.oracle.phase' "$WORK/arch.json")" == "up" \
    && "$(jq -r '.edges.writeback.tone' "$WORK/arch.json")" == "synced" \
    && "$(jq -r '.edges.writeback.retrying' "$WORK/arch.json")" == "0" \
    && "$(jq -r '.orders.lost' "$WORK/arch.json")" == "0" ]]; then
    drained_arch=yes
    break
  fi
  sleep 1
done
[[ -n "$drained_arch" ]] || fail "architecture did not drain: $(cat "$WORK/arch.json")"
echo "ok: architecture write-back drained, lost 0"

echo "== add a node =="
curl -sf -X POST "$BASE/api/scale/node" >"$WORK/scale.json" || fail "add node failed $(cat "$WORK/scale.json" 2>/dev/null)"
[[ "$(jq -r '.state' "$WORK/scale.json")" == "SECONDARY" ]] \
  || fail "mongo4 is $(jq -r '.state' "$WORK/scale.json")"
[[ "$(jq -r '.votes' "$WORK/scale.json")" == "0" && "$(jq -r '.priority' "$WORK/scale.json")" == "0" ]] \
  || fail "mongo4 votes/priority: $(cat "$WORK/scale.json")"
echo "ok: $(jq -r '.host' "$WORK/scale.json") joined as read-only secondary, votes 0 priority 0"
conf="$(./scripts/demo.sh mongo 'const m = rs.conf().members.find((member) => member.host === "mongo4:27017"); print(m ? (m.votes + " " + m.priority) : "missing");')"
[[ "$conf" == *"0 0"* ]] || fail "rs.conf mongo4 is ${conf}"
echo "ok: rs.conf mongo4 votes 0 priority 0"
curl -sf "$BASE/api/architecture" >"$WORK/arch.json"
jq -e '.members[] | select(.id == "mongo4" and .votes == 0 and .priority == 0 and .readOnly == true and .state == "SECONDARY" and .primary == false)' "$WORK/arch.json" >/dev/null \
  || fail "architecture mongo4 is $(jq -c '.members' "$WORK/arch.json")"
echo "ok: architecture shows mongo4 read-only with no vote"
curl -sf -X POST -H "content-type: application/json" -d '{"running":false,"target":"odl"}' "$BASE/api/load" >/dev/null || true
curl -sf -X POST "$BASE/api/drills/kill-primary" >/dev/null || fail "kill primary after mongo4 failed"
fourth_election=""
for _ in $(seq 1 50); do
  curl -sf "$BASE/api/drills" >"$WORK/drill.json"
  if [[ "$(jq -r '.mongo.phase' "$WORK/drill.json")" == "serving" ]]; then
    fourth_election="$(jq -r '.mongo.electionMs' "$WORK/drill.json")"
    break
  fi
  sleep 0.4
done
[[ "$fourth_election" =~ ^[0-9]+$ ]] || fail "election after mongo4 did not finish"
curl -sf -X POST "$BASE/api/drills/restore-mongo" >/dev/null || fail "restore mongo after the fourth-node election failed"
sleep 1
curl -sf "$BASE/api/architecture" >"$WORK/arch.json"
fourth_primary="$(jq -r '.mongo.primary' "$WORK/arch.json")"
[[ "$fourth_primary" == mongo1 || "$fourth_primary" == mongo2 || "$fourth_primary" == mongo3 ]] \
  || fail "election after mongo4 picked '$fourth_primary'"
jq -e '.members[] | select(.id == "mongo4" and .primary == false and .votes == 0 and .priority == 0)' "$WORK/arch.json" >/dev/null \
  || fail "mongo4 changed role during the election: $(jq -c '.members' "$WORK/arch.json")"
echo "ok: election after mongo4 ${fourth_election}ms, primary ${fourth_primary}"
require_search "สมชาย" "สมชาย" "search after the fourth node joined"

echo "== offline =="
sudo -n iptables-legacy-save >"$WORK/iptables.rules"
sudo -n iptables-legacy -I OUTPUT 1 -o lo -j ACCEPT
sudo -n iptables-legacy -I OUTPUT 2 -d 172.16.0.0/12 -j ACCEPT
sudo -n iptables-legacy -I OUTPUT 3 -j REJECT
sudo -n iptables-legacy -I DOCKER-USER 1 -i br-+ ! -o br-+ -j REJECT
if curl -sf --max-time 5 https://example.com >/dev/null; then
  fail "host could still reach the internet"
fi
curl -sf --max-time 15 "$BASE/api/customer360?id=CA00000020" | jq -e '.customer.name == "อัง นาคินทร์"' >/dev/null \
  || fail "Customer 360 failed with egress blocked"
curl -sf --max-time 15 "$BASE/api/app/home?id=CA00000020" | jq -e '.care.name == "อัง นาคินทร์" and .source == "customer360"' >/dev/null \
  || fail "self-care home failed with egress blocked"
curl -sf --max-time 15 --get "$BASE/api/app/search" --data-urlencode "q=แพ็กเกจ" \
  | jq -e '.source == "search" and ([.results[] | select(.kind == "plan")] | length > 0)' >/dev/null \
  || fail "Thai plan search failed with egress blocked"
require_search "สมชาย" "สมชาย" "search with egress blocked"
echo "ok: egress blocked, Customer 360, the app, and search still served"
sudo -n iptables-legacy-restore <"$WORK/iptables.rules"
rm -f "$WORK/iptables.rules"

echo "smoke-test passed"
