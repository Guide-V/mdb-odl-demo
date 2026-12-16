import assert from "node:assert/strict";
import test from "node:test";
import { accountAt, lanes, requestAt, validRead } from "../../bench/traffic.mjs";
import { config, verifyParity, summarize, compare, csv } from "../../bench/plan.mjs";

test("each five arrivals pick four hot accounts; the trace depends on seed, not source or VU", () => {
  const trace = (seed) => Array.from({ length: 500 }, (_, i) => accountAt(i, 100, seed));
  const ids = trace(17);
  assert.deepEqual(ids, trace(17));
  assert.notDeepEqual(ids, trace(18));
  assert.ok(ids.every(id => /^CA\d{8}$/.test(id) && +id.slice(2) >= 1 && +id.slice(2) <= 100));
  for (let i = 0; i < ids.length; i += 5) {
    assert.equal(ids.slice(i, i + 5).filter(id => +id.slice(2) <= 20).length, 4);
  }
  assert.ok(new Set(ids).size > 50);
});

test("the arrival at the exact end of the window never issues an extra read", () => {
  const c = config({ LEGACY_RATE: "2", DURATION: "2" });
  const { legacy } = lanes(c, "mongo");
  assert.deepEqual(requestAt(legacy, 3, c.accounts, c.measure), {
    source: "oracle", workload: "legacy", accountId: accountAt(3, c.accounts, legacy.seed),
  });
  assert.equal(requestAt(legacy, 4, c.accounts, c.measure), null);
});

test("matched lanes preserve the legacy load and route it only to Oracle", () => {
  const c = config({ SOURCES: "secondary,oracle,mongo,duality", RATE: "50", LEGACY_RATE: "7" });
  assert.deepEqual(c.sources, ["secondary", "oracle", "mongo", "duality"]);
  const { main, legacy } = lanes(c, "secondary");
  assert.equal(main.source, "secondary");
  assert.equal(main.rate, 50);
  assert.equal(legacy.source, "oracle");
  assert.equal(legacy.workload, "legacy");
  assert.equal(legacy.rate, 7);
  assert.deepEqual(legacy, lanes(c, "duality").legacy);
  assert.notEqual(legacy.seed, main.seed);
  assert.deepEqual(config({ WORKLOAD: "enriched" }).sources, ["oracle", "mongo"]);
  assert.equal(config({ SOURCES: "oracle,snapshot", SEED_ACCOUNTS: "1000000" }).accounts, 1000000);
  for (const env of [
    { WORKLOAD: "legacy" }, { WORKLOAD: "other" }, { SOURCES: "mongo" },
    { SOURCES: "oracle,oracle" }, { SOURCES: "oracle,bad" }, { RATE: "0" },
    { SEED_ACCOUNTS: "4" }, { VUS: "3.5" }, { DURATION: "1s" },
    { WORKLOAD: "enriched", SOURCES: "oracle,secondary" },
    { WORKLOAD: "enriched", SOURCES: "oracle,duality" },
  ]) assert.throws(() => config(env));
});

test("preflight matches business data regardless of key order, timing or node; rejects bad reads", () => {
  const request = { accountId: "CA00000020", workload: "profile", source: "oracle" };
  const oracle = { ...request, result: { a: 1, b: [2, 3] }, ms: 10, node: null };
  const mongo = { ...oracle, source: "mongo", result: { b: [2, 3], a: 1 }, ms: 1, node: "mongo1" };
  verifyParity(oracle, mongo);
  assert.throws(() => verifyParity(oracle, { ...mongo, result: { a: 1, b: [3, 2] } }), /parity/);
  assert.ok(validRead(oracle, request));
  for (const bad of [null, { result: null }, { result: [] }, { node: 1 }, { ms: -1 },
    { source: "mongo" }, { accountId: "CA00000019" }, { workload: "legacy" }]) {
    assert.equal(validRead(bad && { ...oracle, ...bad }, request), false);
  }
});

test("CSV records measured rates, latency, failures and drops by lane; compare only matching phases", () => {
  const c = config({ DURATION: "10", RATE: "10", VUS: "4", SEED: "42" });
  const metrics = {
    main_errors: { values: { passes: 1, fails: 97 } },
    main_ms: { values: { "p(50)": 5, "p(95)": 20, "p(99)": 40 } },
    "dropped_iterations{scenario:main}": { values: { count: 2 } },
    legacy_errors: { values: { passes: 0, fails: 50 } },
    legacy_ms: { values: { "p(50)": 1, "p(95)": 8, "p(99)": 15 } },
  };
  const rows = (source, phase) => summarize(c, source, phase, metrics);
  const [main, legacy] = rows("mongo", "measure");
  assert.equal(main.completed_rps, 9.8);
  assert.equal(main.success_rps, 9.7);
  assert.equal(main.error_rate, 1 / 98);
  assert.equal(main.dropped, 2);
  assert.equal(main.p99_ms, 40);
  assert.equal(main.workers, 1);
  assert.equal(main.concurrent_users, 4);
  assert.equal(main.seed, 42);
  assert.equal(legacy.stack, "oracle");
  assert.equal(legacy.dropped, 0);
  const result = compare([...rows("mongo", "warmup"), { ...main, p95_ms: 12 }, legacy,
    ...rows("oracle", "measure")]);
  assert.equal(result.length, 2);
  assert.equal(result[0].delta_p95_ms, -8);
  assert.equal(result[1].delta_p95_ms, 0);
  assert.throws(() => compare([{ ...main, seed: 9 }, ...rows("oracle", "measure")]));
  assert.equal(csv([{ label: 'a,"b"', count: 1 }]), 'label,count\n"a,""b""",1\n');
});
