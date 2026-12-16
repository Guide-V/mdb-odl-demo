import assert from "node:assert/strict";
import test from "node:test";
import { pauseWindow, sourceState, lagByMember } from "../src/cdc-drill.js";

test("CDC drill waits for pause and restores the source even when the work fails", async () => {
  const calls = [];
  const run = (initial) => pauseWindow({
    state: async () => calls.at(-1) ?? initial,
    setPaused: async (flag) => calls.push(flag ? "PAUSED" : "RUNNING"),
  }, async () => { throw new Error("probe"); });
  await assert.rejects(run("FAILED"), { status: 409 });
  assert.deepEqual(calls, []);
  await assert.rejects(run("RUNNING"), /probe/);
  assert.deepEqual(calls, ["PAUSED", "RUNNING"]);
});

test("a failed task is not running, and secondary optimes are relative to the primary", () => {
  assert.equal(sourceState({ connector: { state: "RUNNING" }, tasks: [{ state: "FAILED" }] }), "FAILED");
  assert.equal(sourceState({ connector: { state: "PAUSED" }, tasks: [{ state: "RUNNING" }] }), "TRANSITION");
  assert.deepEqual(lagByMember([
    { name: "p", stateStr: "PRIMARY", optimeDate: new Date(3000) },
    { name: "s", stateStr: "SECONDARY", optimeDate: new Date(1000) },
    { name: "d", stateStr: "DOWN" },
  ]), { s: 2000 });
  assert.deepEqual(lagByMember([]), {});
});
