// Claims outbox events with a lease and MERGEs them into Oracle CPDB.
// Address, then account, then account-address link, in one transaction.

import oracledb from "oracledb";
import { mongoClient } from "./mongo.js";
import {
  ACCOUNT_COLUMNS, ADDRESS_COLUMNS, ASSET_COLUMNS, LINK_COLUMNS,
  bindsFor, mergeAccountSql, mergeAddressSql, mergeAssetSql, mergeLinkSql,
  oracleConnectString, touchAssetSql,
} from "./legacysql.js";
import { ODL_DB } from "./tables.js";

const uri = process.env.MONGODB_URI
  || "mongodb://admin:admin@atlas:27017/?directConnection=true&authSource=admin";
const leaseMs = Number(process.env.SYNC_LEASE_MS || 20000);
const pollMs = Number(process.env.SYNC_POLL_MS || 400);

function log(message) {
  console.log(`telco-odl: ${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffMs(attempts) {
  return Math.min(30000, 1000 * (2 ** Math.max(0, attempts - 1)));
}

async function mergeAll(connection, rows) {
  const address = rows.CP_ADDRESS?.[0];
  const account = rows.CP_ACCOUNT?.[0];
  const link = rows.CP_ACCNT_ADDR?.[0];
  if (!address || !account || !link) throw new Error("outbox payload is missing a CPDB row");
  await connection.execute(mergeAddressSql, bindsFor(address, ADDRESS_COLUMNS), { autoCommit: false });
  await connection.execute(mergeAccountSql, bindsFor(account, ACCOUNT_COLUMNS), { autoCommit: false });
  await connection.execute(mergeLinkSql, bindsFor(link, LINK_COLUMNS), { autoCommit: false });
  await connection.commit();
}

async function mergePurchase(connection, payload) {
  const asset = payload.rows?.CP_ASSET_INSTANCE?.[0];
  if (asset) {
    await connection.execute(mergeAssetSql, bindsFor(asset, ASSET_COLUMNS), { autoCommit: false });
    await connection.commit();
    return;
  }
  if (!payload.touchAssetId) throw new Error("purchase payload has nothing to sync");
  const result = await connection.execute(
    touchAssetSql,
    { row_id: payload.touchAssetId },
    { autoCommit: false },
  );
  if (!result.rowsAffected) throw new Error(`purchase did not match Oracle line ${payload.touchAssetId}`);
  await connection.commit();
}

async function openOracle() {
  return oracledb.getConnection({
    user: "CPDB",
    password: process.env.CPDB_PASSWORD || "Cpdb26ai",
    connectString: oracleConnectString(),
  });
}

async function main() {
  const client = mongoClient(uri, { maxPoolSize: 5 });
  await client.connect();
  const db = client.db(ODL_DB);
  const outbox = db.collection("outbox");
  const customer360 = db.collection("customer360");
  log("sync-back started");
  while (true) {
    let claimed;
    try {
      claimed = await outbox.findOneAndUpdate(
      {
        status: { $in: ["PENDING", "RETRYING"] },
        nextAttemptAt: { $lte: new Date() },
        $or: [{ leaseUntil: null }, { leaseUntil: { $lt: new Date() } }],
      },
      {
        $set: { leaseUntil: new Date(Date.now() + leaseMs), status: "RETRYING" },
        $inc: { attempts: 1 },
      },
      { sort: { createdAt: 1 }, returnDocument: "after" },
    );
    } catch (error) {
      log(`outbox read failed: ${error.message}`);
      await sleep(1000);
      continue;
    }
    if (!claimed) {
      await sleep(pollMs);
      continue;
    }
    let connection;
    try {
      connection = await openOracle();
      if (claimed.payload?.kind === "purchase") await mergePurchase(connection, claimed.payload);
      else await mergeAll(connection, claimed.payload.rows);
      await outbox.updateOne(
        { _id: claimed._id },
        { $set: { status: "DONE", leaseUntil: null, doneAt: new Date(), lastError: null } },
      );
      if (claimed.payload?.kind === "purchase" && claimed.payload.orderId) {
        await customer360.updateOne(
          { _id: claimed.accountId, "extensions.orders.id": claimed.payload.orderId },
          { $set: { "extensions.orders.$.status": "active", "extensions.orders.$.activatedAt": new Date() } },
        );
      }
      log(`merged ${claimed.accountNo} into Oracle`);
    } catch (error) {
      const delay = backoffMs(claimed.attempts || 1);
      await outbox.updateOne(
        { _id: claimed._id },
        {
          $set: {
            status: "RETRYING",
            leaseUntil: null,
            nextAttemptAt: new Date(Date.now() + delay),
            lastError: String(error.message || error).slice(0, 500),
          },
        },
      );
      log(`retry ${claimed.accountNo} in ${delay}ms (${error.message})`);
      await sleep(Math.min(delay, 2000));
    } finally {
      if (connection) await connection.close().catch(() => {});
    }
  }
}

main().catch((error) => {
  console.error(`telco-odl: sync-back failed: ${error.stack || error.message}`);
  process.exit(1);
});
