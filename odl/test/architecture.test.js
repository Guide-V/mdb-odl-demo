import assert from "node:assert/strict";
import test from "node:test";
import { applyPhase, buildArchitecture, memberId, recentCount, withMemberConfig } from "../src/architecture.js";

const now = 1_000_000;

function base(overrides = {}) {
  return buildArchitecture({
    now,
    members: [
      { name: "mongo1:27017", stateStr: "PRIMARY", health: 1 },
      { name: "mongo2:27017", stateStr: "SECONDARY", health: 1 },
      { name: "mongo3:27017", stateStr: "SECONDARY", health: 1 },
    ],
    drill: { mongo: { phase: "idle" }, oracle: { phase: "up" } },
    orders: { retrying: 0, pending: 0, lost: 0 },
    load: { enabled: true, running: false, target: "oracle", latest: {} },
    activity: {},
    cdcAt: null,
    ...overrides,
  });
}

test("member ids drop the port", () => {
  assert.equal(memberId("mongo4:27017"), "mongo4");
  assert.equal(memberId(""), null);
});

test("a recent phone read flows and an old one does not", () => {
  assert.equal(recentCount([now - 1000, now - 9000], now), 1);
  const live = base({
    activity: { phone: [now - 400], agent: [now - 200], phoneMs: 4, phoneMsAt: now - 400 },
  });
  assert.equal(live.edges.phoneRead.flowing, true);
  assert.equal(live.edges.phoneRead.ms, 4);
  assert.equal(live.edges.agentRead.flowing, true);
  const stale = base({
    activity: { phone: [now - 9000], phoneMs: 4, phoneMsAt: now - 9000 },
  });
  assert.equal(stale.edges.phoneRead.flowing, false);
  assert.equal(stale.edges.phoneRead.ms, null);
});

test("Oracle heats only while the spike is actually on Oracle", () => {
  const hot = base({
    load: { enabled: true, running: true, target: "oracle", latest: { oracleCpu: 138.5 } },
  });
  assert.equal(hot.oracle.hot, true);
  assert.equal(hot.oracle.cpu, 138.5);
  assert.equal(hot.oracle.role, "system of record");
  const moved = base({
    load: { enabled: true, running: true, target: "odl", latest: { oracleCpu: 140 } },
  });
  assert.equal(moved.oracle.hot, false);
  const lite = base({
    load: { enabled: false, running: false, target: "oracle", latest: { oracleCpu: 90 } },
  });
  assert.equal(lite.oracle.hot, false);
});

test("a lost primary is marked down and the election time is kept", () => {
  const view = base({
    drill: {
      mongo: { phase: "serving", electionMs: 3700, newPrimary: "mongo2:27017", stoppedHost: "mongo1:27017" },
      oracle: { phase: "up" },
    },
    members: [
      { name: "mongo1:27017", stateStr: "SECONDARY", health: 1 },
      { name: "mongo2:27017", stateStr: "PRIMARY", health: 1 },
      { name: "mongo3:27017", stateStr: "SECONDARY", health: 1 },
    ],
  });
  assert.equal(view.mongo.primary, "mongo2");
  assert.equal(view.mongo.electionMs, 3700);
  assert.equal(view.mongo.showElection, false);
  assert.equal(view.mongo.newPrimary, "mongo2");
  const electing = base({
    drill: {
      mongo: { phase: "electing", startedAt: now - 1200, stoppedHost: "mongo1:27017" },
      oracle: { phase: "up" },
    },
  });
  assert.equal(electing.mongo.electing, true);
  assert.equal(electing.members.find((member) => member.id === "mongo1").state, "DOWN");
  assert.equal(electing.mongo.primary, null);
});

test("Oracle down makes write-back wait, and a drain returns to synced with lost still zero", () => {
  const down = base({
    drill: { mongo: { phase: "idle" }, oracle: { phase: "down" } },
    orders: { retrying: 2, pending: 1, lost: 0 },
  });
  assert.equal(down.oracle.phase, "down");
  assert.equal(down.edges.writeback.tone, "waiting");
  assert.equal(down.edges.writeback.retrying, 2);
  assert.equal(down.edges.writeback.lost, 0);
  const drained = base({
    drill: { mongo: { phase: "idle" }, oracle: { phase: "up" } },
    orders: { retrying: 0, pending: 0, lost: 0 },
  });
  assert.equal(drained.edges.writeback.tone, "synced");
  assert.equal(drained.orders.lost, 0);
});

test("a fourth member appears with its state and its share of reads", () => {
  const view = base({
    members: [
      { name: "mongo1:27017", stateStr: "PRIMARY", health: 1 },
      { name: "mongo2:27017", stateStr: "SECONDARY", health: 1 },
      { name: "mongo3:27017", stateStr: "SECONDARY", health: 1 },
      { name: "mongo4:27017", stateStr: "STARTUP2", health: 1 },
    ],
    load: {
      enabled: true,
      running: true,
      target: "odl",
      spread: true,
      latest: { nodes: { "mongo2:27017": 40, "mongo3:27017": 38, "mongo4:27017": 12 }, spread: true },
    },
  });
  const fourth = view.members.find((member) => member.id === "mongo4");
  assert.equal(fourth.state, "STARTUP2");
  assert.equal(fourth.reads, 12);
  assert.equal(fourth.readOnly, false);
  assert.equal(fourth.votes, null);
  assert.equal(view.members.length, 4);
  assert.equal(view.load.spread, true);
});

test("a member's vote comes from rs.conf, and votes 0 with priority 0 is read-only", () => {
  const members = withMemberConfig(
    [
      { name: "mongo1:27017", stateStr: "PRIMARY", health: 1 },
      { name: "mongo2:27017", stateStr: "SECONDARY", health: 1 },
      { name: "mongo4:27017", stateStr: "SECONDARY", health: 1 },
    ],
    [
      { host: "mongo1:27017", priority: 2, votes: 1 },
      { host: "mongo2:27017", priority: 1 },
      { host: "mongo4:27017", priority: 0, votes: 0 },
    ],
  );
  const view = base({ members });
  const fourth = view.members.find((member) => member.id === "mongo4");
  assert.equal(fourth.votes, 0);
  assert.equal(fourth.priority, 0);
  assert.equal(fourth.readOnly, true);
  assert.equal(fourth.primary, false);
  const voter = view.members.find((member) => member.id === "mongo2");
  assert.equal(voter.votes, 1);
  assert.equal(voter.priority, 1);
  assert.equal(voter.readOnly, false);
  const named = view.members.find((member) => member.id === "mongo1");
  assert.equal(named.readOnly, false);
  assert.equal(named.primary, true);
});

test("phase 1 keeps reads on Oracle until a channel flips, phase 2 moves them, phase 3 writes", () => {
  const live = base({
    activity: { phone: [now - 100], phoneMs: 80, phoneMsAt: now - 100 },
    load: { enabled: true, running: true, target: "oracle", latest: { oracleCpu: 90 } },
  });
  const first = applyPhase({ ...live, readPaths: { mytelco: "oracle", agent: "oracle" } }, "1");
  assert.equal(first.topology, "1");
  assert.equal(first.visible.direct, true);
  assert.equal(first.visible.phoneRead, false);
  assert.equal(first.visible.mongo, true);
  assert.equal(first.visible.cdc, true);
  assert.equal(first.visible.sqlPath, false);
  assert.equal(first.visible.writeback, false);
  assert.equal(first.edges.direct.ms, 80);
  assert.equal(first.oracle.hot, true);
  assert.match(first.caption, /same JDBC driver/);
  assert.match(first.caption, /last night's file/);

  const flipped = applyPhase({ ...live, readPaths: { mytelco: "mongo", agent: "oracle" } }, "1");
  assert.equal(flipped.visible.phoneRead, true);
  assert.equal(flipped.visible.agentRead, false);
  assert.equal(flipped.readPaths.mytelco, "mongo");
  assert.equal(flipped.readPaths.agent, "oracle");

  const second = applyPhase(live, "2");
  assert.equal(second.visible.mongo, true);
  assert.equal(second.visible.sqlPath, true);
  assert.equal(second.visible.writeback, false);
  assert.equal(second.visible.direct, false);
  assert.equal(second.visible.migrated, true);
  assert.match(second.caption, /SQL Interface/);

  const third = applyPhase(live, "3");
  assert.equal(third.visible.writeback, true);
  assert.equal(third.visible.dataApi, true);
  assert.equal(third.visible.direct, false);
  assert.match(third.caption, /one at a time/);
  const asLive = applyPhase(live, "live");
  assert.equal(asLive.phase, "live");
  assert.equal(asLive.topology, "3");
  assert.equal(asLive.visible.writeback, true);
  assert.equal(applyPhase(live, "nope").phase, "live");
  assert.equal(first.visible.ftpPath, true);
});

test("search lights mongot and CDC flows only after a real projector batch", () => {
  const quiet = base();
  assert.equal(quiet.edges.search.lit, false);
  assert.equal(quiet.edges.cdc.flowing, false);
  const live = base({
    activity: { search: [now - 500] },
    cdcAt: now - 1000,
  });
  assert.equal(live.edges.search.lit, true);
  assert.equal(live.edges.cdc.flowing, true);
  assert.equal(live.edges.cdc.ageMs, 1000);
  assert.equal(live.edges.cdc.down, false);
  const failed = base({ cdcAt: now - 1000, cdcDown: true });
  assert.equal(failed.edges.cdc.down, true);
  assert.equal(failed.edges.cdc.flowing, false);
  const old = base({ cdcAt: now - 20000, activity: { search: [now - 20000] } });
  assert.equal(old.edges.search.lit, false);
  assert.equal(old.edges.cdc.flowing, false);
});
