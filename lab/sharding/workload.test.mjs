import assert from "node:assert/strict";
import test from "node:test";
import { customer, options, run, evidence, experiment } from "./workload.mjs";

test("bounded customers match the app's customer, billing, service and mobile keys", () => {
  const doc = customer(42);
  assert.deepEqual(doc, customer(42));
  assert.equal(doc._id, doc.accountId);
  assert.notEqual(doc._id, customer(43)._id);
  const [billing] = doc.billingAccounts;
  assert.deepEqual(doc.baNumbers, [billing.accountNo]);
  assert.deepEqual(doc.mobiles, [billing.serviceAccounts[0].assets[0].msisdn]);
});

test("reject unbounded or malformed run sizes before starting", () => {
  for (const invalid of [{ CUSTOMERS: "0" }, { USERS: "65" }, { OPS: "1.5" }, { OPS: "1000001" }]) {
    assert.throws(() => options(invalid), RangeError);
  }
});

test("replay the same targeted requests with bounded concurrency for reads and writes", async () => {
  const settings = options({ CUSTOMERS: "1000", USERS: "7", OPS: "1001" });
  const keys = { read: [], write: [] };
  let active = 0, peak = 0;
  async function track(mode, filter) {
    assert.deepEqual(Object.keys(filter), ["_id"]);
    keys[mode].push(filter._id);
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
  }
  const collection = {
    async findOne(filter) { await track("read", filter); return filter; },
    async updateOne(filter, change) {
      assert.deepEqual(change, { $inc: { modificationNum: 1 } });
      await track("write", filter);
      return { modifiedCount: 1 };
    },
  };
  for (const mode of ["read", "write"]) {
    const result = await run(collection, mode, settings);
    assert.ok(result.ops_s > 0);
    assert.ok(result.p95_ms >= 0);
  }
  assert.equal(peak, settings.users);
  assert.equal(keys.read.length, settings.ops);
  assert.equal(new Set(keys.read).size, settings.customers);
  assert.deepEqual(keys.read.sort(), keys.write.sort());
});

test("missed reads and unmodified writes cannot count as successful throughput", async () => {
  await assert.rejects(run({ findOne: async () => null }, "read", options({})), /miss/i);
  await assert.rejects(run({ updateOne: async () => ({ modifiedCount: 0 }) }, "write", options({})), /miss/i);
});

test("require document ownership and observed activity on each expected shard", () => {
  const owned = [{ shardName: "s1", numOwnedDocuments: 520 }, { shardName: "s2", numOwnedDocuments: 480 }];
  const before = { s1: 11, s2: 12 };
  const after = { s1: 550, s2: 473 };
  assert.deepEqual(evidence(2, 1000, owned, before, after), {
    s1_owned: 520, s1_ops: 539, s2_owned: 480, s2_ops: 461,
  });
  assert.throws(() => evidence(2, 1000, owned, before, { ...after, s2: 12 }));
  assert.throws(() => evidence(2, 999, owned, before, after));
  assert.throws(() => evidence(2, 520, owned.slice(0, 1), before, after));
  assert.throws(() => evidence(1, 1000, owned, before, after));
});

test("measure both modes before adding s2 and moving the upper hash range", async () => {
  const events = [], shards = [], ids = new Set();
  const bounds = [{ _id: 0 }, { _id: "MaxKey" }];
  const admin = {
    async command(cmd) {
      if (cmd.addShard) shards.push({ _id: cmd.name });
      if (cmd.shardCollection) assert.deepEqual(cmd.key, { _id: "hashed" });
      if (cmd.split) assert.equal(cmd.middle, bounds[0]);
      if (cmd.moveChunk) assert.deepEqual(cmd, { moveChunk: "telco.customer360", bounds, to: "s2", _waitForDelete: true });
      events.push(Object.keys(cmd)[0]);
      return { shards };
    },
    aggregate: () => ({ next: async () => ({
      shards: shards.map(s => ({ shardName: s._id, numOwnedDocuments: ids.size / shards.length })),
    }) }),
  };
  let reads = 0, writes = 0;
  const collection = {
    namespace: "telco.customer360",
    insertMany: async docs => docs.forEach(doc => ids.add(doc._id)),
    async findOne({ _id }) { reads++; return ids.has(_id); },
    async updateOne({ _id }) { writes++; return { modifiedCount: Number(ids.has(_id)) }; },
    aggregate: () => ({ toArray: async () => shards.map(s => ({
      shard: s._id, latencyStats: { reads: { ops: reads / shards.length }, writes: { ops: writes / shards.length } },
    })) }),
  };
  const settings = options({ CUSTOMERS: "1002", OPS: "1000" });
  for await (const row of experiment(admin, collection, settings, bounds)) {
    events.push(`${row.shards}:${row.mode}`);
    assert.equal(row.s1_ops + row.s2_ops, settings.ops);
    assert.equal(row.s1_owned + row.s2_owned, settings.customers);
  }
  assert.deepEqual(events, [
    "addShard", "balancerStop", "shardCollection", "split", "listShards", "1:read", "1:write",
    "addShard", "moveChunk", "listShards", "2:read", "2:write",
  ]);
});
