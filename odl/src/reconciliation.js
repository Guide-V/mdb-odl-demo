import { catalogItem } from "./care.js";
import { formatPurchaseIds } from "./purchase.js";
import { orderCounts } from "./orders.js";

// Read both sides at the same majority-committed point. Starting from the
// outbox's account IDs would silently skip a customer's only missing event.
async function purchaseSnapshot({ client, customer360, outbox }) {
  return client.withSession({ snapshot: true }, async (session) => {
    const customers = await customer360.find(
      { "extensions.orders.0": { $exists: true } },
      { session, timeoutMS: 5000, projection: {
        "extensions.orders.id": 1, "extensions.orders.sku": 1, "extensions.orders.kind": 1,
      } },
    ).toArray();
    const events = await outbox.find(
      { "payload.kind": "purchase" },
      { session, timeoutMS: 5000, projection: {
        _id: 0, accountId: 1, status: 1, "payload.orderId": 1,
        "payload.rows.CP_ASSET_INSTANCE.ROW_ID": 1, "payload.touchAssetId": 1,
      } },
    ).toArray();
    const orders = customers.flatMap((doc) => doc.extensions.orders.map((order) => ({
      ...order, accountId: doc._id,
    })));
    return { orders, events };
  });
}

async function readAssets(withOracle, ids) {
  return withOracle(async (connection) => {
    const previous = connection.callTimeout;
    try {
      connection.callTimeout = Math.min(previous || 3000, 3000);
      return await readAssetBatches(connection, ids);
    } finally {
      connection.callTimeout = previous;
    }
  });
}

async function readAssetBatches(connection, ids) {
  const assets = new Map();
  for (let start = 0; start < ids.length; start += 500) {
    const batch = ids.slice(start, start + 500);
    const binds = batch.map((_, index) => `:${index + 1}`).join(", ");
    const result = await connection.execute(
      `SELECT ai.row_id, ai.asset_num, sa.root_row_id, ai.product_name
       FROM cp_asset_instance ai
       LEFT JOIN cp_account sa ON sa.row_id = ai.service_account_id
       WHERE ai.row_id IN (${binds})`, batch,
    );
    for (const [id, assetNum, accountId, product] of result.rows) {
      assets.set(id, { assetNum, accountId, product });
    }
  }
  return assets;
}

function compareSnapshot({ orders, events }) {
  const issues = [];
  const expected = [];
  const seen = new Set();
  const byId = new Map();
  let unverifiedTopups = 0;
  for (const event of events) {
    const orderId = event.payload?.orderId;
    if (byId.has(orderId)) issues.push({ orderId, reason: "duplicateOutbox" });
    byId.set(orderId, event);
  }
  for (const { id: orderId, sku, kind, accountId } of orders) {
    const issue = (reason) => issues.push({ orderId, reason });
    if (seen.has(orderId)) {
      issue("duplicateOrder");
      continue;
    }
    seen.add(orderId);
    const event = byId.get(orderId);
    if (!event) issue("missingOutbox");
    else if (event.accountId !== accountId) issue("wrongAccount");
    else if (!["DONE", "PENDING", "RETRYING"].includes(event.status)) issue("invalidStatus");

    const item = catalogItem(sku);
    if (!/^PO\d{8}$/.test(orderId) || orderId === "PO00000000" || !item || item.kind !== kind) {
      issue("invalidOrder");
    } else if (kind === "topup") {
      // Sync-back touches a shared line. Its modification counter cannot
      // identify the purchase that changed it.
      unverifiedTopups += 1;
      if (event && !event.payload.touchAssetId) issue("invalidTouch");
    } else if (item.writesAsset) {
      const { rowId, assetNum } = formatPurchaseIds(orderId.slice(2));
      const rows = event?.payload.rows?.CP_ASSET_INSTANCE;
      if (event && (rows?.length !== 1 || rows[0]?.ROW_ID !== rowId)) issue("wrongOutboxAsset");
      const queued = event?.status === "PENDING" || event?.status === "RETRYING";
      expected.push({ orderId, rowId, assetNum, accountId, product: item.productName, queued });
    } else {
      issue("unsupportedOrder");
    }
  }
  for (const orderId of byId.keys()) {
    if (!seen.has(orderId)) issues.push({ orderId, reason: "orphanOutbox" });
  }
  return { expected, issues, unverifiedTopups };
}

async function reconcile(sources) {
  const checkedAt = Date.now();
  let snapshot;
  try {
    snapshot = await purchaseSnapshot(sources);
  } catch {
    return {
      checkedAt, state: "unavailable", unavailable: "mongo", lost: null, issues: [],
      committed: null, outbox: null, done: null, pending: null, retrying: null,
      missingOutbox: null, orphanOutbox: null, unverifiedTopups: null,
      assetsExpected: null, assetsFound: null, missingOracle: null,
    };
  }
  const { expected, issues, unverifiedTopups } = compareSnapshot(snapshot);
  const { synced, pending, retrying } = orderCounts(snapshot.events);
  const result = {
    checkedAt, committed: snapshot.orders.length, outbox: snapshot.events.length,
    done: synced, pending, retrying, unverifiedTopups, assetsExpected: expected.length,
    missingOutbox: issues.filter((issue) => issue.reason === "missingOutbox").length,
    orphanOutbox: issues.filter((issue) => issue.reason === "orphanOutbox").length,
    unavailable: null, lost: null, assetsFound: null, missingOracle: null, issues,
  };
  let assets;
  if (expected.length) {
    try {
      assets = await readAssets(sources.withOracle, expected.map((e) => e.rowId));
    } catch {
      return { ...result, state: "unavailable", unavailable: "oracle" };
    }
  }
  let assetsFound = 0;
  let missingOracle = 0;
  for (const { orderId, rowId, assetNum, accountId, product, queued } of expected) {
    const row = assets.get(rowId);
    if (!row) {
      if (!queued) {
        missingOracle += 1;
        issues.push({ orderId, reason: "missingOracle" });
      }
    } else if (row.assetNum !== assetNum || row.accountId !== accountId || row.product !== product) {
      issues.push({ orderId, reason: "wrongOracleAsset" });
    } else {
      assetsFound += 1;
    }
  }

  // Only a nonempty, settled, identifiable cohort supports a loss count.
  // A queued event can legitimately be on either side of Oracle's commit.
  let state = "verified";
  if (issues.length) state = "mismatch";
  else if (!result.committed) state = "empty";
  else if (pending + retrying) state = "waiting";
  else if (unverifiedTopups) state = "partial";
  const countable = expected.length > 0 && !unverifiedTopups && !pending && !retrying
    && issues.length === missingOracle;
  return { ...result, state, assetsFound, missingOracle, lost: countable ? missingOracle : null };
}

// On demand only. Concurrent callers share a check, never a stale result.
export function createReconciler(sources) {
  let running;
  return () => {
    running ??= reconcile(sources).finally(() => { running = null; });
    return running;
  };
}
