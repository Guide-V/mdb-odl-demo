# Compare customer reads under a fixed Oracle workload

From the project root, with Node 22+ and Docker running:

```sh
node bench/run.mjs
```

Start the demo first. Wait for replication to catch up, stop writes and keep the topology fixed. Export `ODL_PORT` (default `3000`) and `SEED_ACCOUNTS` (default `20000`, range `20` to `1000000`) if you changed them in `.env`. The runner does not load `.env`.

The default run compares `profile` on Oracle and MongoDB. Before any load, it checks `result` equality on fixed account shapes and a seeded sample across **all** requested sources, then probes Oracle `legacy`. Key order and timing may differ; array order and values must match. An unavailable source or mismatch stops the batch. This is a sample, not a full reconciliation.

```sh
# Check parity only. Add optional paths only when provisioned.
PREFLIGHT_ONLY=1 SOURCES=oracle,mongo,secondary,duality node bench/run.mjs

# Explicit defaults, in requests/second and seconds.
WORKLOAD=profile SOURCES=oracle,mongo SEED=42 RATE=20 LEGACY_RATE=5 \
  VUS=20 LEGACY_VUS=5 WARMUP=10 DURATION=60 node bench/run.mjs

# Reverse the order on a repeat to expose cache or time-of-run effects.
SOURCES=mongo,oracle node bench/run.mjs
```

`lookup`, `profile` and `eligibility` support `oracle`, `mongo`, `secondary`, `duality` and `snapshot`. Run `make prepare-oracle` before testing Duality or snapshot and refresh the snapshot after any source changes. `enriched` compares `oracle,mongo`; run `make prepare-campaign` on older demo volumes. Include Oracle and at least one alternative. Set `K6_IMAGE=native` to use local k6 instead of `grafana/k6:2.0.0`, for example if Docker cannot reach the host API.

For each source in order, k6 runs two simultaneous constant-arrival-rate lanes: the chosen read and an Oracle-only legacy read. Each lane uses its own deterministic seed and scenario iteration number. Four of every five started requests target the first fifth of accounts. Dropped starts can shorten the trace. Warmup uses a separate k6 process, so it warms the service, not the measured client's connections.

## Read the CSVs

Each batch writes to `bench/results/<UTC timestamp>/` (ignored by Git):

- `runs.csv`: one row per source, phase and lane. Filter `phase=measure`. `source` names the main run; `stack` is the backend that served the lane. `workers=1` is one k6 process. `concurrent_users` is the lane's fixed VU pool, not a count of requests in flight.
- `comparison.csv`: measured candidate minus Oracle baseline, separately for each lane. Negative `delta_p95_ms` means faster reads. On `legacy` it means Oracle got faster while the other reads moved off Oracle.

p50/p95/p99 are successful HTTP durations in milliseconds (send, wait, receive), not server `ms`. Rates divide completed or successful reads by the configured window. HTTP failures, timeouts and malformed responses count as errors; `error_rate` is a fraction of completed reads. `dropped` counts arrivals k6 could not start. Measured errors or drops return nonzero after writing both CSVs. Check these before comparing latency. If VUs run out, raise the pool for **all** sources and rerun the batch.

Offline unit tests: `node --test odl/test/bench.test.js`.
