// ODL HTTP API: Customer 360 reads, the legacy join, Oracle asset updates,
// and POST /customer-account/v3/customer/accounts.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import oracledb from "oracledb";
import { readCampaign } from "./campaign.js";
import { campaignReaders, oraclePool, pooled } from "./campaign-db.js";
import { lagByMember, pauseWindow, sourceState } from "./cdc-drill.js";
import { mongoClient } from "./mongo.js";
import { createDrills } from "./drills.js";
import { addFourthMember } from "./scale.js";
import { buildCustomer360, esimAddon, rowFromRaw } from "./model.js";
import {
  ACCOUNT_SEQ_START, composeCreateRows, formatAccountNo, validateCreateAccount, RequestError,
} from "./validate.js";
import {
  accountTreeSql, addressTreeSql, assetTreeSql, billTreeSql, legacyJoinSql, linkTreeSql,
  touchAssetSql, updateAssetSql, zipTreeSql,
} from "./legacysql.js";
import { ODL_DB, RAW_DB } from "./tables.js";
import { nameSearchPipeline, withPersonaFirst } from "./search.js";
import { ensureCatalog } from "./catalog.js";
import { ageLabel, ageMs, billingCsv, lastNight, parseBillingCsv } from "./batch.js";
import { PERSONA_ID, legacyCustomer, promoOffer, selfCareView } from "./care.js";
import { createFileStore, ftpGet, ftpPut, startFtp } from "./ftpd.js";
import { queryBillingSql } from "./sqlbill.js";
import { catalogSearchPipeline } from "./care.js";
import { composePurchase } from "./purchase.js";
import {
  applyPhase, billingFromFile, buildArchitecture, channelReadsOracle, normalizePhase,
  normalizeReadPaths, purchasePauses, withMemberConfig,
} from "./architecture.js";
import { impactDelta, redoPerMinute } from "./impact.js";
import { readOracleCpu } from "./oraclecpu.js";

const uri = process.env.MONGODB_URI
  || "mongodb://admin:admin@127.0.0.1:27017/?directConnection=true&authSource=admin";
const port = Number(process.env.PORT || 3000);
const publicDir = process.env.PUBLIC_DIR || new URL("../public/", import.meta.url).pathname;

const client = mongoClient(uri);
await client.connect();
const raw = client.db(RAW_DB);
const odl = client.db(ODL_DB);
const customer360 = odl.collection("customer360");
const outbox = odl.collection("outbox");
const counters = odl.collection("counters");

function log(message) {
  console.log(`telco-odl: ${message}`);
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function send(res, status, body) {
  const payload = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": payload.length,
  });
  res.end(payload);
}

const withOracle = pooled(await oraclePool());
const readers = campaignReaders(withOracle, customer360);

async function nextPurchaseSeq(session) {
  const doc = await counters.findOneAndUpdate(
    { _id: "purchaseSeq" },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", session },
  );
  const seq = doc?.seq ?? doc?.value?.seq;
  if (!seq) throw new Error("purchase sequence was not allocated");
  return seq;
}

async function orderStatusMap(accountId) {
  const events = await outbox.find(
    { accountId, "payload.kind": "purchase" },
    { projection: { status: 1, "payload.orderId": 1 } },
  ).toArray();
  return new Map(events.map((event) => [event.payload?.orderId, event.status]));
}

async function careFor(accountId) {
  const started = Date.now();
  const doc = await customer360.findOne({ _id: accountId });
  if (!doc) return null;
  const outboxByOrder = doc.extensions?.orders?.length ? await orderStatusMap(accountId) : new Map();
  const care = selfCareView(doc, { outboxByOrder });
  return { source: "customer360", ms: Date.now() - started, care };
}

async function oracleCare(accountId) {
  const started = Date.now();
  const rows = await legacyRows(accountId);
  const doc = legacyCustomer(rows);
  if (!doc) return null;
  const care = selfCareView(doc);
  return { source: "oracle", via: "node-oracledb", ms: Date.now() - started, care };
}

function unreachable() {
  const error = new Error("Can't reach the database");
  error.status = 503;
  error.code = "unreachable";
  return error;
}

async function oracleIsDown() {
  const status = await drills.statusView();
  const phase = status.oracle?.phase;
  return phase === "down" || phase === "starting";
}

async function careForChannel(accountId, channel) {
  if (!channelReadsOracle(demoPhase, readPaths, channel)) return careFor(accountId);
  try {
    return await oracleCare(accountId);
  } catch (error) {
    if (error?.code === "unreachable") throw error;
    throw unreachable();
  }
}

async function careForPhase(accountId) {
  return careForChannel(accountId, "mytelco");
}

async function nextAccountSeq(session) {
  const doc = await counters.findOneAndUpdate(
    { _id: "accountNum" },
    { $inc: { seq: 1 } },
    { returnDocument: "after", session },
  );
  const seq = doc?.seq ?? doc?.value?.seq;
  if (!seq || seq < ACCOUNT_SEQ_START) {
    throw new Error(`account sequence ${seq} is below ${ACCOUNT_SEQ_START}`);
  }
  return seq;
}

async function findZip(zipcode) {
  const doc = await raw.collection("CP_ZIPCODE").findOne({ "_id.ZIPCODE": zipcode });
  if (!doc) return null;
  return {
    ZIPCODE: doc._id.ZIPCODE,
    SUBDISTRICT_TH: doc.SUBDISTRICT_TH,
    DISTRICT_TH: doc.DISTRICT_TH,
    PROVINCE_TH: doc.PROVINCE_TH,
    SUBDISTRICT_EN: doc.SUBDISTRICT_EN,
    DISTRICT_EN: doc.DISTRICT_EN,
    PROVINCE_EN: doc.PROVINCE_EN,
  };
}

function summary(doc) {
  return {
    accountId: doc.accountId,
    accountNo: doc.accountNo,
    name: doc.name,
    nationalId: doc.nationalId,
    mobiles: doc.mobiles || [],
  };
}

async function searchCustomers(q) {
  const query = String(q || "").trim();
  if (channelReadsOracle(demoPhase, readPaths, "agent")) {
    if (await oracleIsDown()) throw unreachable();
    const care = await oracleCare(PERSONA_ID);
    const name = care?.care?.name || "";
    const customers = query && name.includes(query)
      ? [{
        accountId: care.care.accountId,
        accountNo: care.care.accountNo,
        name,
        nationalId: care.care.nationalId,
        mobiles: [],
      }]
      : [];
    return { source: "oracle", customers };
  }
  if (query) noteActivity("search");
  const docs = await customer360.aggregate(nameSearchPipeline(query)).toArray();
  let customers = docs.map(summary);
  if (query) {
    const persona = await customer360.findOne({ _id: PERSONA_ID }, { projection: { name: 1, accountId: 1, accountNo: 1, nationalId: 1, mobiles: 1 } });
    if (persona?.name && persona.name.includes(query)) {
      customers = withPersonaFirst(customers, summary(persona));
    }
  }
  return { source: "search", customers };
}

async function createPurchase(body) {
  if (purchasePauses(demoPhase)) {
    if (channelReadsOracle(demoPhase, readPaths, "mytelco") && await oracleIsDown()) throw unreachable();
    const error = new RequestError(409, "EX5007", "Purchases pause. Phase 1 has no outbox yet.");
    error.code = "paused";
    throw error;
  }
  const accountId = body.accountId;
  if (!accountId) throw new RequestError(400, "EX5007", "accountId is required");
  const doc = await customer360.findOne({ _id: accountId });
  if (!doc) {
    const error = new RequestError(404, "EX5007", "Customer was not found");
    throw error;
  }
  const session = client.startSession();
  let created;
  try {
    await session.withTransaction(async () => {
      const seq = await nextPurchaseSeq(session);
      const built = composePurchase({ doc, sku: body.sku, seq });
      await customer360.updateOne(
        { _id: accountId },
        { $push: { "extensions.orders": built.order } },
        { session },
      );
      await outbox.insertOne({
        status: "PENDING",
        attempts: 0,
        nextAttemptAt: new Date(),
        leaseUntil: null,
        accountId,
        accountNo: doc.accountNo,
        payload: built.payload,
        createdAt: new Date(),
      }, { session });
      created = { accountId, order: built.order };
    });
  } finally {
    await session.endSession();
  }
  return created;
}

async function claimPromo(accountId) {
  const oracle = channelReadsOracle(demoPhase, readPaths, "mytelco");
  const started = performance.now();
  const doc = oracle
    ? await readers.oracle(accountId, "lookup", "oracle").catch(() => { throw unreachable(); })
    : await customer360.findOne(
      { _id: accountId }, { projection: { name: 1, accountId: 1, accountNo: 1, status: 1 } },
    );
  if (!doc) throw new RequestError(404, "EX5007", "Customer was not found");
  return {
    source: oracle ? "oracle" : "customer360",
    via: oracle ? "node-oracledb" : "mongodb",
    granted: true,
    accountId: doc.accountId || doc._id,
    name: doc.name,
    offer: promoOffer(),
    ms: Math.round(performance.now() - started),
  };
}

async function searchCatalog(q) {
  if (channelReadsOracle(demoPhase, readPaths, "mytelco")) {
    if (await oracleIsDown()) throw unreachable();
  }
  const query = String(q || "").trim();
  if (!query) return { source: "search", results: [] };
  noteActivity("search");
  const docs = await odl.collection("catalog").aggregate(catalogSearchPipeline(query)).toArray();
  return {
    source: "search",
    results: docs.map((item) => ({
      sku: item._id,
      kind: item.kind,
      nameTh: item.nameTh,
      nameEn: item.nameEn,
      blurbTh: item.blurbTh,
      blurbEn: item.blurbEn,
      priceThb: item.priceThb,
      dataMb: item.dataMb || 0,
      voiceMin: item.voiceMin || 0,
    })),
  };
}

async function createAccount(body) {
  const zip = await validateCreateAccount(body, {
    findZip,
    findNationalId: (nationalId) => customer360.findOne({ nationalId }, { projection: { _id: 1 } }),
  });
  const session = client.startSession();
  let created;
  try {
    await session.withTransaction(async () => {
      const again = await customer360.findOne({ nationalId: body.idCardNum }, { session, projection: { _id: 1 } });
      if (again) {
        const error = new RequestError(422, "EB0698", "Failed Qualification");
        throw error;
      }
      const seq = await nextAccountSeq(session);
      const accountNo = formatAccountNo(seq);
      const accountId = `OD${seq}`;
      const ids = {
        accountNo,
        accountId,
        addressId: `OA${seq}`,
        linkId: `OL${seq}`,
        createdAt: new Date(),
      };
      const parts = composeCreateRows(body, zip, ids);
      const [doc] = buildCustomer360(parts);
      await customer360.insertOne(doc, { session });
      await outbox.insertOne({
        status: "PENDING",
        attempts: 0,
        nextAttemptAt: new Date(),
        leaseUntil: null,
        accountId,
        accountNo,
        payload: {
          rows: {
            CP_ADDRESS: parts.addresses,
            CP_ACCOUNT: parts.accounts,
            CP_ACCNT_ADDR: parts.links,
          },
        },
        createdAt: new Date(),
      }, { session });
      created = { accountNo, accountId };
    });
  } finally {
    await session.endSession();
  }
  return created;
}

const TABLE_QUERIES = [
  ["CP_ACCOUNT", accountTreeSql],
  ["CP_ADDRESS", addressTreeSql],
  ["CP_ACCNT_ADDR", linkTreeSql],
  ["CP_ZIPCODE", zipTreeSql],
  ["CP_BILL_PROFILE", billTreeSql],
  ["CP_ASSET_INSTANCE", assetTreeSql],
];

function plainRows(rows) {
  return (rows || []).map((row) => {
    const copy = {};
    for (const [key, value] of Object.entries(row)) copy[key.toUpperCase()] = value;
    return copy;
  });
}

async function oracleTables(accountId) {
  return withOracle(async (connection) => {
    const rows = {};
    for (const [name, sql] of TABLE_QUERIES) {
      const result = await connection.execute(sql, { row_id: accountId }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      rows[name] = plainRows(result.rows);
    }
    return { source: "oracle", rows };
  });
}

async function rawTables(accountId) {
  const accounts = (await raw.collection("CP_ACCOUNT").find({
    $or: [{ "_id.ROW_ID": accountId }, { ROOT_ROW_ID: accountId }],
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
  const bills = (await raw.collection("CP_BILL_PROFILE").find({
    ACCOUNT_ID: { $in: accountIds },
  }).toArray()).map(rowFromRaw);
  const serviceIds = accounts.filter((account) => account.ACCOUNT_TYPE === "Service").map((account) => account.ROW_ID);
  const assets = (await raw.collection("CP_ASSET_INSTANCE").find({
    SERVICE_ACCOUNT_ID: { $in: serviceIds },
  }).toArray()).map(rowFromRaw);
  const pick = (list, fields) => list.map((row) => {
    const copy = {};
    for (const field of fields) copy[field] = row[field] ?? null;
    return copy;
  });
  return {
    source: "telco_raw",
    rows: {
      CP_ACCOUNT: pick(accounts, ["ROW_ID", "ACCOUNT_TYPE", "ACCOUNT_NUM", "NAME", "STATUS_CD", "PARENT_ROW_ID"]),
      CP_ADDRESS: pick(addresses, ["ROW_ID", "ADDR_LINE1", "SUBDISTRICT_TH", "DISTRICT_TH", "PROVINCE_TH", "ZIPCODE"]),
      CP_ACCNT_ADDR: pick(links, ["ROW_ID", "ACCOUNT_ID", "ADDRESS_ID", "ADDR_TYPE_CD"]),
      CP_ZIPCODE: pick(zips, ["ZIPCODE", "SUBDISTRICT_TH", "DISTRICT_TH", "PROVINCE_TH"]),
      CP_BILL_PROFILE: pick(bills, ["ROW_ID", "ACCOUNT_ID", "BILL_CYCLE", "PAYMENT_METHOD", "BILL_LANG"]),
      CP_ASSET_INSTANCE: pick(assets, ["ROW_ID", "SERVICE_ACCOUNT_ID", "MSISDN", "STATUS_CD", "PRODUCT_NAME"]),
    },
  };
}

async function customerTables(accountId) {
  try {
    return await oracleTables(accountId);
  } catch (error) {
    log(`oracle tables fallback: ${error.message}`);
    const landed = await rawTables(accountId);
    landed.warning = "Oracle is not answering. Showing the CDC landing zone.";
    return landed;
  }
}

async function legacyRows(accountId) {
  return withOracle(async (connection) => {
    const result = await connection.execute(
      legacyJoinSql,
      { row_id: accountId },
      { outFormat: oracledb.OUT_FORMAT_OBJECT },
    );
    return result.rows || [];
  });
}

async function updateAsset(body) {
  const status = body.status || "Suspend - Debt";
  const rowId = body.rowId;
  if (!rowId) throw new RequestError(400, "EX5007", "rowId is required");
  if (!["Active", "Suspend - Debt", "Inactive"].includes(status)) {
    throw new RequestError(400, "EX5007", "Status is not supported");
  }
  return withOracle(async (connection) => {
    const result = await connection.execute(updateAssetSql, { status_cd: status, row_id: rowId }, { autoCommit: true });
    return { updated: result.rowsAffected || 0, rowId, status };
  });
}

async function timeline(accountId) {
  const doc = await customer360.findOne({ _id: accountId });
  const event = await outbox.findOne({ accountId }, { sort: { createdAt: -1 } });
  const rawAccount = await raw.collection("CP_ACCOUNT").findOne({ "_id.ROW_ID": accountId });
  let oracleRows = null;
  if (event?.status === "DONE") {
    try {
      oracleRows = await withOracle(async (connection) => {
        const account = await connection.execute(
          "SELECT row_id, account_num, name, national_id, status_cd FROM cp_account WHERE row_id = :row_id",
          { row_id: accountId },
          { outFormat: oracledb.OUT_FORMAT_OBJECT },
        );
        const address = await connection.execute(
          `SELECT a.row_id, a.addr_line1, a.zipcode
             FROM cp_accnt_addr l JOIN cp_address a ON a.row_id = l.address_id
            WHERE l.account_id = :row_id`,
          { row_id: accountId },
          { outFormat: oracledb.OUT_FORMAT_OBJECT },
        );
        return { account: account.rows || [], address: address.rows || [] };
      });
    } catch (error) {
      oracleRows = { error: error.message };
    }
  }
  return {
    mongoCommitted: Boolean(doc),
    oracleWritten: event?.status === "DONE",
    cdcCaptured: Boolean(rawAccount),
    outboxStatus: event?.status || null,
    account: doc,
    oracleRows,
  };
}

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };

async function serveStatic(res, urlPath) {
  const requested = urlPath === "/" ? "/index.html" : urlPath;
  const filePath = normalize(join(publicDir, requested));
  if (!filePath.startsWith(normalize(publicDir))) {
    send(res, 404, { message: "Not found" });
    return;
  }
  try {
    const body = await readFile(filePath);
    res.writeHead(200, { "content-type": types[extname(filePath)] || "application/octet-stream" });
    res.end(body);
  } catch {
    send(res, 404, { message: "Not found" });
  }
}

await odl.createCollection("outbox").catch(() => {});
await odl.createCollection("counters").catch(() => {});
const highest = await customer360.find(
  { accountNo: { $type: "string" } },
  { projection: { accountNo: 1 } },
).sort({ accountNo: -1 }).limit(1).next();
let accountFloor = ACCOUNT_SEQ_START - 1;
const highestSeq = Number(String(highest?.accountNo || "").slice(-11));
if (Number.isFinite(highestSeq) && highestSeq > accountFloor) accountFloor = highestSeq;
await counters.updateOne(
  { _id: "accountNum" },
  { $max: { seq: accountFloor } },
  { upsert: true },
);

const activity = { phone: [], agent: [], search: [], phoneMs: null, phoneMsAt: null };
let demoPhase = "live";
let readPaths = { mytelco: "oracle", agent: "oracle" };
const ftpStore = createFileStore();
let ftpServer = null;
const BILLING_FILE = "billing-CA00000020.csv";
const LEGACY_API_KEY = process.env.LEGACY_API_KEY || "odl-demo";
const legacyState = { ftp: null, sql: null, api: { count: 0, at: null, ms: null } };
let lastMembers = [];

function noteActivity(kind, ms) {
  const now = Date.now();
  const list = activity[kind];
  if (Array.isArray(list)) {
    list.push(now);
    const cut = now - 20000;
    while (list.length && list[0] < cut) list.shift();
  }
  if (kind === "phone" && Number.isFinite(ms)) {
    activity.phoneMs = ms;
    activity.phoneMsAt = now;
  }
}

function rememberPhoneMs(ms) {
  if (!Number.isFinite(ms) || ms < 0 || ms > 60000) return;
  activity.phoneMs = ms;
  activity.phoneMsAt = Date.now();
}

async function replicaMembers(mongo) {
  if (mongo?.phase === "electing") return lastMembers;
  try {
    const [status, config] = await Promise.all([
      client.db("admin").command({ replSetGetStatus: 1 }),
      client.db("admin").command({ replSetGetConfig: 1 }).catch(() => null),
    ]);
    const merged = withMemberConfig(status.members, config?.config?.members);
    if (merged.length) lastMembers = merged;
  } catch {
    // Keep the last roster. The mapper marks the stopped member during an election.
  }
  return lastMembers;
}

let oracleCpuCache = { share: null, cores: null };

function loadView() {
  return {
    enabled: true,
    running: false,
    target: null,
    latest: {
      oracleCpu: oracleCpuCache.share,
      oracleCores: oracleCpuCache.cores,
    },
  };
}

async function refreshOracleCpu() {
  try {
    const reading = await readOracleCpu();
    oracleCpuCache = { share: reading?.share ?? null, cores: reading?.cores ?? null };
  } catch {
    oracleCpuCache = { share: null, cores: null };
  }
}

const CONNECT_URL = process.env.CONNECT_URL || "http://connect:8083";
const CDC_SOURCE = "telco-oracle-source";
let cdcImpact = null;
let cdcMeasuring = false;

async function redoBytes() {
  let last;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const connection = await oracledb.getConnection({
        user: "c##dbzuser",
        password: process.env.DBZ_PASSWORD || "Dbz26ai1",
        connectString: process.env.ORACLE_CDB_CONNECT_STRING || "oracle:1521/FREE",
      });
      try {
        const result = await connection.execute(
          "SELECT value FROM v$sysstat WHERE name = 'redo size'",
          [],
          { outFormat: oracledb.OUT_FORMAT_OBJECT },
        );
        const row = result.rows?.[0] || {};
        return Number(row.VALUE ?? row.value);
      } finally {
        await connection.close();
      }
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw last;
}

async function setCdcPaused(paused) {
  const action = paused ? "pause" : "resume";
  const response = await fetch(`${CONNECT_URL}/connectors/${CDC_SOURCE}/${action}`, {
    method: "PUT", signal: AbortSignal.timeout(4000),
  });
  if (!response.ok && response.status !== 202 && response.status !== 204) {
    throw new Error(`CDC ${action} returned ${response.status}`);
  }
}

function midpoint(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

async function sampleJoinMs() {
  const started = performance.now();
  await withOracle(async (connection) => {
    await connection.execute(
      legacyJoinSql,
      { row_id: PERSONA_ID },
      { outFormat: oracledb.OUT_FORMAT_OBJECT },
    );
  });
  return performance.now() - started;
}

async function sampleImpactWindow(ms = 15000) {
  const redoStart = await redoBytes();
  const started = Date.now();
  const cpus = [];
  const lats = [];
  while (Date.now() - started < ms) {
    if (Number.isFinite(oracleCpuCache.share)) cpus.push(oracleCpuCache.share);
    try {
      lats.push(await sampleJoinMs());
    } catch {
      // Oracle is down or still opening. Redo and CPU still count.
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  const redoEnd = await redoBytes();
  return {
    cpu: midpoint(cpus),
    latencyMs: midpoint(lats),
    redoBytesPerMin: redoPerMinute(redoStart, redoEnd, Date.now() - started),
    seconds: Math.round((Date.now() - started) / 1000),
  };
}

async function measureCdcImpact() {
  if (cdcMeasuring) throw Object.assign(new Error("CDC drill already running."), { status: 409 });
  cdcMeasuring = true;
  try {
    const running = await sampleImpactWindow();
    const paused = await pauseWindow(cdcControl, () => sampleImpactWindow());
    cdcImpact = {
      status: "ready",
      ...impactDelta(running, paused),
      measuredAt: new Date().toISOString(),
    };
    return cdcImpact;
  } finally {
    cdcMeasuring = false;
  }
}

const cdcControl = {
  setPaused: setCdcPaused,
  async state() {
    const response = await fetch(`${CONNECT_URL}/connectors/${CDC_SOURCE}/status`, {
      signal: AbortSignal.timeout(2000),
    });
    return response.ok ? sourceState(await response.json()) : "UNKNOWN";
  },
};

let cdcHealth = { down: false, at: 0 };

async function cdcConnectorDown() {
  if (Date.now() - cdcHealth.at < 5000) return cdcHealth.down;
  try {
    const down = await cdcControl.state() !== "RUNNING";
    cdcHealth = { down, at: Date.now() };
    return down;
  } catch {
    cdcHealth = { down: true, at: Date.now() };
    return cdcHealth.down;
  }
}

const probeAsset = "AI00000020";
let marker = null;

async function runCdcDrill() {
  if (cdcMeasuring) throw Object.assign(new Error("CDC drill already running."), { status: 409 });
  cdcMeasuring = true;
  try {
    await pauseWindow(cdcControl, async () => {
      const version = await withOracle(async (connection) => {
        const result = await connection.execute(`${touchAssetSql} RETURNING modification_num INTO :version`,
          { row_id: probeAsset, version: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } }, { autoCommit: true });
        if (!result.rowsAffected) throw new Error("Persona asset not seeded");
        return result.outBinds.version[0];
      });
      marker = { version, committed: Date.now(), observed: null };
      await new Promise((resolve) => setTimeout(resolve, 10000));
    });
    return { resumed: true };
  } finally {
    cdcMeasuring = false;
  }
}

async function telemetry() {
  const [source, status, state, doc] = await Promise.all([
    cdcControl.state().catch(() => "UNKNOWN"),
    client.db("admin").command({ replSetGetStatus: 1 }, { timeoutMS: 1200 }).catch(() => null),
    odl.collection("projector_state").findOne({ _id: "main" }, { timeoutMS: 1200 }).catch(() => null),
    customer360.findOne({ _id: PERSONA_ID }, { projection: { billingAccounts: 1 }, timeoutMS: 1200 }).catch(() => null),
  ]);
  const version = doc?.billingAccounts.flatMap((b) => b.serviceAccounts)
    .flatMap((s) => s.assets).find((a) => a.rowId === probeAsset)?.modificationNum ?? null;
  if (marker && version != null && version >= marker.version) marker.observed ??= Date.now();
  return {
    source, version, marker, now: Date.now(), batch: state?.updatedAt ?? null,
    lag: lagByMember(status?.members ?? []), cpu: oracleCpuCache.share,
  };
}

async function architectureSnapshot(phase = demoPhase) {
  const drill = await drills.statusView();
  const [members, projector, cdcDown] = await Promise.all([
    replicaMembers(drill.mongo),
    odl.collection("projector_state").findOne({ _id: "main" }, { projection: { updatedAt: 1 } }).catch(() => null),
    cdcConnectorDown(),
  ]);
  const load = loadView();
  const cdcAt = projector?.updatedAt ? new Date(projector.updatedAt).getTime() : null;
  return applyPhase({
    ...buildArchitecture({
      now: Date.now(),
      members,
      drill,
      orders: drill.orders || {},
      load,
      activity,
      cdcAt,
      cdcDown,
      legacy: legacyState,
    }),
    readPaths,
  }, phase);
}

function ftpOptions() {
  if (!ftpServer) throw new Error("FTP server is not listening");
  return ftpServer;
}

async function exportBilling(when = "last-night") {
  const rows = await legacyRows(PERSONA_ID);
  const row = (rows || []).find((item) => item && (item.CA_ID || item.ca_id));
  if (!row) throw new Error("Oracle did not return a billing row");
  const field = (name) => row[name] ?? row[name.toLowerCase()];
  const exportedAt = when === "now" ? new Date() : lastNight();
  const csv = billingCsv({
    accountId: field("CA_ID"),
    name: field("CA_NAME"),
    accountNo: field("CA_NUM"),
    msisdn: field("MSISDN"),
    product: field("PRODUCT_NAME"),
    status: field("ASSET_STATUS"),
  }, exportedAt);
  await ftpPut(ftpOptions(), BILLING_FILE, csv);
  const stored = parseBillingCsv(await ftpGet(ftpOptions(), BILLING_FILE));
  legacyState.ftp = stored;
  return fileReport(stored);
}

function fileReport(stored) {
  const age = ageMs(stored?.exportedAt);
  return {
    source: "ftp",
    via: "nightly file",
    ...stored,
    ageMs: age,
    age: ageLabel(age),
  };
}

async function billingReport(phase = demoPhase) {
  if (billingFromFile(phase)) {
    if (!ftpStore.read(BILLING_FILE)) await exportBilling("last-night");
    const stored = parseBillingCsv(await ftpGet(ftpOptions(), BILLING_FILE));
    legacyState.ftp = stored;
    return fileReport(stored);
  }
  const fresh = await odl.collection("projector_state").findOne(
    { _id: "main" },
    { projection: { updatedAt: 1 } },
  ).catch(() => null);
  const row = await queryBillingSql({ uri: process.env.MONGODB_URI, accountId: PERSONA_ID });
  if (!row.found) throw new Error("The SQL query did not find the customer");
  const freshAt = fresh?.updatedAt ? new Date(fresh.updatedAt).getTime() : null;
  legacyState.sql = { ms: row.ms, at: Date.now(), freshAt, name: row.name };
  const age = freshAt == null ? null : Math.max(0, Date.now() - freshAt);
  return {
    source: "sql",
    via: "MongoDB SQL Interface (Enterprise Advanced) · read-only",
    name: row.name,
    accountId: row.accountId,
    accountNo: row.accountNo,
    status: row.status,
    ms: row.ms,
    ageMs: age,
    age: age == null ? "live" : ageLabel(age),
  };
}

async function customerApi(accountId, key) {
  if (key !== LEGACY_API_KEY) {
    const error = new Error("API key required");
    error.status = 401;
    throw error;
  }
  const started = Date.now();
  const doc = await customer360.findOne(
    { _id: accountId },
    { projection: { name: 1, accountId: 1, accountNo: 1, status: 1 } },
  );
  if (!doc) {
    const error = new Error("Customer was not found");
    error.status = 404;
    throw error;
  }
  const ms = Date.now() - started;
  legacyState.api = { count: (legacyState.api.count || 0) + 1, at: Date.now(), ms };
  return {
    api: "v1",
    source: "customer360",
    accountId: doc.accountId || doc._id,
    name: doc.name,
    accountNo: doc.accountNo || null,
    status: doc.status || null,
    ms,
  };
}

const drills = createDrills({
  client,
  probeUri: uri,
  customer360,
  withOracle,
  outbox,
  oraclePing: async () => {
    try {
      await withOracle(async (connection) => {
        await connection.execute("SELECT 1 FROM dual");
      });
      return true;
    } catch {
      return false;
    }
  },
});

async function readyCatalog() {
  for (;;) {
    try {
      await ensureCatalog(odl, log);
      return;
    } catch (error) {
      log(`catalog index: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}
readyCatalog();

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/api/bench/telemetry") {
      res.setHeader("cache-control", "no-store");
      send(res, 200, await telemetry());
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/drills/cdc") {
      send(res, 200, await runCdcDrill());
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/bench/read") {
      res.setHeader("cache-control", "no-store");
      try {
        send(res, 200, await readCampaign(Object.fromEntries(url.searchParams), readers));
      } catch (error) {
        if (![400, 404, 409].includes(error.status)) throw error;
        send(res, error.status, { message: error.message });
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/customer-account/v3/customer/accounts") {
      const created = await createAccount(await readJson(req));
      send(res, 200, created);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/app/home") {
      const id = url.searchParams.get("id") || PERSONA_ID;
      const home = await careForPhase(id);
      if (!home) {
        send(res, 404, { message: "Customer was not found" });
        return;
      }
      noteActivity("phone", home.ms);
      send(res, 200, home);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/app/seen") {
      const body = await readJson(req);
      rememberPhoneMs(Number(body.ms));
      send(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/architecture") {
      send(res, 200, await architectureSnapshot(url.searchParams.get("phase") || demoPhase));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/architecture/phase") {
      const body = await readJson(req);
      const next = normalizePhase(body.phase);
      if (next === "1" && demoPhase !== "1") readPaths = { mytelco: "oracle", agent: "oracle" };
      demoPhase = next;
      send(res, 200, await architectureSnapshot(demoPhase));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/architecture/reads") {
      const body = await readJson(req);
      const channel = body.channel === "agent" ? "agent" : body.channel === "mytelco" ? "mytelco" : null;
      const path = body.path === "mongo" ? "mongo" : body.path === "oracle" ? "oracle" : null;
      if (!channel || !path) {
        send(res, 400, { message: "channel is mytelco or agent, and path is oracle or mongo" });
        return;
      }
      readPaths = { ...readPaths, [channel]: path };
      send(res, 200, await architectureSnapshot(demoPhase));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/cdc/impact") {
      send(res, 200, await measureCdcImpact());
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/app/catalog") {
      const items = await odl.collection("catalog").find({}).sort({ _id: 1 }).toArray();
      send(res, 200, {
        source: "catalog",
        items: items.map((item) => ({
          sku: item._id,
          kind: item.kind,
          nameTh: item.nameTh,
          nameEn: item.nameEn,
          blurbTh: item.blurbTh,
          blurbEn: item.blurbEn,
          priceThb: item.priceThb,
          dataMb: item.dataMb || 0,
          voiceMin: item.voiceMin || 0,
        })),
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/app/search") {
      send(res, 200, await searchCatalog(url.searchParams.get("q") || ""));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/app/promo") {
      const body = await readJson(req);
      const granted = await claimPromo(body.accountId || PERSONA_ID);
      noteActivity("phone", granted.ms);
      send(res, 200, granted);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/app/purchase") {
      send(res, 200, await createPurchase(await readJson(req)));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/agent/search") {
      send(res, 200, await searchCustomers(url.searchParams.get("q") || ""));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/agent/customer") {
      const id = url.searchParams.get("id") || PERSONA_ID;
      const home = await careForChannel(id, "agent");
      if (!home) {
        send(res, 404, { message: "Customer was not found" });
        return;
      }
      noteActivity("agent");
      send(res, 200, home);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/samples") {
      const ids = ["CA00000001", "CA00000005", "CA00000010", "CA00000020"];
      const docs = await customer360.find({ _id: { $in: ids } }).toArray();
      send(res, 200, docs.map(summary));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/search") {
      send(res, 200, await searchCustomers(url.searchParams.get("q") || ""));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/customer360") {
      const readStarted = Date.now();
      const id = url.searchParams.get("id");
      const doc = id
        ? await customer360.findOne({ _id: id })
        : await customer360.findOne({
          $or: [
            { accountNo: url.searchParams.get("accountNo") },
            { nationalId: url.searchParams.get("nationalId") },
            { mobiles: url.searchParams.get("mobile") },
          ].filter((clause) => Object.values(clause)[0]),
        });
      if (!doc) {
        send(res, 404, { message: "Customer was not found" });
        return;
      }
      const customerMs = Date.now() - readStarted;
      let legacy = [];
      const legacyStarted = Date.now();
      try { legacy = await legacyRows(doc._id); } catch (error) { legacy = [{ error: error.message }]; }
      const tables = await customerTables(doc._id);
      send(res, 200, {
        customer: doc,
        legacy,
        tables,
        joinSql: legacyJoinSql,
        timings: { customerMs, legacyMs: Date.now() - legacyStarted },
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/customer360/addon") {
      const body = await readJson(req);
      const accountId = body.accountId;
      if (!accountId) throw new RequestError(400, "EX5007", "accountId is required");
      const addon = esimAddon();
      const updated = await customer360.findOneAndUpdate(
        { _id: accountId },
        { $set: { "extensions.esim5g": addon } },
        { returnDocument: "after" },
      );
      const doc = updated?.accountId ? updated : updated?.value;
      if (!doc) {
        send(res, 404, { message: "Customer was not found" });
        return;
      }
      send(res, 200, { accountId, extensions: doc.extensions });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/outbox") {
      const events = await outbox.find({}, { projection: { payload: 0 } })
        .sort({ createdAt: -1 })
        .limit(8)
        .toArray();
      send(res, 200, events.map((event) => ({
        accountId: event.accountId,
        accountNo: event.accountNo,
        status: event.status,
        attempts: event.attempts || 0,
        lastError: event.lastError || null,
      })));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/timeline") {
      send(res, 200, await timeline(url.searchParams.get("accountId")));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/drills") {
      send(res, 200, await drills.statusView());
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/drills/reconcile") {
      res.setHeader("cache-control", "no-store");
      send(res, 200, await drills.reconcilePurchases());
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/drills/kill-primary") {
      send(res, 200, await drills.killPrimary());
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/drills/restore-mongo") {
      send(res, 200, await drills.restoreMongo());
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/drills/kill-oracle") {
      send(res, 200, await drills.killOracle());
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/drills/restore-oracle") {
      send(res, 200, await drills.restoreOracle());
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/scale/node") {
      send(res, 200, await addFourthMember(client, uri));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/oracle/asset-status") {
      send(res, 200, await updateAsset(await readJson(req)));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/legacy/export") {
      const body = await readJson(req).catch(() => ({}));
      send(res, 200, await exportBilling(body.when === "now" ? "now" : "last-night"));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/legacy/billing") {
      send(res, 200, await billingReport(url.searchParams.get("phase") || demoPhase));
      return;
    }
    const customerApiMatch = url.pathname.match(/^\/api\/v1\/customers\/([^/]+)$/);
    if (req.method === "GET" && customerApiMatch) {
      try {
        send(res, 200, await customerApi(decodeURIComponent(customerApiMatch[1]), req.headers["x-api-key"]));
      } catch (error) {
        if (error.status === 401) send(res, 401, { message: "API key required" });
        else if (error.status === 404) send(res, 404, { message: "Customer was not found" });
        else throw error;
      }
      return;
    }
    if (req.method === "GET") {
      await serveStatic(res, url.pathname);
      return;
    }
    send(res, 404, { message: "Not found" });
  } catch (error) {
    if (error?.status === 503 && error.code === "unreachable") {
      send(res, 503, { code: "unreachable", message: "Can't reach the database" });
      return;
    }
    if (error?.status === 409) {
      send(res, 409, { code: error.code || "conflict", message: error.message });
      return;
    }
    if (error instanceof RequestError || error?.body?.errorDetails) {
      send(res, error.status || 422, error.body);
      return;
    }
    if (error?.code === 11000) {
      send(res, 422, {
        message: "Failed Qualification",
        errorDetails: [{ id: "EB0698", statement: "Failed Qualification" }],
      });
      return;
    }
    if (error instanceof SyntaxError) {
      send(res, 400, { message: "Request body is not JSON", errorDetails: [{ id: "EX5007", statement: "Request body is not JSON" }] });
      return;
    }
    log(error.stack || error.message);
    send(res, 500, { message: "The ODL could not complete the request" });
  }
});

startFtp(ftpStore, { port: 0 }).then((server) => {
  ftpServer = server;
  log(`FTP listening on ${server.port}`);
  exportBilling("last-night").catch((error) => log(`nightly file not seeded: ${error.message}`));
}).catch((error) => log(`FTP did not start: ${error.message}`));

refreshOracleCpu();
setInterval(refreshOracleCpu, 2000);

server.listen(port, "0.0.0.0", () => log(`API listening on ${port}`));
