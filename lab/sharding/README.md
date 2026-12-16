# Customer 360: one shard, then two

Compare point reads and updates through `mongos` before and after moving half the hash space to a second primary. This optional lab creates its own `telco.customer360` from deterministic synthetic customers. It never connects to the demo stack.

## Run

Use a trusted local Docker engine with a Unix socket, Docker Compose v2 or newer, and a POSIX shell. The first build needs network access for the images and Node driver. No host MongoDB, Node, or application services are required.

From the repository root:

```sh
cd lab/sharding
sh run.sh
```

The script uses the dedicated Compose project `telco-sharding-lab`. MongoDB has no authentication in this disposable lab. All services share only an internal Docker network, with no published ports. Do not attach other containers or expose these services.

The script starts three single-member replica sets: a dedicated config server and two potential shards. Only `s1` joins the cluster initially. After recording the baseline, the runner adds `s2`, moves the nonnegative `_id` hash range, waits for deletion on `s1`, then repeats the workload through the same router. There are no secondary reads or failover replicas.

## Check the result

Look for `Complete: ./results/<UTC timestamp>.csv` and **four data rows**: read and write for one shard, then read and write for two. A failed run can leave a partial file. The CSV records the run ID, runtime and database versions, worker count, concurrent users, customer count, measured operations per row, warmup count, shard count, mode, elapsed milliseconds, operations/second and client p95 latency in milliseconds.

- `s1_owned` and `s2_owned` come from `$shardedDataDistribution`. The counts must sum to `customers`. Only `s1` owns data initially; both must own data after migration.
- `s1_ops` and `s2_ops` are per-shard `$collStats.latencyStats` counter changes for that row's mode. Each registered shard must show activity. Server counters can include extra work, so use client `ops` for throughput.
- Compare `ops_s` and `p95_ms` within each mode. Both primaries handling work demonstrates distribution, not a promised speedup. The router, client, CPU, memory and disk share one machine. Seeding, migration and 256 warmup operations per row are outside the timed interval.

Inspect the running cluster from this directory:

```sh
docker compose -p telco-sharding-lab -f compose.yaml exec router mongosh --quiet --eval 'sh.status(); printjson(sh.getShardedDataDistribution())'
```

## Remove or repeat

Run `sh run.sh down` after a successful or interrupted run. This removes the lab containers, network and MongoDB volumes, but keeps `results/`. A new comparison requires a fresh lab. For example, after teardown:

```sh
CUSTOMERS=20000 USERS=32 OPS=40000 sh run.sh
sh run.sh down
```

Defaults: `CUSTOMERS=10000` (1,000 to 100,000), `USERS=16` (1 to 64), `OPS=10000` (1,000 to 1,000,000 per mode per topology). One Node worker issues one outstanding request per user. Reads fetch the full customer; writes increment `modificationNum` by one. Both cycle through the same IDs. Set `OPS` at least as high as `CUSTOMERS` for full coverage.

## Validate without running services

With Node 24 and Compose installed, from `lab/sharding`:

```sh
node --test workload.test.mjs
node --check cluster.mjs
node --check workload.mjs
sh -n run.sh
docker compose -p telco-sharding-lab -f compose.yaml config --quiet
```

Unit tests use a fake collection and admin commands. Only a complete live run verifies MongoDB's routing, migration and measurements.
