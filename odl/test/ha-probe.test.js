import assert from "node:assert/strict";
import test from "node:test";
import { readCustomer, sampleElectionReads } from "../src/election-probe.js";
import { buildArchitecture } from "../src/architecture.js";

function simulation(samples, initial = {}) {
  let clock = 1100; // 100 ms elapsed before Docker confirmed the stop.
  const mongo = { phase: "electing", startedAt: 1000, ...initial };
  const read = async () => {
    const [ok, duration] = samples.shift();
    clock += duration;
    return { ok };
  };
  const run = () => sampleElectionReads(mongo, read, {
    now: () => clock,
    wait: async (ms) => { clock += ms; },
    timeoutMs: 2000,
  });
  return { mongo, run };
}

test("primary-only probes have a short client deadline; a null document is not a success", async () => {
  let args;
  const sample = await readCustomer({
    async findOne(...values) {
      args = values;
      return null;
    },
  });
  assert.equal(sample.ok, false);
  assert.equal(args[0]._id, "CA00000020");
  assert.equal(args[1].readPreference, "primary");
  assert.equal(args[1].timeoutMS, 500);
  const failure = await readCustomer({ findOne: async () => { throw new Error("timeout"); } });
  assert.equal(failure.ok, false);
  const success = await readCustomer({ findOne: async () => ({ name: "test" }) });
  assert.equal(success.ok, true);
  assert.equal(success.name, "test");
});

test("client recovery and failed-read interval are independent of server election timing", async () => {
  const { run, mongo } = simulation([[false, 500], [false, 500], [true, 20]], {
    phase: "serving", electionMs: 1300,
  });
  await run();
  assert.equal(mongo.electionMs, 1300);
  assert.equal(mongo.readsFailed, 2);
  assert.equal(mongo.readsOk, 1);
  assert.equal(mongo.readProbePhase, "recovered");
  assert.equal(mongo.readRecoveryMs, 1520);
  assert.equal(mongo.readInterruptionMs, 1420);
  const view = buildArchitecture({ drill: { mongo } });
  assert.equal(view.mongo.readRecoveryMs, 1520);
  assert.equal(view.mongo.readInterruptionMs, 1420);
});

test("one immediate success records a sample, not a zero-duration outage", async () => {
  const { run, mongo } = simulation([[true, 25]]);
  await run();
  assert.equal(mongo.readsFailed, 0);
  assert.equal(mongo.readsOk, 1);
  assert.equal(mongo.readRecoveryMs, 125);
  assert.equal(mongo.readInterruptionMs, null);
  assert.equal(mongo.phase, "electing");
});

test("no successful read before deadline never claims recovery", async () => {
  const { run, mongo } = simulation([[false, 500], [false, 500], [false, 500]]);
  await run();
  assert.equal(mongo.readsFailed, 3);
  assert.equal(mongo.readsOk, 0);
  assert.equal(mongo.readProbePhase, "timed-out");
  assert.equal(mongo.readRecoveryMs, null);
  assert.equal(mongo.readInterruptionMs, null);
});

test("restoring the stopped member cancels a pending sample", async () => {
  const { run, mongo } = simulation([[true, 25]]);
  const result = run();
  mongo.phase = "rejoining";
  await result;
  assert.equal(mongo.readProbePhase, "cancelled");
  assert.equal(mongo.readRecoveryMs, null);
});
