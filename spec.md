# Decision record: the 8 PM campaign

2026-12-14 · Branch `feature/odl-campaign-proof`

## Decision

Keep Oracle 26ai CustomerProfileDB as the system of record. Test whether an independently persisted Customer 360 can serve a campaign without degrading the existing CRM, and what the channel can safely do during maintenance. Passing a response-time target is not enough if the answers differ, writes disappear or freshness is unacceptable.

## What the demo measures

- **Document model.** The API returns the same account identity and sorted service lines from pooled `node-oracledb` and MongoDB readers. The normal Oracle profile query omits unnecessary address joins. The original join remains the separate legacy workload. The simple promo uses indexed identity lookups on both sides. Only the illustrative lifted app and SQL reporting path use JDBC in the story.
- **Oracle alternatives.** `make prepare-oracle` creates `ODL_CAMPAIGN_DV` over the account hierarchy, billing profiles and assets, plus `ODL_CAMPAIGN_SNAPSHOT`. The first assembles current rows, the second reads stored JSON. The snapshot upserts current accounts only, not deletes. Refresh before a static test. Neither new object is part of the six-table CDC feed. Do not compare the snapshot as a continuously synchronized service.
- **Fixtures.** The default preserves the laptop seed. The optional mixed profile distributes individual, family, converged and SME customers across each consecutive hundred. The billing and loyalty fixtures are deterministic functions of a seeded ID, not remote services. The projector stores them alongside the account; Oracle paths compute them in the API. An enriched offer additionally requires consent, Gold or Silver membership and no overdue bill. `make prepare-campaign` fills older documents without a reset.
- **Projection ownership.** The projector updates only source-owned fields with `$set` so a purchase committed between projection reads and writes is not replaced by an older copy of `extensions`. This does not resolve conflicts on CRM-owned fields or guarantee a cross-table transaction snapshot across Kafka topics.
- **Traffic.** Capacity uses 100 seeded profiles, checks their results against SQL before the run and checks every timed digital answer against that trace. It alternates the starting source, caps outstanding requests, counts missed starts and exports CSV. k6 uses a larger seeded 80/20 trace, a separate warmup, a sample parity check and a fixed Oracle legacy lane. It records successful HTTP latency, request failures, dropped arrivals, run settings and paired differences. Run multiple orders at a fixed offered load. Keep unsuccessful runs. Browser and k6 numbers are not interchangeable.
- **Read distribution.** The campaign explicitly requests `secondary` for stale-tolerant reads and reports the selected servers. A fourth non-voting secondary changes neither partitioning nor primary write capacity. Relative optime gaps and the last projection timestamp are diagnostics, not freshness guarantees. The isolated `lab/sharding` experiment checks data ownership and actual read/write activity on two shard primaries.
- **Recovery.** Measure election and bounded primary-read probes separately. The latter is sampled, not an uptime SLA. Pause only a healthy CDC source; confirm pause and resume, and observe a version marker on `AI00000020`. Marker time includes the intentional pause and dashboard polling. Check Connect after an interrupted drill. No failure drill runs as part of a benchmark.
- **Deferred writes.** A queued add-on is not an activation. Compare committed customer orders with outbox IDs in a MongoDB snapshot, then check corresponding assets in Oracle. Do not infer zero loss from queue counts. Top-ups lack distinct Oracle receipts. A missing order and missing event together would require an external acceptance ledger to detect. Do not use the demo as financial settlement logic.

## Evidence required before a customer decision

Agree on limits for digital and legacy p95/p99, throughput, errors, freshness and recovery before testing. Record edition limits, hardware, CDC overhead and storage. The single-host Free edition comparison cannot establish licensing savings, production scalability or an HA advantage over RAC or Data Guard. A separate region and licensed Oracle HA topology are outside this demo.

Use `node --test odl/test/*.test.js lab/sharding/*.test.mjs` for offline tests. Use `PREFLIGHT_ONLY=1 make benchmark` for a read-only sample on the running stack. `make smoke` deliberately changes data and stops services; reserve it for a disposable demo environment.

## Local verification, 2026-12-14

The existing 20,000-customer volume was retained. The projector and API were restarted. All 100 demo IDs returned matching business results across SQL, Duality, stored JSON, primary and secondary for each of the four workloads. The fourth member was already present, so this verifies serving-node selection, not the effect of adding a node.

The short five-path smoke used 50 digital and 5 legacy reads/s. For three clean paired profile runs, k6 offered 100 digital and 10 legacy reads/s (one worker, 20 + 5 VUs, seed 42, three-second warmup and 12-second measurement per path). All measured windows met the offered rate with no errors or drops. Median of the three per-window p95s: Oracle SQL 3.05 ms, MongoDB primary 3.35 ms. Median p99: Oracle 12.63 ms, MongoDB 8.63 ms. Legacy p95 did not consistently improve. Routing the campaign to MongoDB moved 1,200 of 1,320 successful requests per window off Oracle, not 91% of CPU or total database work.

CSV directories under `bench/results/` are local and ignored. The paired runs began at 06:26:51, 06:27:24 and 06:28:04 UTC. The 06:26:18 pair remains on disk but its warmup overlapped the API restart; it was repeated. The cached `grafana/k6:latest` image reported a v2.0.0 development build. These are smoke measurements on a shared host, not a production recommendation.
