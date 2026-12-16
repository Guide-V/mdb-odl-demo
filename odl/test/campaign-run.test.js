import test from "node:test";
import assert from "node:assert/strict";
import { checkParity, summarize, csv, customerId, routingCounts } from "../public/campaign-run.js";

test("equal responses are required before timing, including an optional snapshot", async () => {
  const read = async (source, workload, accountId) => ({
    result: { accountId, name: source === "snapshot" ? "stale" : "OK" },
  });
  const expected = await checkParity(read, ["oracle", "mongo"], "lookup");
  assert.equal(expected.size, 100);
  await assert.rejects(checkParity(read, ["snapshot", "mongo"], "lookup"), /CA00000001/);
  assert.equal(new Set(Array.from({ length: 100 }, (_, n) => customerId(n))).size, 100);
});

test("measure only successful requests, retain errors, dropped arrivals and node counts", () => {
  const samples = Array.from({ length: 100 }, (_, i) => ({ ms: i + 1, node: `mongo${i % 2}` }));
  const result = summarize([...samples, { error: true }, { dropped: true }], 10000);
  assert.deepEqual(result, {
    ok: 100, errors: 1, dropped: 1, p95: 95, p99: 99, rps: 10, nodes: { mongo0: 50, mongo1: 50 },
  });
  assert.equal(summarize([], 5000).p95, null);
  assert.equal(csv([{ stack: "Oracle, JSON", users: 3 }]), 'stack,users\n"Oracle, JSON",3\n');
});

test("count successful reads served by each tier, never count errors as offload", () => {
  const digital = { ok: 97, errors: 2, dropped: 1 }, legacy = { ok: 5 };
  for (const source of ["duality", "snapshot", "oracle"]) {
    assert.deepEqual(routingCounts(source, digital, legacy), { oracleReads: 102, odlReads: 0 });
  }
  for (const source of ["mongo", "secondary"]) {
    assert.deepEqual(routingCounts(source, digital, legacy), { oracleReads: 5, odlReads: 97 });
  }
});
