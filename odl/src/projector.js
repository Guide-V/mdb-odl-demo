// Rebuilds telco_odl.customer360 from telco_raw change streams.
// A cold start (no resume token) rebuilds every customer, then follows the stream.

import { buildCustomer360, rowFromRaw, withExtensions } from "./model.js";
import { mongoClient } from "./mongo.js";
import { ODL_DB, RAW_DB, RAW_TABLES } from "./tables.js";
import { ensureCustomer360 } from "./init.js";

const uri = process.env.MONGODB_URI
  || "mongodb://admin:admin@atlas:27017/?directConnection=true&authSource=admin";
const batchMs = Number(process.env.PROJECTOR_BATCH_MS || 200);

function log(message) {
  console.log(`telco-odl: ${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function accountRoots(raw, accountIds) {
  const ids = [...new Set(accountIds.filter(Boolean))];
  if (ids.length === 0) return [];
  const docs = await raw.collection("CP_ACCOUNT").find({ "_id.ROW_ID": { $in: ids } }).toArray();
  return [...new Set(docs.map((doc) => {
    const row = rowFromRaw(doc);
    return row.ROOT_ROW_ID || (row.ACCOUNT_TYPE === "Customer" ? row.ROW_ID : null);
  }).filter(Boolean))];
}

async function customerIdsForChange(raw, change) {
  const source = change.fullDocument || change.fullDocumentBeforeChange;
  const row = rowFromRaw(source);
  if (!row) return [];
  const coll = change.ns?.coll;
  if (coll === "CP_ACCOUNT") {
    return [row.ROOT_ROW_ID || (row.ACCOUNT_TYPE === "Customer" ? row.ROW_ID : null)].filter(Boolean);
  }
  if (coll === "CP_BILL_PROFILE" || coll === "CP_ACCNT_ADDR") {
    return accountRoots(raw, [row.ACCOUNT_ID]);
  }
  if (coll === "CP_ASSET_INSTANCE") {
    return accountRoots(raw, [row.SERVICE_ACCOUNT_ID]);
  }
  if (coll === "CP_ADDRESS") {
    const links = await raw.collection("CP_ACCNT_ADDR").find({ ADDRESS_ID: row.ROW_ID }).toArray();
    return accountRoots(raw, links.map((link) => rowFromRaw(link).ACCOUNT_ID));
  }
  if (coll === "CP_ZIPCODE") {
    const addresses = await raw.collection("CP_ADDRESS").find({ ZIPCODE: row.ZIPCODE }).toArray();
    const addressIds = addresses.map((address) => rowFromRaw(address).ROW_ID);
    if (addressIds.length === 0) return [];
    const links = await raw.collection("CP_ACCNT_ADDR").find({ ADDRESS_ID: { $in: addressIds } }).toArray();
    return accountRoots(raw, links.map((link) => rowFromRaw(link).ACCOUNT_ID));
  }
  return [];
}

async function readCustomerParts(raw, odl, caIds) {
  const accounts = (await raw.collection("CP_ACCOUNT").find({
    $or: [{ ROOT_ROW_ID: { $in: caIds } }, { "_id.ROW_ID": { $in: caIds } }],
  }).toArray()).map(rowFromRaw);
  const accountIds = accounts.map((account) => account.ROW_ID);
  const links = (await raw.collection("CP_ACCNT_ADDR").find({
    ACCOUNT_ID: { $in: accountIds },
  }).toArray()).map(rowFromRaw);
  const addresses = (await raw.collection("CP_ADDRESS").find({
    "_id.ROW_ID": { $in: links.map((link) => link.ADDRESS_ID) },
  }).toArray()).map(rowFromRaw);
  const zips = (await raw.collection("CP_ZIPCODE").find({
    "_id.ZIPCODE": { $in: addresses.map((address) => address.ZIPCODE) },
  }).toArray()).map(rowFromRaw);
  const billingIds = accounts.filter((account) => account.ACCOUNT_TYPE === "Billing").map((account) => account.ROW_ID);
  const bills = (await raw.collection("CP_BILL_PROFILE").find({
    ACCOUNT_ID: { $in: billingIds },
  }).toArray()).map(rowFromRaw);
  const serviceIds = accounts.filter((account) => account.ACCOUNT_TYPE === "Service").map((account) => account.ROW_ID);
  const assets = (await raw.collection("CP_ASSET_INSTANCE").find({
    SERVICE_ACCOUNT_ID: { $in: serviceIds },
  }).toArray()).map(rowFromRaw);
  const existing = await odl.collection("customer360").find(
    { _id: { $in: caIds } },
    { projection: { extensions: 1 } },
  ).toArray();
  return { accounts, addresses, links, zipcodes: zips, billProfiles: bills, assets, existing };
}

async function writeCustomers(customer360, caIds, parts) {
  const previous = new Map((parts.existing || []).map((doc) => [doc._id, doc]));
  const docs = buildCustomer360(parts).map((doc) => withExtensions(doc, previous.get(doc._id)));
  const present = new Set(docs.map((doc) => doc._id));
  const ops = docs.map((doc) => ({
    replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true },
  }));
  for (const id of caIds) {
    if (!present.has(id)) ops.push({ deleteOne: { filter: { _id: id } } });
  }
  if (ops.length > 0) await customer360.bulkWrite(ops, { ordered: false });
  return docs.length;
}

async function fullRebuild(raw, odl) {
  const customers = await raw.collection("CP_ACCOUNT").find(
    { ACCOUNT_TYPE: "Customer" },
    { projection: { "_id.ROW_ID": 1 } },
  ).toArray();
  const caIds = customers.map((doc) => doc._id?.ROW_ID).filter(Boolean);
  log(`full rebuild of ${caIds.length} customers`);
  const chunk = 2000;
  let written = 0;
  for (let i = 0; i < caIds.length; i += chunk) {
    const slice = caIds.slice(i, i + chunk);
    const parts = await readCustomerParts(raw, odl, slice);
    written += await writeCustomers(odl.collection("customer360"), slice, parts);
  }
  log(`full rebuild wrote ${written} customer360 documents`);
}

async function applyBatch(raw, odl, changes) {
  const caIds = new Set();
  for (const change of changes) {
    if (change.operationType === "drop" || change.operationType === "invalidate") continue;
    for (const id of await customerIdsForChange(raw, change)) caIds.add(id);
  }
  const ids = [...caIds];
  if (ids.length === 0) return;
  const parts = await readCustomerParts(raw, odl, ids);
  const written = await writeCustomers(odl.collection("customer360"), ids, parts);
  log(`projected ${ids.length} customers (${written} documents) from ${changes.length} events`);
}

async function main() {
  const client = mongoClient(uri);
  await client.connect();
  const raw = client.db(RAW_DB);
  const odl = client.db(ODL_DB);
  await ensureCustomer360(odl, raw);
  const state = odl.collection("projector_state");
  while (true) {
    const saved = await state.findOne({ _id: "main" });
    const watchOptions = { fullDocument: "updateLookup", fullDocumentBeforeChange: "whenAvailable" };
    if (saved?.token) watchOptions.resumeAfter = saved.token;
    let stream;
    try {
      stream = raw.watch(
        [{ $match: { "ns.coll": { $in: RAW_TABLES } } }],
        watchOptions,
      );
    } catch (error) {
      log(`change stream open failed: ${error.message}`);
      await sleep(1000);
      continue;
    }
    // Open the stream first so events during the rebuild are not lost.
    // A reconnect with no token rebuilds again: the new stream only sees
    // what happens next, and the rebuild covers everything already landed.
    if (!saved?.token) {
      log("no resume token, rebuilding customer360");
      await fullRebuild(raw, odl);
    } else {
      log("resuming customer360 from the saved change-stream token");
    }

    const pending = [];
    let closed = false;
    const reader = (async () => {
      try {
        for await (const change of stream) pending.push(change);
      } catch (error) {
        closed = true;
        log(`change stream ended: ${error.message}`);
      }
    })();
    reader.catch((error) => log(`change stream reader failed: ${error.message}`));

    while (!closed) {
      await sleep(batchMs);
      if (pending.length === 0) continue;
      const batch = pending.splice(0, pending.length);
      try {
        await applyBatch(raw, odl, batch);
        const token = batch[batch.length - 1]?._id;
        if (token) {
          await state.updateOne({ _id: "main" }, { $set: { token, updatedAt: new Date() } }, { upsert: true });
        }
      } catch (error) {
        log(`batch failed: ${error.stack || error.message}`);
        pending.unshift(...batch);
        await sleep(1000);
      }
    }
    await stream.close().catch(() => {});
    log("reconnecting the change stream");
    await sleep(500);
  }
}

main().catch((error) => {
  console.error(`telco-odl: projector failed: ${error.stack || error.message}`);
  process.exit(1);
});
