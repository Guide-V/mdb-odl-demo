# Telco · Operational Data Layer demo (Oracle CustomerProfileDB + MongoDB)

A laptop demo of how MongoDB runs **alongside** a telco's legacy Oracle CRM estate as an Operational Data Layer (ODL). The room watches one customer, **อัง นาคินทร์**, use a self-care app while Oracle has a bad night. The phone is the left half of the screen. The right half is the machinery, titled "What's happening behind her phone".

The app is **MyTelco**, an invented brand. It is Thai by default, with an English toggle. Home, bill, add-ons, top-up, and plan search all read her Customer 360 document (plan search uses a small catalog collection and `lucene.thai`). A purchase commits to that document and the outbox together, then sync-back merges it into CustomerProfileDB. The call-centre tab looks her up with the same Thai search and shows the same document, live.

The Architecture tab tells the story in two phases, plus the lift on its own. Keys **1**, **2**, **3**, and **0** switch the picture. **1** is Lift-only, **2** is Phase 1, **3** is Phase 2, and **0** is Live, which is this laptop running phase 2.

| Picture | What moves | What stays |
|---|---|---|
| **Lift-only** | The critical app moves to Oracle 26ai on its normal Oracle/JDBC driver. No code changes. The only ask is that data access sits behind one layer the app owns. At peak, that same Oracle serves the spike. | Oracle is the only database. The 10–20 legacy apps still read the nightly batch file over FTP. |
| **Phase 1 · Lift + read-only ODL** | A parallel track. Log-based CDC (Debezium, Kafka, MongoDB) feeds a read-only Operational Data Layer beside the lifted app. The lifted app does not change. If this track slips, the 26ai go-live does not move. MyTelco reads switch over with a feature flag; the phase button is that flag. Reporting-style legacy apps, such as the billing report, move from the FTP file to a live read-only SQL query through the MongoDB SQL Interface (Enterprise Advanced, JDBC, MongoSQL SQL-92, schema from the SQL Schema Builder), when that app is ready. | The other legacy apps stay on the nightly file. Oracle stays the system of record. There is no outbox yet, so a purchase pauses instead of pretending to commit. |
| **Phase 2 · Y-loading** | Channels write to MongoDB first. An outbox syncs those writes back to Oracle. Legacy modules retire one at a time. The next one calls the versioned Customer 360 API, `GET /api/v1/customers/{id}`, with the key `odl-demo`. A call with no key gets 401. | Oracle stays the system of record. RAC and Data Guard still exist. The pain is cost, complexity, and time to scale. |

Everything runs in Docker Compose: Oracle AI Database 26ai Free (`container-registry.oracle.com/database/free:latest`, Release 23.26.4.0.0), Kafka (KRaft), Kafka Connect (Debezium + MongoDB connector), a 3-node MongoDB 8.3 Enterprise replica set (a fourth, read-only, non-voting node is added live) with community `mongot` for Search, and a small Node.js ODL service with a web UI. The SQL Interface billing read needs that Enterprise server, the SQL Schema Builder, and the MongoDB JDBC driver.

Name search is MongoDB Search on that `mongot`, with the `lucene.thai` analyzer. Sharding is not running here. Widening the replica set spreads reads. Splitting the data is still the Atlas story, and the screen says so.

> **Data:** fully synthetic. Tables model a generic legacy customer-profile database (accounts, addresses, account–address links, zipcodes, billing profiles, asset instances), trimmed to the columns the demo uses. No customer data is included.

---

## Architecture

The replica set has three voting members, mongo1, mongo2, and mongo3. mongo4, when the presenter adds it, is **read-only, no vote** (`votes: 0`, `priority: 0`). It adds read capacity and cannot be elected.

```
Lift-only. Oracle is the only database.
  MyTelco and the call centre  --Oracle/JDBC-->  Oracle 26ai
  Oracle export --> FTP nightly file --> 10-20 legacy apps

Phase 1  lift plus a read-only ODL. The lifted app is unchanged.
  Oracle --LogMiner--> Debezium --> Kafka --> telco_raw --> projector --> customer360
  MyTelco, call centre, Thai search  -->  customer360
  billing report  --SQL Interface (Enterprise Advanced, JDBC, read-only)-->  customer360
  the other legacy apps stay on the FTP nightly file
  mongo1 mongo2 mongo3 vote.  mongo4 is read-only, no vote.
  purchases pause: there is no outbox yet.

Phase 2  Y-loading. Oracle stays the system of record.
  channels write customer360 + outbox in one transaction
  outbox --> sync-back MERGE --> Oracle
  legacy case tool  --GET /api/v1/customers/{id}  key odl-demo-->  ODL API :3000
  the SQL Interface read and the FTP file remain for apps that have not moved
  legacy modules retire one at a time
```

The machinery behind phase 1 and phase 2:

```
 ┌────────────┐  LogMiner  ┌──────────┐  telco.CPDB.* ┌──────────────┐   1:1 rows   ┌────────────┐ change   ┌─────────────┐
 │ Oracle CPDB│──────────▶│ Debezium │──────────────▶│ Kafka        │────────────▶│ telco_raw  │────────▶│ projector   │
 │ (FREEPDB1) │           │ source   │               │ Mongo sink   │  (landing)  │ 6 colls    │ streams │ → customer360│
 └────────────┘           └──────────┘               └──────────────┘             └────────────┘         └──────┬──────┘
       ▲                                                                                                          │
       │ MERGE (idempotent, one Oracle txn)                                                                       ▼
 ┌─────┴──────┐  outbox change stream  ┌────────────────────────────┐   one MongoDB transaction   ┌──────────────────────────┐
 │ sync-back  │◀──────────────────────│ telco_odl.outbox           │◀────────────────────────────│ ODL API  :3000            │
 │ worker     │  retry + backoff       │ telco_odl.customer360      │                             │ GET  Customer 360 / search│
 └────────────┘                        └────────────────────────────┘                             │ GET  /api/v1/customers    │
                                                                                                  │ POST /customer-account/v3 │
                                                                                                  └──────────────────────────┘
```

* **Landing zone (`telco_raw`)** – one collection per CustomerProfileDB table, kept 1:1 with Oracle by the MongoDB Kafka sink (`RdbmsHandler` applies Debezium inserts, updates and deletes).
* **Curated ODL (`telco_odl.customer360`)** – one document per Customer Account. It embeds the address and zipcode, the billing accounts with their billing profile and address, the service accounts, and every subscription (asset instance). Indexed on mobile numbers, national ID, CA number and BA number. It also has a Thai-analyzer search index for name search. Purchases and the eSIM field live under `extensions`, which the projector keeps when CDC rebuilds the document. The self-care home (plan, remaining data and minutes, bill, balance, lines) is derived from that document on read.
* **Catalog (`telco_odl.catalog`)** – a handful of plans, add-ons, top-ups, and the promo. Search is `$search` with `lucene.thai`. No vector index and no external API.
* **Projector** – batches change events (200 ms), resolves each one to its Customer Account (for example address → account-address link → account → CA), then rebuilds the affected documents with 7 bulk reads. It saves its resume token and does a full catch-up rebuild on a cold start.
* **Write path** – validates the request with the legacy phase-1 and phase-2 rules (subset), then looks up the zipcode **from the ODL**. It allocates a legacy-format account number (`4 + YY + 11-digit seq`, from a counter starting at 90 000 000 000 so it cannot collide with the Oracle sequence). Finally, it writes `customer360` + `outbox` in one transaction.
* **Sync-back** – claims outbox events with a lease and `MERGE`s `CP_ADDRESS`, `CP_ACCOUNT` and `CP_ACCNT_ADDR` (the legacy `createAccount` service write order) in one Oracle transaction. It retries with exponential backoff.

The **same** `buildCustomer360()` builds documents for both paths, so a customer created in the ODL has exactly the same shape once Oracle echoes it back (unit-tested).

---

## Quick start

**Prerequisites:** Docker Desktop (or Docker Engine + Compose v2) on a **16 GB RAM** laptop. Give Docker about 10 GB. The compose file sets a memory limit on every container (Oracle 4 GB, each MongoDB node 768 MB, so one `mongosh` can run beside `mongod`). ~12 GB free disk. `curl` and `jq` for the smoke test. A JDK 17 or newer (`javac`) is needed the first time, to compile the SQL billing query. Works on Intel/AMD and Apple Silicon (the images are multi-arch). On Apple Silicon, `make up-local` pulls the native arm64 Oracle image.

```bash
make up-local                 # check the machine, start the stack, wait until a demo can begin
LITE=1 make up-local          # same stack without the promo-night load generator
make status
make smoke
make down                     # stop, keep the data
make reset                    # stop and delete the data volumes
```

`make` is the short way. It calls `./scripts/demo.sh`. The first `up` downloads the MongoDB JDBC driver into `odl/sql/mongodb-jdbc-4.0.3-all.jar` and the SQL Schema Builder for this machine into `cache/sql/mongodb-schema-manager`, then generates the `customer360` SQL schema if it is missing. Later runs reuse those files.

`./scripts/demo.sh sql` opens SQL*Plus as CPDB. That is Oracle. The MongoDB SQL read and the Customer 360 API are HTTP calls on port 3000. There is no `demo.sh` subcommand for them.

```bash
curl -s "http://localhost:3000/api/legacy/billing?phase=lift"
curl -s "http://localhost:3000/api/legacy/billing?phase=1"
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/v1/customers/CA00000020
curl -s -H "x-api-key: odl-demo" http://localhost:3000/api/v1/customers/CA00000020
./scripts/demo.sh sql "SELECT COUNT(*) FROM cp_account;"
```

The same start, written out:

```bash
cp .env.example .env          # optional: change SEED_ACCOUNTS (default 20 000 customers ≈ 180k Oracle rows)
./scripts/demo.sh up          # build, start, wait for seed + CDC snapshot + projection
./scripts/demo.sh up --lite   # same stack without the promo-night load generator
./scripts/smoke-test.sh       # reads, purchases, both drills, the fourth node, and an offline read
```

* Demo UI → http://localhost:3000 (อัง's phone on the left, the machinery on the right; **Her phone** or **Behind the phone** fills the screen)
* Kafka UI (topics, connectors, messages) → http://localhost:8080
* MongoDB → `mongodb://admin:admin@localhost:27017/?authSource=admin` (Compass works against whichever node is published; that is `mongo1`)
* Oracle → `CPDB/cpdb@//localhost:1521/FREEPDB1` (SQL Developer / DBeaver), or `./scripts/demo.sh sql`

**The first start takes about 10–15 minutes**: Oracle initialises, LogMiner is enabled, the seed runs, then Debezium takes its snapshot. **Run it the day before** and leave the volumes in place. Restarts after that take about 1 minute. `./scripts/demo.sh reset` wipes everything.

**Offline at the customer site:** you only need internet for the first `up` (image pulls, the JDBC driver, the SQL Schema Builder, and npm and Maven jars in the Connect image build). After that the stack and the UI need no network (the UI has no CDN dependencies).

---

## Run of show (≈ 15 min)

The click-by-click script is `docs/demo-script.md`. The room watches อัง's phone. The right-hand panel shows why that experience held.

**0 · Set the scene.** The legacy CRM runs on Oracle. RAC and Data Guard can scale it and fail it over. The pain is the cost, the specialist time, and how long that takes before a promo night. MyTelco is the new channel. CustomerProfileDB stays the system of record.

**1 · Her morning.** Home shows the plan, data and minutes left, the bill, and her lines, all from one Customer 360 read. Open the bill, the balance, and search `แพ็กเกจ` (`lucene.thai` on the catalog).

**2 · Call centre.** Search `อัง`. The card is the same document as the phone. A later purchase shows up on both without a reload.

**3 · Lift-only, then two phases.** Open **Architecture**. Key **1** is Lift-only, **2** is Phase 1, **3** is Phase 2, **0** is Live.

Lift-only: her tap is the Oracle join, and the spike heats that same database. The legacy billing report reads last night's file from FTP. On a measured run that join was **132 ms** while Oracle was at **96.5% CPU**. RAC would absorb a night like this. It would not be ready by Friday.

Phase 1 is a non-blocking parallel track. CDC feeds MongoDB beside the lifted app, and that app does not change. If the ODL slips, the 26ai go-live does not move. MyTelco reads switch over with a feature flag; the phase button is that flag. The billing report runs `SELECT name, accountId, accountNo, status FROM customer360 WHERE accountId = 'CA00000020'` through the MongoDB SQL Interface and finds **อัง นาคินทร์**. On that run the query took **328 ms**, most of it starting a JVM, and the data age was about **5 minutes**, which is the last CDC batch. The other legacy apps stay on the file. Her phone read on the ODL was **10 ms**. MongoDB supports this SQL Interface for Tableau and Power BI. Treat it as the path for reporting-style legacy apps, when that app is ready. The old BI Connector reached end of life in September 2026. This demo does not use it.

**Oracle maintenance window**, in phase 1. Oracle goes down for an upgrade or a cutover. MyTelco home, bill, balance, and lines stay up, and so do the call centre and Thai search, because they read MongoDB. A purchase pauses, on screen, because this phase has no outbox yet. Do the same kill in Lift-only and the phone says it cannot reach the database. The caption says that at a real cutover, CDC is re-pointed to the new 26ai.

**Oracle capacity freed**, on Peak night. Run the spike on Oracle, then on the ODL. The card subtracts the two Oracle CPU readings from this run. It does not project a saving.

Phase 2: Y-loading. The outbox syncs writes back to Oracle. Legacy modules retire one at a time. The legacy case tool calls `GET /api/v1/customers/CA00000020` with the key `odl-demo`. A call with no key gets 401. The election among the three voters took **4.1 s**. Lost stayed **0**. The fourth member is read-only, with no vote. AMP, below, is this write path only.

**4 · Kill primary.** The election timer is on the right. Her phone keeps the last screen, with at most a brief retry, and no error page. Restore the node when the room has seen the new primary.

**5 · Kill Oracle.** Her balance is still there. She buys the eSIM add-on. The chip says activating (`RETRYING` in the outbox). Lost stays 0. Restore Oracle. The chip flips to active with no reload. The call-centre card matches.

**6 · A tile with no release.** **Add eSIM / 5G add-on** on the document. A new tile appears on her phone. Oracle's tables do not change shape.

**7 · Add a node.** On peak night, add a fourth MongoDB node as a read-only member with no vote (`votes: 0`, `priority: 0`). The voters stay three, an odd number, so the node adds read capacity and an election cannot choose it. Say that this is not sharding. She claims the promo again and is still fast.

**8 · The path from here.** Phase 1 is the parallel read track. Phase 2 is writes through the ODL, then retire one legacy module at a time. A second region is Data Guard or GoldenGate on one side and another replica set or Atlas global clusters on the other. This laptop is one region. The slide outline that matches this screen is `docs/closing-outline.md`.

A four-week proof of value, if the room wants a next step. Weeks 1–2: CDC on the CPDB tables into `customer360` in staging. Week 3: replay a promo-night read load and measure the Oracle CPU the card calls capacity freed. Week 4: rehearse a maintenance window with MyTelco, the call centre, and one billing report on the SQL Interface. The decision-gate thresholds are agreed with the customer up front. This page does not invent them.

The Create Account form, the legacy error contract (`422 EB0048`, `422 EB0698`, `EX0023`, `400 EX5007`), and the Oracle status update are still on the right, for an architect who wants the phase 2 write path up close. They are not the story the room came to see. Timings are real and measured on a laptop with synthetic data. The difference that holds at scale is the shape of the work.

---

## How this maps to an AMP modernisation

* **Endpoint and contract**: route, `{accountNo, accountId}` response, `{message, errorDetails:[{id, statement}]}` errors, 400/422 split, account-number format, and status-by-activity (*Prospect* → `Prospect`). All of these follow the AMP comparison report for Create Customer Account v3.
* **Scope is deliberately small**: the demo implements a subset of the ~175-field request and of the validation rules. It writes the CustomerProfileDB address, account and account–address link, which matches what the AMP-generated version writes today. The error codes come from the report. The statement texts are demo wording, because the real error-message catalogue was not available.
* **Plugging in the AMP-generated service**: AMP is the phase 2 write path, not the read-only track. The AMP-modernised service (NestJS + MongoDB) already writes account / address collections to MongoDB. To run it in this topology instead of `src/api.js`, give it the outbox write (one `insertOne` in the same transaction as its CustomerProfileDB writes, with the payload `{rows: {CP_ADDRESS:[…], CP_ACCOUNT:[…], CP_ACCNT_ADDR:[…]}}`). `syncback.js` then handles the rest unchanged.

---

## What is simplified (be upfront with the customer)

| Area | Demo | Production direction |
|---|---|---|
| MongoDB | 3-node MongoDB 8.3 Enterprise replica set (`mongodb/mongodb-enterprise-server:8.3.18-ubuntu2204`, dev/eval), plus a fourth read-only non-voting node added live, and one `mongot` (`mongodb/mongodb-community-search`) for Search with `lucene.thai`. The billing report uses the MongoDB SQL Interface JDBC driver, which needs Enterprise and a schema from the SQL Schema Builder | Atlas when you want a managed SQL Interface, sharding, or global clusters |
| Kafka | Single KRaft broker + Kafka Connect | The customer's existing Kafka platform; RF=3; schema registry (Avro/Protobuf) |
| CDC | Debezium LogMiner, `online_catalog` strategy | Debezium LogMiner/XStream, or Oracle GoldenGate if already licensed; size redo/archive log retention for snapshot and catch-up |
| Projection | Node.js change-stream worker | The same pattern, or Atlas Stream Processing / Kafka Streams; add DLQ, metrics and alerts |
| Write-back | Outbox → MERGE. Create Account writes address, account, and the link. An add-on purchase writes a `CP_ASSET_INSTANCE` row. A top-up touches the existing line. | Per-endpoint ownership rules (which system owns which field), conflict detection on `MODIFICATION_NUM`, sequencing per aggregate |
| Data | 6 CustomerProfileDB tables, ~30 columns each, synthetic | Full CustomerProfileDB and adjacent-schema scope from the AMP discovery; data-quality checks |
| Security | Plain passwords in `.env`, no TLS | Vault/Secrets, TLS everywhere, least-privilege CDC user, field-level encryption for PII (ID card, mobile) |

Benchmark numbers from this laptop stack **are not** a performance claim.

---

## Repository layout

```
Makefile                    make up-local, down, reset, status, smoke
docker-compose.yml          whole stack
.env.example                passwords, seed size, image tags
oracle/init/                LogMiner + c##dbzuser, CustomerProfileDB (CPDB) schema + synthetic seed (runs on first start)
connect/Dockerfile          Debezium Connect + Oracle JDBC + MongoDB Kafka connector
connectors/*.json           Debezium Oracle source, MongoDB sink (registered by odl-init)
odl/src/model.js            CustomerProfileDB rows → Customer 360 (shared by both paths)
odl/src/validate.js         Create Account v3 validation + CustomerProfileDB row composition
odl/src/legacysql.js           Oracle MERGE / legacy join / legacy update SQL
odl/src/projector.js        Stage 1: change streams → customer360
odl/src/api.js              ODL API + demo UI
odl/src/syncback.js         Stage 2: outbox → Oracle
odl/src/init.js             collections, indexes, search index, connector registration
odl/src/care.js            self-care view of one Customer 360 document, plus the catalog
odl/src/purchase.js         add-on and top-up orders committed with the outbox
odl/public/                 presenter UI: MyTelco on the left, machinery on the right
odl/test/                   unit tests (node --test)
scripts/demo.sh             up [--lite] | check | pull-oracle | ready | demo-clean | down | status | oracle-down | oracle-up | sql | mongo | logs | reset
scripts/smoke-test.sh       both stages, the app's reads and purchases, both drills, the fourth node, and an offline read
docs/demo-script.md         presenter script for the split screen, told through อัง
docs/closing-outline.md     slide outline that matches the in-app closing screen
```

Unit tests (no Docker needed): `cd odl && npm install && npm test`. They cover the Customer 360 builder, the self-care view, purchase rows, grouping, account numbers, Thai ID checksum, both validation phases, write/CDC shape equivalence, and DDL ↔ MERGE column consistency.

---

## Troubleshooting

* **`odl-init` keeps restarting**: it waits for Kafka Connect to load both plugins. Run `docker compose logs connect`. If the Maven downloads failed during the build (proxy?), rebuild with `docker compose build --no-cache connect`.
* **Source connector FAILED with ORA-01031 / ORA-01435**: the LogMiner init script didn't finish. Check `docker compose logs oracle | grep telco-odl`. If it failed halfway, run `./scripts/demo.sh reset`.
* **Customer 360 count stuck at 0**: in Kafka UI, check that the topics `telco.CPDB.*` have messages. Then check `docker compose logs projector`.
* **Oracle won't start on Apple Silicon**: `container-registry.oracle.com/database/free:latest` (override with `ORACLE_IMAGE`) is the official multi-arch Oracle AI Database 26ai Free image. Pull the native arm64 build (`docker pull --platform linux/arm64 "$ORACLE_IMAGE"`) and leave Rosetta emulation off. The listener is `localhost:1521`, the PDB service is `FREEPDB1`, and the CDB service is `FREE`. Init scripts are mounted at `/opt/oracle/scripts/setup` (from-scratch create) and `/opt/oracle/scripts/startup`. This image is prebuilt, so the first boot extracts the database and the startup hook enables LogMiner and loads the seed. After that the scripts no-op.
* **Debezium and Oracle AI Database 26ai**: 26ai is the 23.26 release update (the version banner contains both `26ai` and `23.26`). Debezium 3.5 and later is runtime-compatible on LogMiner, including the JDBC metadata fix for the changed banner. Use Debezium 3.6 or newer and an Oracle JDBC driver from the 23.26 line. Do not capture 26ai-only types (BOOLEAN, vector, property graphs); this schema does not use them. XStream is not the tested path on 26ai.
* **Name search fails for a few seconds after Kill primary**: `mongot` follows the replica set. It should answer again within a few seconds of the new primary. The smoke test measures that gap. The index is `lucene.thai` on `customer360.name`.
