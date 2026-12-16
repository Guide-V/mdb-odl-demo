import assert from "node:assert/strict";
import test from "node:test";
import { buildArchitecture } from "../src/architecture.js";
import { composePurchase } from "../src/purchase.js";
import { createReconciler } from "../src/reconciliation.js";
import { queueSummary } from "../src/orders.js";

function purchase(seq, sku = "addon-esim", status = "DONE") {
  const doc = {
    _id: "CA20",
    billingAccounts: [{ serviceAccounts: [{ rowId: "SA20", assets: [{ rowId: "AI20" }] }] }],
  };
  const { order, payload } = composePurchase({ doc, sku, seq });
  const asset = payload.rows.CP_ASSET_INSTANCE?.[0];
  return {
    order,
    event: { accountId: doc._id, status, payload },
    asset: asset && [asset.ROW_ID, asset.ASSET_NUM, doc._id, asset.PRODUCT_NAME],
  };
}

function fixture(purchases, overrides = {}) {
  const session = {};
  const queries = [];
  const { events = purchases.map((p) => p.event), assets = purchases.map((p) => p.asset).filter(Boolean) } = overrides;
  const collection = (rows) => ({
    find(filter, options) {
      queries.push({ filter, session: options.session });
      return { toArray: async () => rows };
    },
  });
  const reconcile = createReconciler({
    client: {
      async withSession(options, callback) {
        queries.push(options);
        return callback(session);
      },
    },
    customer360: collection([{ _id: "CA20", extensions: { orders: purchases.map((p) => p.order) } }]),
    outbox: collection(events),
    withOracle: (callback) => callback({
      async execute(sql, binds) {
        queries.push({ sql, binds });
        return { rows: assets.filter(([id]) => binds.includes(id)) };
      },
    }),
    ...overrides,
  });
  return { reconcile, queries, session };
}

test("a read-only check uses one Mongo snapshot and queries Oracle by derived IDs, never by DONE counts", async () => {
  const { reconcile, queries, session } = fixture([purchase(1), purchase(2, "addon-roam")]);
  const [result, same] = await Promise.all([reconcile(), reconcile()]);
  assert.deepEqual(result, same);
  assert.equal(result.state, "verified");
  assert.equal(result.committed, 2);
  assert.equal(result.outbox, 2);
  assert.equal(result.assetsFound, 2);
  assert.equal(result.lost, 0);
  assert.equal(queries.length, 4);
  assert.deepEqual(queries[0], { snapshot: true });
  assert.equal(queries[1].session, session);
  assert.equal(queries[2].session, session);
  assert.deepEqual(queries[2].filter, { "payload.kind": "purchase" });
  assert.match(queries[3].sql, /FROM cp_asset_instance/i);
  assert.match(queries[3].sql, /IN \(:1, :2\)/);
  assert.deepEqual(queries[3].binds, ["PX00000001", "PX00000002"]);
});

test("a missing event and an unrelated event do not cancel, even when counts match", async () => {
  const { reconcile, queries } = fixture([purchase(1)], { events: [purchase(2).event] });
  const result = await reconcile();
  assert.equal(result.missingOutbox, 1);
  assert.equal(result.orphanOutbox, 1);
  assert.equal(result.state, "mismatch");
  assert.equal(result.lost, null);
  assert.deepEqual(queries.at(-1).binds, ["PX00000001"]);
});

test("a DONE event needs the actual Oracle asset for this account and product", async () => {
  const item = purchase(7);
  const missing = await fixture([item], { assets: [] }).reconcile();
  assert.equal(missing.state, "mismatch");
  assert.equal(missing.missingOracle, 1);
  assert.equal(missing.lost, 1);
  assert.deepEqual(missing.issues, [{ orderId: "PO00000007", reason: "missingOracle" }]);
  for (const column of [1, 2, 3]) {
    const wrong = item.asset.with(column, "different");
    const result = await fixture([item], { assets: [wrong] }).reconcile();
    assert.equal(result.state, "mismatch");
    assert.equal(result.assetsFound, 0);
    assert.notEqual(result.lost, 0);
  }
});

test("duplicates, invalid statuses, wrong customer or wrong outbox asset cannot pass", async () => {
  const item = purchase(1);
  const event = item.event;
  for (const events of [
    [event, event],
    [{ ...event, status: "DROPPED" }],
    [{ ...event, accountId: "CA999" }],
    [{ ...event, payload: { ...event.payload, rows: purchase(2).event.payload.rows } }],
  ]) {
    const result = await fixture([item], { events }).reconcile();
    assert.equal(result.state, "mismatch");
    assert.equal(result.lost, null);
  }
  assert.equal((await fixture([item, item]).reconcile()).state, "mismatch");
});

test("queued writes are not missing assets, even during Oracle commit before DONE", async () => {
  const pending = purchase(4, "addon-esim", "PENDING");
  const retry = purchase(5, "addon-esim", "RETRYING");
  const result = await fixture([pending, retry], { assets: [retry.asset] }).reconcile();
  assert.equal(result.state, "waiting");
  assert.equal(result.pending, 1);
  assert.equal(result.retrying, 1);
  assert.equal(result.assetsFound, 1);
  assert.equal(result.missingOracle, 0);
  assert.equal(result.lost, null);
});

test("an empty cohort or a line touch never establishes zero lost", async () => {
  const empty = await fixture([]).reconcile();
  assert.equal(empty.state, "empty");
  assert.equal(empty.lost, null);
  const topup = purchase(2, "topup-100");
  const { reconcile, queries } = fixture([topup]);
  const result = await reconcile();
  assert.equal(result.state, "partial");
  assert.equal(result.unverifiedTopups, 1);
  assert.equal(result.lost, null);
  assert.equal(queries.length, 3);
  const mixed = await fixture([purchase(1), topup]).reconcile();
  assert.equal(mixed.assetsFound, 1);
  assert.equal(mixed.unverifiedTopups, 1);
  assert.equal(mixed.lost, null);
});

test("failed reads preserve available evidence and never imply a successful check", async () => {
  const fail = async () => { throw new Error("offline"); };
  const oracle = await fixture([purchase(1)], { withOracle: fail }).reconcile();
  assert.equal(oracle.state, "unavailable");
  assert.equal(oracle.unavailable, "oracle");
  assert.equal(oracle.committed, 1);
  assert.equal(oracle.assetsFound, null);
  assert.equal(oracle.missingOracle, null);
  assert.equal(oracle.lost, null);
  const mongo = await fixture([purchase(1)], { client: { withSession: fail } }).reconcile();
  assert.equal(mongo.unavailable, "mongo");
  assert.equal(mongo.committed, null);
  assert.equal(mongo.lost, null);
});

test("a failed second Oracle batch invalidates partial results and restores the pooled timeout", async () => {
  const items = Array.from({ length: 501 }, (_, i) => purchase(i + 1));
  const connection = {
    callTimeout: 0,
    async execute(_, binds) {
      if (binds.length === 1) throw new Error("disconnected");
      return { rows: items.slice(0, 500).map((item) => item.asset) };
    },
  };
  const result = await fixture(items, { withOracle: (callback) => callback(connection) }).reconcile();
  assert.equal(result.unavailable, "oracle");
  assert.equal(result.assetsFound, null);
  assert.equal(result.lost, null);
  assert.equal(connection.callTimeout, 0);
});

test("live outbox counters and architecture never infer loss from queue status", () => {
  const orders = queueSummary([{ _id: "DONE", count: 2 }, { _id: "UNKNOWN", count: 1 }]);
  assert.equal(orders.accepted, 3);
  assert.equal(orders.synced, 2);
  assert.equal(orders.unclassified, 1);
  assert.equal(orders.lost, null);
  assert.equal(buildArchitecture({ orders }).orders.lost, null);
  const unavailable = queueSummary(null);
  assert.equal(unavailable.accepted, null);
  const view = buildArchitecture({ orders: unavailable });
  assert.equal(view.edges.writeback.tone, "unavailable");
  assert.equal(view.edges.writeback.lost, null);
});
