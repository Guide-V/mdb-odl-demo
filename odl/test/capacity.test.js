import assert from "node:assert/strict";
import test from "node:test";
import { capacityFreed } from "../src/capacity.js";
import { purchasePauses, readsOracle } from "../src/architecture.js";

test("capacity freed is the difference of two measured CPU readings", () => {
  assert.equal(capacityFreed(null, 8).ready, false);
  assert.equal(capacityFreed(154, null).ready, false);
  const freed = capacityFreed(154.4, 7.8);
  assert.equal(freed.ready, true);
  assert.equal(freed.onOracle, 154.4);
  assert.equal(freed.onOdl, 7.8);
  assert.equal(freed.points, 146.6);
});

test("only lift-only reads Oracle, and only phase 1 pauses a purchase", () => {
  assert.equal(readsOracle("lift"), true);
  assert.equal(readsOracle("1"), false);
  assert.equal(readsOracle("2"), false);
  assert.equal(readsOracle("live"), false);
  assert.equal(purchasePauses("1"), true);
  assert.equal(purchasePauses("lift"), false);
  assert.equal(purchasePauses("2"), false);
});
