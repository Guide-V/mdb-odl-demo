# Telco · Operational Data Layer demo (Oracle CustomerProfileDB + MongoDB)

A laptop demo of how MongoDB runs **alongside** a telco's legacy Oracle CRM estate as an Operational Data Layer (ODL), in two stages:

| Stage | What the customer sees | Oracle's role |
|---|---|---|
| **1 · Read-only ODL** | Every change in the legacy CustomerProfileDB tables streams through Debezium → Kafka → MongoDB and becomes one Customer 360 document. Call-centre lookups by mobile, national ID or account number are a single indexed read, side by side with the legacy 8-join Oracle query. | System of record, unchanged |
| **2 · Read-write ODL** | The modernised **Create Customer Account v3** endpoint (legacy route and error contract, as converted by AMP) commits to MongoDB first. A transactional outbox writes the same rows back into Oracle CPDB. Debezium then captures them, which closes the loop. Writes keep working while Oracle is down. | Still updated, asynchronously |

Everything runs in Docker Compose: Oracle AI Database 26ai Free (`container-registry.oracle.com/database/free:latest`, Release 23.26.4.0.0), Kafka (KRaft), Kafka Connect (Debezium + MongoDB connector), a 3-node MongoDB 8.0 community replica set (a fourth node is added live), and a small Node.js ODL service with a web UI.

Atlas Local cannot run as a multi-node replica set, so this demo does not use it. What that gives up is Atlas Search and the Thai analyzer. Name search is a regex over the stored name. Sharding is not running here either. Widening the replica set spreads reads. Splitting the data is the Atlas story, and the screen says so.

> **Data:** fully synthetic. Tables model a generic legacy customer-profile database (accounts, addresses, account–address links, zipcodes, billing profiles, asset instances), trimmed to the columns the demo uses. No customer data is included.

---

## Architecture

```
 Stage 1 – read path (CDC)
 ┌────────────┐  LogMiner  ┌──────────┐  telco.CPDB.* ┌──────────────┐   1:1 rows   ┌────────────┐ change   ┌─────────────┐
 │ Oracle CPDB│──────────▶│ Debezium │──────────────▶│ Kafka        │────────────▶│ telco_raw  │────────▶│ projector   │
 │ (FREEPDB1) │           │ source   │               │ Mongo sink   │  (landing)  │ 6 colls    │ streams │ → customer360│
 └────────────┘           └──────────┘               └──────────────┘             └────────────┘         └──────┬──────┘
       ▲                                                                                                          │
       │ MERGE (idempotent, one Oracle txn)                                                                       ▼
 ┌─────┴──────┐  outbox change stream  ┌────────────────────────────┐   one MongoDB transaction   ┌──────────────────────────┐
 │ sync-back  │◀──────────────────────│ telco_odl.outbox           │◀────────────────────────────│ ODL API  :3000            │
 │ worker     │  retry + backoff       │ telco_odl.customer360      │                             │ GET  Customer 360 / search│
 └────────────┘                        └────────────────────────────┘                             │ POST /customer-account/v3 │
 Stage 2 – write path (MongoDB first)                                                             └──────────────────────────┘
```

* **Landing zone (`telco_raw`)** – one collection per CustomerProfileDB table, kept 1:1 with Oracle by the MongoDB Kafka sink (`RdbmsHandler` applies Debezium inserts, updates and deletes).
* **Curated ODL (`telco_odl.customer360`)** – one document per Customer Account. It embeds the address and zipcode, the billing accounts with their billing profile and address, the service accounts, and every subscription (asset instance). Indexed on mobile numbers, national ID, CA number and BA number. It also has a Thai-analyzer Atlas Search index for name search.
* **Projector** – batches change events (200 ms), resolves each one to its Customer Account (for example address → account-address link → account → CA), then rebuilds the affected documents with 7 bulk reads. It saves its resume token and does a full catch-up rebuild on a cold start.
* **Write path** – validates the request with the legacy phase-1 and phase-2 rules (subset), then looks up the zipcode **from the ODL**. It allocates a legacy-format account number (`4 + YY + 11-digit seq`, from a counter starting at 90 000 000 000 so it cannot collide with the Oracle sequence). Finally, it writes `customer360` + `outbox` in one transaction.
* **Sync-back** – claims outbox events with a lease and `MERGE`s `CP_ADDRESS`, `CP_ACCOUNT` and `CP_ACCNT_ADDR` (the legacy `createAccount` service write order) in one Oracle transaction. It retries with exponential backoff.

The **same** `buildCustomer360()` builds documents for both paths, so a customer created in the ODL has exactly the same shape once Oracle echoes it back (unit-tested).

---

## Quick start

**Prerequisites:** Docker Desktop (or Docker Engine + Compose v2) on a **16 GB RAM** laptop. Give Docker about 10 GB. The compose file sets a memory limit on every container (Oracle 4 GB, each MongoDB node 640 MB). ~12 GB free disk. `curl` and `jq` for the smoke test. Works on Intel/AMD and Apple Silicon (the images are multi-arch).

```bash
cp .env.example .env          # optional: change SEED_ACCOUNTS (default 20 000 customers ≈ 180k Oracle rows)
./scripts/demo.sh up          # build, start, wait for seed + CDC snapshot + projection
./scripts/demo.sh up --lite   # same stack without the promo-night load generator
./scripts/smoke-test.sh       # both stages, both failure drills, a live fourth node, and an offline read
```

* Demo UI → http://localhost:3000
* Kafka UI (topics, connectors, messages) → http://localhost:8080
* MongoDB → `mongodb://admin:admin@localhost:27017/?authSource=admin` (Compass works against whichever node is published; that is `mongo1`)
* Oracle → `CPDB/cpdb@//localhost:1521/FREEPDB1` (SQL Developer / DBeaver), or `./scripts/demo.sh sql`

**The first start takes about 10–15 minutes**: Oracle initialises, LogMiner is enabled, the seed runs, then Debezium takes its snapshot. **Run it the day before** and leave the volumes in place. Restarts after that take about 1 minute. `./scripts/demo.sh reset` wipes everything.

**Offline at the customer site:** you only need internet for the first `up` (image pulls, npm and Maven jars in the Connect image build). After that the stack and the UI need no network (the UI has no CDN dependencies).

---

## Run of show (≈ 20 min)

The click-by-click presenter script is `docs/demo-script.md` (pain, proof, path, told through one customer, สุภา).

**0 · Set the scene (2 min).** The legacy CRM and billing estate runs on Oracle. RAC and Data Guard can scale it and fail it over. The pain is the cost, the specialist time, and how long that takes. The goal is a platform that is cheaper to run and easier to change, without a big-bang cut-over. The ODL is the step that lets new channels and modernised services move first while CustomerProfileDB stays the system of record.

**1 · What the agent sees (5 min)** – tab ①
1. Click a sample customer (or search a Thai name such as `สมชาย`, which uses Atlas Search with the Thai analyzer).
2. Left: the legacy query, with **8 joins across 6 CustomerProfileDB tables**. It returns N flattened rows (CA × BA × SA × lines) that the application must re-assemble. Greyed cells are duplicated data.
3. Right: **one indexed read** returns one document, ready to render.
4. Talking point: the timings are real but measured on a laptop with synthetic data. The difference that holds at scale is the **shape of the work**, not the absolute milliseconds. (For production evidence, use real customer POC numbers rather than this demo.)

**2 · Changes everywhere in seconds (4 min)** – tab ②
1. The mobile number is already filled in from tab ①. Change the line status to *Suspend - Debt* and click **Update in Oracle**. This mimics an CustomerProfileDB screen writing straight to Oracle; the ODL is not called.
2. The big counter shows how long the change took to appear in the Customer 360 document (typically around 1–3 s on a laptop: LogMiner poll + Kafka + projector).
3. Optional: open Kafka UI → topic `telco.CPDB.CP_ASSET_INSTANCE` to show the Debezium before/after event.

**3 · Open a new line in one step (6 min)** – tab ③
1. Submit the form. This is the legacy route `POST /customer-account/v3/customer/accounts`, the same route AMP's converted service exposes. The response is `200 {accountNo, accountId}` in milliseconds.
2. The timeline turns green step by step: **committed to MongoDB → written to Oracle CustomerProfileDB → captured back by CDC**. The Oracle rows are shown so the audience can see the record landed in CustomerProfileDB.
3. Show the legacy error contract: click *invalid* next to idCardNum → `422 EB0048`. Submit the same ID twice → `422 EB0698 Failed Qualification`. Pick zipcode `99999` → `EX0023`. Pick activity *New* → `400 EX5007`.
4. **Resilience:** `./scripts/demo.sh oracle-down`, create 2–3 customers (they still succeed; status shows *RETRYING* and the outbox fills up). Then `./scripts/demo.sh oracle-up` (Oracle takes about 30–60 s to reopen) and watch the outbox drain and the timelines complete.

**4 · Peak night.** Start the spike on Oracle, then **Serve this spike from the ODL**. Oracle's CPU should fall. The answers do not stop. RAC could absorb this too. It would not be ready by Friday.

**5 · When things fail.** **Kill primary** and read the election timer. Customer 360 keeps answering. **Restore MongoDB**. **Kill Oracle**, open a new line, and watch Accepted go up while Lost stays at 0. **Restore Oracle** and watch the outbox drain. Lost stays at 0.

**6 · Add a node, then the path.** On Peak night, **Add a node**. Throughput should rise because reads spread across secondaries. Say that this is not sharding. Open **The path from here**: read offload, writes through the ODL, retire one legacy module at a time. A second region is Data Guard or GoldenGate on one side and another replica set or Atlas global clusters on the other. This laptop is one region.

**7 · Close (3 min).** Map it to the AMP plan. AMP converts the services (Create Account v3 is the first converted endpoint). The ODL lets those services go live on MongoDB **before** Oracle is retired, and CDC plus the outbox keep both sides consistent during the transition. The click-by-click version is `docs/demo-script.md`.

---

## How this maps to an AMP modernisation

* **Endpoint and contract**: route, `{accountNo, accountId}` response, `{message, errorDetails:[{id, statement}]}` errors, 400/422 split, account-number format, and status-by-activity (*Prospect* → `Prospect`). All of these follow the AMP comparison report for Create Customer Account v3.
* **Scope is deliberately small**: the demo implements a subset of the ~175-field request and of the validation rules. It writes the CustomerProfileDB address, account and account–address link, which matches what the AMP-generated version writes today. The error codes come from the report. The statement texts are demo wording, because the real error-message catalogue was not available.
* **Plugging in the AMP-generated service**: The AMP-modernised service (NestJS + MongoDB) already writes account / address collections to MongoDB. To run it in this topology instead of `src/api.js`, give it the outbox write (one `insertOne` in the same transaction as its CustomerProfileDB writes, with the payload `{rows: {CP_ADDRESS:[…], CP_ACCOUNT:[…], CP_ACCNT_ADDR:[…]}}`). `syncback.js` then handles the rest unchanged.

---

## What is simplified (be upfront with the customer)

| Area | Demo | Production direction |
|---|---|---|
| MongoDB | 3-node community replica set in Docker, plus a fourth node added live. No Atlas Search | Enterprise Advanced on the customer's private cloud (Kubernetes operator on OpenShift) or Atlas, with Search and, when the data must split, sharding |
| Kafka | Single KRaft broker + Kafka Connect | The customer's existing Kafka platform; RF=3; schema registry (Avro/Protobuf) |
| CDC | Debezium LogMiner, `online_catalog` strategy | Debezium LogMiner/XStream, or Oracle GoldenGate if already licensed; size redo/archive log retention for snapshot and catch-up |
| Projection | Node.js change-stream worker | The same pattern, or Atlas Stream Processing / Kafka Streams; add DLQ, metrics and alerts |
| Write-back | Outbox → MERGE, insert-only Create Account | Per-endpoint ownership rules (which system owns which field), conflict detection on `MODIFICATION_NUM`, sequencing per aggregate |
| Data | 6 CustomerProfileDB tables, ~30 columns each, synthetic | Full CustomerProfileDB and adjacent-schema scope from the AMP discovery; data-quality checks |
| Security | Plain passwords in `.env`, no TLS | Vault/Secrets, TLS everywhere, least-privilege CDC user, field-level encryption for PII (ID card, mobile) |

Benchmark numbers from this laptop stack **are not** a performance claim.

---

## Repository layout

```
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
odl/public/                 demo UI (vanilla JS)
odl/test/                   unit tests (node --test)
scripts/demo.sh             up [--lite] | status | oracle-down | oracle-up | sql | mongo | logs | reset
scripts/smoke-test.sh       both stages, both drills, the fourth node, and an offline read
docs/demo-script.md         presenter script (pain, proof, path) for สุภา
docs/closing-outline.md     slide outline that matches the in-app closing screen
```

Unit tests (no Docker needed): `cd odl && npm install && npm test`. They cover the Customer 360 builder, grouping, account numbers, Thai ID checksum, both validation phases, write/CDC shape equivalence, and DDL ↔ MERGE column consistency.

---

## Troubleshooting

* **`odl-init` keeps restarting**: it waits for Kafka Connect to load both plugins. Run `docker compose logs connect`. If the Maven downloads failed during the build (proxy?), rebuild with `docker compose build --no-cache connect`.
* **Source connector FAILED with ORA-01031 / ORA-01435**: the LogMiner init script didn't finish. Check `docker compose logs oracle | grep telco-odl`. If it failed halfway, run `./scripts/demo.sh reset`.
* **Customer 360 count stuck at 0**: in Kafka UI, check that the topics `telco.CPDB.*` have messages. Then check `docker compose logs projector`.
* **Oracle won't start on Apple Silicon**: `container-registry.oracle.com/database/free:latest` (override with `ORACLE_IMAGE`) is the official multi-arch Oracle AI Database 26ai Free image. Pull the native arm64 build (`docker pull --platform linux/arm64 "$ORACLE_IMAGE"`) and leave Rosetta emulation off. The listener is `localhost:1521`, the PDB service is `FREEPDB1`, and the CDB service is `FREE`. Init scripts are mounted at `/opt/oracle/scripts/setup` (from-scratch create) and `/opt/oracle/scripts/startup`. This image is prebuilt, so the first boot extracts the database and the startup hook enables LogMiner and loads the seed. After that the scripts no-op.
* **Debezium and Oracle AI Database 26ai**: 26ai is the 23.26 release update (the version banner contains both `26ai` and `23.26`). Debezium 3.5 and later is runtime-compatible on LogMiner, including the JDBC metadata fix for the changed banner. Use Debezium 3.6 or newer and an Oracle JDBC driver from the 23.26 line. Do not capture 26ai-only types (BOOLEAN, vector, property graphs); this schema does not use them. XStream is not the tested path on 26ai.
* **Name search returns `regex-fallback`**: this replica set has no Atlas Search. A stored Thai name such as `สุภา` or `สมชาย` still matches. The Thai analyzer and relevance ranking are the Atlas Search feature this laptop gave up so the failure drill could kill a real primary.
