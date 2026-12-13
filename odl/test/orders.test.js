import assert from "node:assert/strict";
import test from "node:test";
import { configWithNode, containerName, downMembers, orderCounts, primaryMember } from "../src/orders.js";

test("lost stays zero while orders are queued or synced", () => {
  const counts = orderCounts([
    { status: "DONE" },
    { status: "DONE" },
    { status: "RETRYING" },
    { status: "PENDING" },
  ]);
  assert.deepEqual(counts, { accepted: 4, synced: 2, retrying: 1, pending: 1, lost: 0 });
});

test("a dropped outbox row counts as lost", () => {
  const counts = orderCounts([{ status: "DONE" }, { status: "DROPPED" }]);
  assert.equal(counts.accepted, 2);
  assert.equal(counts.lost, 1);
});

test("container names only cover the demo nodes", () => {
  assert.equal(containerName("mongo2:27017"), "telco-odl-mongo2");
  assert.equal(containerName("oracle"), "telco-odl-oracle");
  assert.equal(containerName("kafka:9092"), null);
});

test("the fourth node joins with no vote and cannot be elected", () => {
  const config = {
    version: 3,
    members: [
      { _id: 0, host: "mongo1:27017", priority: 2, votes: 1 },
      { _id: 2, host: "mongo3:27017", priority: 1, votes: 1 },
    ],
  };
  const next = configWithNode(config, "mongo4:27017");
  const fourth = next.members.find((member) => member.host === "mongo4:27017");
  assert.equal(next.version, 4);
  assert.equal(fourth._id, 3);
  assert.equal(fourth.priority, 0);
  assert.equal(fourth.votes, 0);
  assert.equal(next.members[0].votes, 1);
  const again = configWithNode(next, "mongo4:27017");
  assert.equal(again.version, 4);
  assert.equal(again.members.length, 3);

  const voting = {
    version: 8,
    members: [
      { _id: 0, host: "mongo1:27017", priority: 2, votes: 1 },
      { _id: 3, host: "mongo4:27017", priority: 1, votes: 1 },
    ],
  };
  const fixed = configWithNode(voting, "mongo4:27017");
  assert.equal(fixed.version, 9);
  const corrected = fixed.members.find((member) => member.host === "mongo4:27017");
  assert.equal(corrected.priority, 0);
  assert.equal(corrected.votes, 0);
  assert.equal(fixed.members[0].priority, 2);
});

test("primary and down members come from replSetGetStatus", () => {
  const status = {
    members: [
      { name: "mongo1:27017", stateStr: "SECONDARY", health: 1 },
      { name: "mongo2:27017", stateStr: "PRIMARY", health: 1 },
      { name: "mongo3:27017", stateStr: "(not reachable/healthy)", health: 0 },
    ],
  };
  assert.equal(primaryMember(status).name, "mongo2:27017");
  assert.equal(downMembers(status).length, 1);
});
