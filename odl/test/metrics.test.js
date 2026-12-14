import assert from "node:assert/strict";
import test from "node:test";
import { cpuPercent } from "../src/metrics.js";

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
