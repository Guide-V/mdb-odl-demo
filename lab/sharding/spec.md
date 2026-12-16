# Sharding lab decisions

- **Isolate the experiment.** A separate Compose project, internal network and disposable volumes keep unauthenticated MongoDB off host ports. Generate bounded customer documents with one billing account, service and mobile asset so a run needs no source credentials or live customer data.
- **Shard on `{ _id: "hashed" }`.** The application uses the account ID as `_id`. Equality filters target a single shard for both `findOne` and `updateOne`. Hashing spreads successive IDs; queries on mobile or national ID alone would need a different routing strategy.
- **Measure a topology change, not replication.** Start with one registered shard, stop balancing, split at signed hash zero and move the upper range only after the baseline. Small datasets may never trigger automatic migration. Single-member sets keep the lab small but provide no high availability.
- **Require evidence.** Replay the same keys and concurrency through one pooled client. Reject misses, lost ownership or inactive shards. Record each successful phase in CSV so throughput can be compared independently of distribution. The lab does not estimate production capacity.
