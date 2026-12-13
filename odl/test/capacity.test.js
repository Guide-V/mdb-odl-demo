import assert from "node:assert/strict";
import test from "node:test";
import { capacityFreed } from "../src/capacity.js";
import { channelReadsOracle, purchasePauses } from "../src/architecture.js";
import { impactDelta, redoPerMinute } from "../src/impact.js";
import { allowedCoreCount, cpuShare } from "../src/metrics.js";

test("capacity freed is the difference of two measured CPU readings", () => {
  assert.equal(capacityFreed(null, 8).ready, false);
  assert.equal(capacityFreed(154, null).ready, false);
  const freed = capacityFreed(154.4, 7.8);
  assert.equal(freed.ready, true);
  assert.equal(freed.onOracle, 154.4);
  assert.equal(freed.onOdl, 7.8);
  assert.equal(freed.points, 146.6);
});

test("phase 1 reads Oracle until a channel is flipped, and only phase 1 pauses a purchase", () => {
  const paths = { mytelco: "oracle", agent: "mongo" };
  assert.equal(channelReadsOracle("1", paths, "mytelco"), true);
  assert.equal(channelReadsOracle("1", paths, "agent"), false);
  assert.equal(channelReadsOracle("2", paths, "mytelco"), false);
  assert.equal(channelReadsOracle("1", { mytelco: "mongo" }, "mytelco"), false);
  assert.equal(purchasePauses("1"), true);
  assert.equal(purchasePauses("2"), false);
  assert.equal(purchasePauses("3"), false);
});

test("Oracle CPU is a share of the cores the container may use", () => {
  assert.equal(allowedCoreCount({ onlineCpus: 4 }), 4);
  assert.equal(allowedCoreCount({ nanoCpus: 2e9, onlineCpus: 4 }), 2);
  assert.equal(cpuShare(178.4, 4), 44.6);
  assert.equal(cpuShare(400, 4), 100);
  assert.equal(cpuShare(null, 4), null);
});

test("CDC impact is running minus paused, from the two measured windows", () => {
  assert.equal(redoPerMinute(1000, 7000, 30000), 12000);
  const impact = impactDelta(
    { cpu: 22, latencyMs: 40, redoBytesPerMin: 12000 },
    { cpu: 18, latencyMs: 36, redoBytesPerMin: 8000 },
  );
  assert.equal(impact.difference.cpu, 4);
  assert.equal(impact.difference.latencyMs, 4);
  assert.equal(impact.difference.redoBytesPerMin, 4000);
  assert.equal(impactDelta({ cpu: null }, {}).difference.cpu, null);
});
