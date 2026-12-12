import assert from "node:assert/strict";
import test from "node:test";
import { cpuPercent, customerId, percentile, randomCustomerId } from "../src/metrics.js";

test("percentile returns null for an empty spike window", () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([10, 30, 20], 50), 20);
  assert.equal(percentile([10, 30, 20, 40], 100), 40);
});

test("cpu percent treats one busy core as 100", () => {
  const stats = {
    cpu_stats: {
      online_cpus: 4,
      system_cpu_usage: 400,
      cpu_usage: { total_usage: 100 },
    },
    precpu_stats: {
      system_cpu_usage: 0,
      cpu_usage: { total_usage: 0 },
    },
  };
  assert.equal(cpuPercent(stats), 100);
  assert.equal(cpuPercent({}), null);
  assert.equal(cpuPercent({ cpu_stats: { cpu_usage: { total_usage: 1 } }, precpu_stats: { cpu_usage: { total_usage: 5 }, system_cpu_usage: 0 } }), null);
});

test("customer ids stay inside the seeded range", () => {
  assert.equal(customerId(20), "CA00000020");
  const seen = new Set();
  for (let i = 0; i < 50; i += 1) seen.add(randomCustomerId(20, () => 0.99));
  assert.deepEqual([...seen], ["CA00000020"]);
  assert.equal(randomCustomerId(20, () => 0), "CA00000001");
});
