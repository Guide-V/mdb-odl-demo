const customerId = i => `CA${i}`;

export function customer(i) {
  const accountId = customerId(i);
  const mobile = `08${String(i).padStart(8, "0")}`;
  const asset = { rowId: `AS${i}`, msisdn: mobile, productName: "5G Max", status: "Active" };
  const service = { rowId: `SA${i}`, accountNo: `43${i}`, assets: [asset] };
  const billing = { rowId: `BA${i}`, accountNo: `42${i}`, serviceAccounts: [service] };
  return {
    _id: accountId, accountId, accountNo: `41${i}`, accountType: "Customer",
    name: `Lab customer ${i}`, status: "Active", currency: "THB", modificationNum: 0,
    mobiles: [mobile], baNumbers: [billing.accountNo], billingAccounts: [billing],
  };
}

export function options(env) {
  function integer(key, fallback, min, max) {
    const value = Number(env[key] ?? fallback);
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new RangeError(`${key} must be an integer from ${min} to ${max}`);
    }
    return value;
  }
  return {
    customers: integer("CUSTOMERS", 10000, 1000, 100000),
    users: integer("USERS", 16, 1, 64),
    ops: integer("OPS", 10000, 1000, 1000000),
  };
}

export async function run(collection, mode, { customers, users, ops }) {
  const samples = new Float64Array(ops);
  async function user(offset) {
    for (let i = offset; i < ops; i += users) {
      const filter = { _id: customerId(i % customers) };
      const start = performance.now();
      const hit = mode === "read"
        ? await collection.findOne(filter)
        : (await collection.updateOne(filter, { $inc: { modificationNum: 1 } })).modifiedCount;
      if (!hit) throw new Error(`${mode} missed ${filter._id}`);
      samples[i] = performance.now() - start;
    }
  }
  const start = performance.now();
  await Promise.all(Array.from({ length: users }, (_, i) => user(i)));
  const elapsed = performance.now() - start;
  samples.sort();
  return {
    elapsed_ms: elapsed.toFixed(2),
    ops_s: (ops * 1000 / elapsed).toFixed(2),
    p95_ms: samples[Math.ceil(ops * 0.95) - 1].toFixed(3),
  };
}

export function evidence(shards, customers, owned, before, after) {
  const counts = Object.fromEntries(owned.map(s => [s.shardName, Number(s.numOwnedDocuments)]));
  if (owned.length !== shards || Object.values(counts).reduce((a, b) => a + b, 0) !== customers) {
    throw new Error(`Unexpected customer distribution: ${JSON.stringify(owned)}`);
  }
  const result = {};
  for (const [i, shard] of ["s1", "s2"].entries()) {
    const ops = after[shard] - before[shard];
    if (i < shards && !(counts[shard] > 0 && ops > 0)) {
      throw new Error(`Missing ownership or activity on ${shard}`);
    }
    result[`${shard}_owned`] = counts[shard] ?? 0;
    result[`${shard}_ops`] = i < shards ? ops : 0;
  }
  return result;
}

async function counters(collection, mode) {
  const rows = await collection.aggregate([{ $collStats: { latencyStats: {} } }]).toArray();
  return Object.fromEntries(rows.map(row => [row.shard, Number(row.latencyStats[`${mode}s`].ops)]));
}

export async function* experiment(admin, collection, settings, bounds) {
  const { namespace } = collection;
  const warmup = 256;
  await admin.command({ addShard: "s1/s1:27017", name: "s1" });
  await admin.command({ balancerStop: 1 });
  await admin.command({ shardCollection: namespace, key: { _id: "hashed" } });
  // MongoDB 8.0 starts with one range per shard. Split at signed hash zero.
  await admin.command({ split: namespace, middle: bounds[0] });
  for (let i = 0; i < settings.customers; i += 500) {
    const size = Math.min(500, settings.customers - i);
    await collection.insertMany(Array.from({ length: size }, (_, j) => customer(i + j)));
  }

  for (const shards of [1, 2]) {
    if (shards === 2) {
      await admin.command({ addShard: "s2/s2:27017", name: "s2" });
      await admin.command({ moveChunk: namespace, bounds, to: "s2", _waitForDelete: true });
    }
    const { shards: registered } = await admin.command({ listShards: 1 });
    if (registered.length !== shards) throw new Error(`Expected ${shards} registered shard(s)`);
    const distribution = await admin.aggregate([
      { $shardedDataDistribution: {} }, { $match: { ns: namespace } },
    ]).next();
    if (!distribution) throw new Error(`No distribution for ${namespace}`);

    for (const mode of ["read", "write"]) {
      await run(collection, mode, { ...settings, ops: warmup });
      const before = await counters(collection, mode);
      const metrics = await run(collection, mode, settings);
      const after = await counters(collection, mode);
      yield {
        ...settings, warmup, shards, mode, ...metrics,
        ...evidence(shards, settings.customers, distribution.shards, before, after),
      };
    }
  }
}
