# Telco · Operational Data Layer demo (Oracle CustomerProfileDB + MongoDB)

At 8 PM a telco launches a promotion. Can it serve the extra traffic without slowing the CRM? Follow **อัง นาคินทร์** on the left, then open **Capacity** on the right. Compare Oracle 26ai and MongoDB serving the same customers while Oracle continues handling legacy reads.

### Run the comparison
Start with `make up-local` on a fresh installation (prerequisites below). If the stack is already up and uses the source bind mounts, run `docker compose restart api projector` and reload the page. There is no need to reset volumes.

1. Open [Capacity](http://localhost:3000) and select **Profile and all lines**. **Run both paths** checks the first 100 seeded IDs against live Oracle SQL, then runs two 10-second HTTP windows. One path serves the digital traffic at a time. The legacy lane stays on Oracle at five reads per second. No phone switch is changed.
2. Compare successful reads/s, digital p95 and p99, legacy p95, container CPU, errors and dropped starts. Repeat in reverse order (automatic on the next click). **CSV** exports all windows on this page. These are browser timings on a shared machine, not engine benchmarks.
3. Compare a single account lookup, the full line profile, and 5G roaming eligibility (active customer, active 5G line, no active ASEAN roaming). **Profile + billing + loyalty** uses local synthetic feeds. Oracle paths compose them at request time. MongoDB embeds them at projection time. On pre-existing volumes run `make prepare-campaign` to backfill the fixtures.
4. Optional: `make prepare-oracle` adds a read-only JSON Relational Duality view and refreshes a keyed JSON snapshot in CPDB. Duality reads current rows. The snapshot is not maintained automatically. Refresh it after source changes. The preparation time, CDC work and extra storage are outside the read timer. None of these commands drops tables.
5. Choose **Secondary reads**, run once, add a node if absent, then repeat. The counts come from the actual selected servers. Secondary reads can lag. The phone still uses the primary. For distributed reads **and writes**, use the [isolated sharding lab](lab/sharding/README.md).

For a repeatable run, use `make benchmark` with Node 22.13+ and Docker. `PREFLIGHT_ONLY=1 make benchmark` checks a sample without starting k6. See [workloads and CSV columns](bench/README.md). Set `SEED_ACCOUNTS` and `ODL_PORT` in the shell if they differ from the defaults. The benchmark does not read `.env`.

**Data profiles.** First startup defaults to `SEED_PROFILE=laptop` and `SEED_ACCOUNTS=20000`. For a new volume, `SEED_PROFILE=mixed SEED_ACCOUNTS=100000 make up-local` models 55% individual, 30% family, 12% converged and 3% SME accounts per 100. These are synthetic assumptions. The generator accepts 20 to 1,000,000; the browser comparison needs at least 100. Plan storage, memory and snapshot time separately for larger runs. Existing volumes are not reseeded by changing `.env`.

**Scope.** [Oracle 26ai Free](https://www.oracle.com/database/free/faq/) limits foreground processing to two CPUs, RAM to 2 GB and user data to 12 GB. Docker CPU share is relative to container-allowed cores, not saturation of that edition. The laptop uses one Oracle instance, MongoDB Enterprise and a shared host. It does not benchmark RAC, Active Data Guard, production HA or cost. The [decision log](spec.md) sets out what the results mean.

The app is **MyTelco**, an invented brand. It is Thai by default, with an English toggle. Home, bill, add-ons, top-up, and plan search all read her Customer 360 document (plan search uses a small catalog collection and `lucene.thai`). A purchase commits to that document and the outbox together, then sync-back merges it into CustomerProfileDB. The call-centre tab looks her up with the same Thai search and shows the same document, live.

The Architecture tab tells the story in three phases. Keys **1**, **2**, **3**, and **0** switch the picture. **0** is Live, which is this laptop running phase 3.

| Phase | What moves | What stays |
|---|---|---|
| **1 · Lift and shift, ODL alongside** | The hypothetical lifted app keeps JDBC. The demo channels use pooled node-oracledb or the MongoDB driver. Flip either profile path independently. | Legacy reports still read the nightly batch file over FTP. Purchases pause. |
| **2 · Move read paths when ready** | The channels read the ODL. A reporting-style app, such as the billing report, moves from the FTP file to a read-only SQL query through the MongoDB SQL Interface (Enterprise Advanced, JDBC, MongoSQL SQL-92, schema from the SQL Schema Builder), when that app is ready. | The other legacy apps stay on the nightly file. The lifted app does not change. Oracle stays the system of record. |
| **3 · Y-loading** | Channels write to MongoDB first. An outbox syncs those writes back to Oracle. Legacy modules retire one at a time. The next one calls the versioned Customer 360 API, `GET /api/v1/customers/{id}`, with the key `odl-demo`. A call with no key gets 401. | Oracle stays the system of record. RAC and Data Guard still exist. The pain is cost, complexity, and time to scale. |

Everything runs in Docker Compose: Oracle AI Database 26ai Free (`container-registry.oracle.com/database/free:latest`, Release 23.26.4.0.0), Kafka (KRaft), Kafka Connect (Debezium + MongoDB connector), a 3-node MongoDB 8.3 Enterprise replica set (a fourth, read-only, non-voting node is added live) with community `mongot` for Search, and a small Node.js ODL service with a web UI. The SQL Interface billing read needs that Enterprise server, the SQL Schema Builder, and the MongoDB JDBC driver.

Name search is MongoDB Search on `mongot` with the `lucene.thai` analyzer. The main stack is not sharded. Adding a secondary only helps reads routed to it.

> **Data:** fully synthetic. Tables model a generic legacy customer-profile database (accounts, addresses, account–address links, zipcodes, billing profiles, asset instances), trimmed to the columns the demo uses. No customer data is included.

---

## Architecture

The replica set has three voting members, mongo1, mongo2, and mongo3. mongo4, when the presenter adds it, is **read-only, no vote** (`votes: 0`, `priority: 0`). It adds read capacity and cannot be elected.

```
Phase 1  lift and shift, ODL alongside. Reads stay on Oracle until a channel is flipped.
  MyTelco and the call centre  --node-oracledb-->  Oracle 26ai
  Oracle --LogMiner--> Debezium --> Kafka --> telco_raw --> projector --> customer360
  customer360 is filled. Nothing reads it until a switch moves.
  Oracle export --> FTP nightly file --> 10-20 legacy apps

Phase 2  move read paths when a channel is ready.
  MyTelco, call centre, Thai search  -->  customer360
  billing report  --SQL Interface (Enterprise Advanced, JDBC, read-only)-->  customer360
  the other legacy apps stay on the FTP nightly file
  the lifted app is unchanged
  mongo1 mongo2 mongo3 vote.  mongo4 is read-only, no vote.

Phase 3  Y-loading. Oracle stays the system of record.
  channels write customer360 + outbox in one transaction
  outbox --> sync-back MERGE --> Oracle
  legacy case tool  --GET /api/v1/customers/{id}  key odl-demo-->  ODL API :3000
  the SQL Interface read and the FTP file remain for apps that have not moved
  legacy modules retire one at a time
```

The machinery behind phase 2 and phase 3:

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
* **Projector** – batches change events (200 ms), resolves each one to its Customer Account, and rebuilds CRM fields with six bulk reads. It sets only the fields it owns, preserving concurrent channel purchases. It saves its resume token and does a full catch-up rebuild on a cold start.
* **Write path** – validates the request with the legacy phase-1 and phase-2 rules (subset), then looks up the zipcode **from the ODL**. It allocates a legacy-format account number (`4 + YY + 11-digit seq`, from a counter starting at 90 000 000 000 so it cannot collide with the Oracle sequence). Finally, it writes `customer360` + `outbox` in one transaction.
* **Sync-back** – claims outbox events with a lease and `MERGE`s `CP_ADDRESS`, `CP_ACCOUNT` and `CP_ACCNT_ADDR` (the legacy `createAccount` service write order) in one Oracle transaction. It retries with exponential backoff.

The **same** `buildCustomer360()` builds documents for both paths, so a customer created in the ODL has exactly the same shape once Oracle echoes it back (unit-tested).

---

## Quick start

**Prerequisites:** Docker Desktop (or Docker Engine + Compose v2) on a **16 GB RAM** laptop. Give Docker about 10 GB. The compose file sets a memory limit on every container (Oracle 4 GB, each MongoDB node 768 MB, so one `mongosh` can run beside `mongod`). ~12 GB free disk. `curl` and `jq` for the smoke test. A JDK 17 or newer (`javac`) is needed the first time, to compile the SQL billing query. Works on Intel/AMD and Apple Silicon (the images are multi-arch). On Apple Silicon, `make up-local` pulls the native arm64 Oracle image.

```bash
make up-local                 # check the machine, start the stack, wait until a demo can begin
LITE=1 make up-local          # same stack. The flag is accepted so older notes still work
make status
make smoke
make down                     # stop, keep the data
make reset                    # stop and delete the data volumes
```

`make` is the short way. It calls `./scripts/demo.sh`. The first `up` downloads the MongoDB JDBC driver into `odl/sql/mongodb-jdbc-4.0.3-all.jar` and the SQL Schema Builder for this machine into `cache/sql/mongodb-schema-manager`, then generates the `customer360` SQL schema if it is missing. Later runs reuse those files.

`./scripts/demo.sh sql` opens SQL*Plus as CPDB. That is Oracle. The MongoDB SQL read and the Customer 360 API are HTTP calls on port 3000. There is no `demo.sh` subcommand for them.

```bash
curl -s "http://localhost:3000/api/legacy/billing?phase=1"
curl -s "http://localhost:3000/api/legacy/billing?phase=2"
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/v1/customers/CA00000020
curl -s -H "x-api-key: odl-demo" http://localhost:3000/api/v1/customers/CA00000020
./scripts/demo.sh sql "SELECT COUNT(*) FROM cp_account;"
```

The same start, written out:

```bash
cp .env.example .env          # optional: change SEED_ACCOUNTS (default 20 000 customers ≈ 180k Oracle rows)
./scripts/demo.sh up          # build, start, wait for seed + CDC snapshot + projection
./scripts/demo.sh up --lite   # same stack. The flag is accepted so older notes still work
./scripts/smoke-test.sh       # reads, purchases, both drills, the fourth node, and an offline read
```

* Demo UI → http://localhost:3000 (อัง's phone on the left, the machinery on the right; **Her phone** or **Behind the phone** fills the screen)
* Kafka UI (topics, connectors, messages) → http://localhost:8080
* MongoDB → `mongodb://admin:admin@localhost:27017/?authSource=admin` (Compass works against whichever node is published; that is `mongo1`)
* Oracle → `CPDB/cpdb@//localhost:1521/FREEPDB1` (SQL Developer / DBeaver), or `./scripts/demo.sh sql`

**The first start takes about 10–15 minutes**: Oracle initialises, LogMiner is enabled, the seed runs, then Debezium takes its snapshot. **Run it the day before** and leave the volumes in place. Restarts after that take about 1 minute. `./scripts/demo.sh reset` wipes everything.

**Offline at the customer site:** you only need internet for the first `up` (image pulls, the JDBC driver, the SQL Schema Builder, and npm and Maven jars in the Connect image build). After that the stack and the UI need no network (the UI has no CDN dependencies).

---

## Guide mode

Guide mode is for the person presenting. It is off until they turn it on, so the screen the customer sees is unchanged.

Turn it on with the **Guide** button, the **G** key, or by opening the UI as `http://localhost:3000/?guide=1`. **Esc** hides it. **→** and **←**, or Next and Back, move through the steps. **R** starts again at her morning.

The step list is `odl/public/guide-steps.js`. Each step names the control to use, one line to say, and, for a command that runs outside the browser, the exact command:

* `./scripts/demo.sh oracle-down` and `./scripts/demo.sh oracle-up` are the Oracle maintenance window.
* `make kill-primary` stops the current MongoDB primary.
* `make add-node` adds mongo4, read-only, with no vote.

A step moves on when that control is used, or when the screen changes because the command finished. The coach card stays off the highlighted control and off the numbers on the page. Oracle stays the system of record. CPU on the talk track is the 0–100 share.

---

## Run of show (≈ 15 min)

The click-by-click script is `docs/demo-script.md`. The room watches อัง's phone. The right-hand panel shows why that experience held.

**0 · Set the scene.** The legacy CRM runs on Oracle. RAC and Data Guard can scale it and fail it over. The pain is the cost, the specialist time, and how long that takes before the next campaign. MyTelco is the new channel. CustomerProfileDB stays the system of record.

**1 · Her morning.** Home shows the plan, data and minutes left, the bill, and her lines, all from one Customer 360 read. Open the bill, the balance, and search `แพ็กเกจ` (`lucene.thai` on the catalog).

**2 · Call centre.** Search `อัง`. The card is the same document as the phone. A later purchase shows up on both without a reload.

**3 · The three phases.** Open **Architecture**. Keys 1, 2, 3, and 0 (Live).

Phase 1: the lifted app stays on Oracle. CDC fills the ODL. MyTelco and the call centre each have a switch. Flip one profile path to MongoDB, then flip it back. The legacy billing report stays on last night's file. Use Capacity for comparable HTTP measurements, not the individual promo tap.

**Oracle maintenance window**, in phase 1. With the switch on Oracle, MyTelco shows it cannot reach the database. Flip MyTelco to MongoDB. Home, the bill, the balance, the lines, the call centre, and Thai search stay up. A purchase pauses, because this phase has no outbox yet. Flip the switch back. The caption says that at a real cutover, CDC is re-pointed to the new 26ai.

**CDC impact on Oracle**, on Capacity. The button measures two windows: CDC running, then CDC paused. It records Oracle CPU on the 0–100 scale, redo generated per minute, and one run of the lifted app's join. The card shows both readings and the difference. The proof of value has to put those next to limits the customer sets. The card does not project.

**Oracle CPU** is the other card on that panel. It is the live share of the cores this container may use. 100 is all of them. It is not a repeat of the CDC card.

Phase 2: the channels read the ODL. The billing report runs `SELECT name, accountId, accountNo, status FROM customer360 WHERE accountId = 'CA00000020'` through the MongoDB SQL Interface. The other legacy apps stay on the file. The lifted app does not change. MongoDB supports this SQL Interface for Tableau and Power BI. Treat it as the path for a reporting-style app, when that app is ready. The old BI Connector reached end of life in September 2026. This demo does not use it.

Phase 3: Y-loading. The outbox syncs writes back to Oracle. Legacy modules retire one at a time. The legacy case tool calls `GET /api/v1/customers/CA00000020` with the key `odl-demo`. A call with no key gets 401. The fourth member is read-only, with no vote. AMP, below, is this write path only.

**4 · Kill primary.** Compare election time with the first successful primary-only probe and failed attempts. A cached phone screen does not prove availability. Restore the node. In **When things fail**, the separate CDC drill pauses the source, bumps the version of `AI00000020`, waits 10 seconds and resumes it. Compare the marker with Customer 360. If the API stops mid-drill, check the source in Kafka Connect and resume it if paused.

**5 · Kill Oracle.** In phase 3, buy the eSIM add-on while Oracle is down. The chip says activating. Restore Oracle and wait for the queue to drain. **Reconcile purchases** compares customer orders, outbox events and Oracle add-on assets. Top-ups lack individual Oracle receipts. Unavailable, empty and partial checks are not zero-loss claims.

**6 · A tile with no release.** **Add eSIM / 5G add-on** on the document. A new tile appears on her phone. Oracle's tables do not change shape.

**7 · Add a node.** Repeat the secondary workload before and after adding the fourth non-voting member. Check node counts, optime gaps and delivered throughput. This is not sharding.

**8 · The path from here.** Phase 1 fills the ODL and leaves the reads on Oracle. Phase 2 moves a read path when that channel is ready. Phase 3 writes through the ODL, then retires one legacy module at a time. A second region is Data Guard or GoldenGate on one side and another replica set or Atlas global clusters on the other. This laptop is one region. The slide outline that matches this screen is `docs/closing-outline.md`.

A four-week proof of value, if the room wants a next step. Weeks 1–2: CDC on the CPDB tables into `customer360` in staging, with no reads switched. Week 3: measure CDC's impact on Oracle, CPU, redo, and the lifted app's join, running and paused. Week 4: flip one read path, the call centre or one billing report on the SQL Interface, rehearse a maintenance window, then flip it back. The decision gate uses limits agreed with the customer up front. This page does not invent them.

The Create Account form, the legacy error contract (`422 EB0048`, `422 EB0698`, `EX0023`, `400 EX5007`), and the Oracle status update are still on the right, for an architect who wants the phase 3 write path up close. They are not the story the room came to see. Timings are real and measured on a laptop with synthetic data. The difference that holds at scale is the shape of the work.

---

## How this maps to an AMP modernisation

* **Endpoint and contract**: route, `{accountNo, accountId}` response, `{message, errorDetails:[{id, statement}]}` errors, 400/422 split, account-number format, and status-by-activity (*Prospect* → `Prospect`). All of these follow the AMP comparison report for Create Customer Account v3.
* **Scope is deliberately small**: the demo implements a subset of the ~175-field request and of the validation rules. It writes the CustomerProfileDB address, account and account–address link, which matches what the AMP-generated version writes today. The error codes come from the report. The statement texts are demo wording, because the real error-message catalogue was not available.
* **Plugging in the AMP-generated service**: AMP is the phase 3 write path, not the read path. The AMP-modernised service (NestJS + MongoDB) already writes account / address collections to MongoDB. To run it in this topology instead of `src/api.js`, give it the outbox write (one `insertOne` in the same transaction as its CustomerProfileDB writes, with the payload `{rows: {CP_ADDRESS:[…], CP_ACCOUNT:[…], CP_ACCNT_ADDR:[…]}}`). `syncback.js` then handles the rest unchanged.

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
