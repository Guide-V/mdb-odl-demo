// Promo-night read spike. Stays idle until the UI starts it.
// One worker per in-flight lookup. The pool is sized to that concurrency:
// the driver default of 100 would reserve about 100 MB on each MongoDB
// member, which is too much for a 512 MB laptop node.

import { createServer } from "node:http";
import http from "node:http";
import oracledb from "oracledb";
import { mongoClient } from "./mongo.js";
import { legacyJoinSql, oracleConnectString } from "./legacysql.js";
import { ODL_DB } from "./tables.js";
import { capacityFreed } from "./capacity.js";
import { allowedCoreCount, cpuPercent, cpuShare, percentile, randomCustomerId } from "./metrics.js";

const port = Number(process.env.LOAD_PORT || 3001);
const seed = Number(process.env.SEED_ACCOUNTS || 20000);
const concurrency = Number(process.env.LOAD_CONCURRENCY || 8);
const oracleContainer = process.env.ORACLE_CONTAINER || "telco-odl-oracle";
const uri = process.env.MONGODB_URI
  || "mongodb://admin:admin@127.0.0.1:27017/?directConnection=true&authSource=admin";

const state = {
  running: false,
  target: "oracle",
  spread: false,
  oracleLat: [],
  odlLat: [],
  lastOracleLatencyMs: null,
  lastOdlLatencyMs: null,
  oracleOps: 0,
  odlOps: 0,
  oracleErrors: 0,
  odlErrors: 0,
  samples: [],
  lastCpu: null,
  cpuOnOracle: null,
  cpuOnOdl: null,
  cores: null,
};

function log(message) {
  console.log(`telco-odl: ${message}`);
}

function send(res, status, body) {
  const payload = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": payload.length,
  });
  res.end(payload);
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function dockerGet(path) {
  return new Promise((resolve) => {
    const req = http.request({
      socketPath: process.env.DOCKER_SOCKET || "/var/run/docker.sock",
      path,
      method: "GET",
      timeout: 4000,
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        if (res.statusCode !== 200) {
          resolve(null);
          return;
        }
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          resolve(null);
        }
      });
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
    req.end();
  });
}

let hostCpu = null;

async function oracleCpuReading(name) {
  const stats = await dockerGet(`/containers/${encodeURIComponent(name)}/stats?stream=false`);
  if (!stats) return null;
  if (!hostCpu) {
    const info = await dockerGet(`/containers/${encodeURIComponent(name)}/json`);
    const host = info?.HostConfig || {};
    hostCpu = {
      nanoCpus: host.NanoCpus || 0,
      cpuQuota: host.CpuQuota || 0,
      cpuPeriod: host.CpuPeriod || 0,
    };
  }
  const online = stats.cpu_stats?.online_cpus || stats.cpu_stats?.cpu_usage?.percpu_usage?.length || 0;
  const cores = allowedCoreCount({ ...hostCpu, onlineCpus: online });
  const raw = cpuPercent(stats);
  return { raw, share: cpuShare(raw, cores), cores };
}

function rememberCpu() {
  if (!state.running || !Number.isFinite(state.lastCpu)) return;
  if (state.target === "oracle") state.cpuOnOracle = state.lastCpu;
  if (state.target === "odl") state.cpuOnOdl = state.lastCpu;
}

function snapshot() {
  rememberCpu();
  const oracleLatencyMs = percentile(state.oracleLat, 50);
  const odlLatencyMs = percentile(state.odlLat, 50);
  if (oracleLatencyMs != null) state.lastOracleLatencyMs = oracleLatencyMs;
  if (odlLatencyMs != null) state.lastOdlLatencyMs = odlLatencyMs;
  const point = {
    t: Date.now(),
    target: state.target,
    oracleCpu: state.lastCpu,
    oracleCores: state.cores,
    // p50 of this second. The idle side keeps its last real second so the
    // panel can show both without inventing a simultaneous reading.
    oracleLatencyMs: oracleLatencyMs ?? state.lastOracleLatencyMs,
    odlLatencyMs: odlLatencyMs ?? state.lastOdlLatencyMs,
    oracleLatencyFresh: oracleLatencyMs != null,
    odlLatencyFresh: odlLatencyMs != null,
    oracleOps: state.oracleOps,
    odlOps: state.odlOps,
    oracleErrors: state.oracleErrors,
    odlErrors: state.odlErrors,
    nodes: { ...state.nodeOps },
    readers: readHosts.length,
    spread: state.spread,
  };
  state.nodeOps = {};
  state.oracleLat = [];
  state.odlLat = [];
  state.oracleOps = 0;
  state.odlOps = 0;
  state.oracleErrors = 0;
  state.odlErrors = 0;
  state.samples.push(point);
  if (state.samples.length > 90) state.samples.shift();
  return point;
}

function statsBody() {
  const latest = state.samples[state.samples.length - 1] || null;
  return {
    enabled: true,
    running: state.running,
    target: state.target,
    spread: state.spread,
    seed,
    concurrency,
    latest,
    samples: state.samples,
    capacity: capacityFreed(state.cpuOnOracle, state.cpuOnOdl),
  };
}

const client = mongoClient(uri, { maxPoolSize: concurrency + 2 });
await client.connect();
const customer360 = client.db(ODL_DB).collection("customer360");

const pool = await oracledb.createPool({
  user: "CPDB",
  password: process.env.CPDB_PASSWORD || "Cpdb26ai",
  connectString: oracleConnectString(),
  poolMin: 0,
  poolMax: concurrency,
  poolTimeout: 30,
});

async function oracleLookup(id) {
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.execute(legacyJoinSql, { row_id: id }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
  } finally {
    if (connection) await connection.close();
  }
}

const readHosts = [];
let slots = concurrency;
let hostCursor = 0;
const directClients = new Map();
state.nodeOps = {};

function directClient(host) {
  if (!directClients.has(host)) {
    const match = String(uri).match(/^mongodb:\/\/([^@]+)@/);
    const auth = match ? match[1] : "";
    const node = mongoClient(
      `mongodb://${auth}@${host}/?directConnection=true&authSource=admin`,
      { maxPoolSize: concurrency + 2 },
    );
    directClients.set(host, node);
    node.connect().catch(() => {});
  }
  return directClients.get(host);
}

async function refreshHosts() {
  try {
    const status = await client.db("admin").command({ replSetGetStatus: 1 });
    const secondaries = (status.members || [])
      .filter((member) => member.health === 1 && member.stateStr === "SECONDARY")
      .map((member) => member.name);
    const primary = (status.members || []).find((member) => member.stateStr === "PRIMARY");
    const next = secondaries.length ? secondaries : (primary ? [primary.name] : []);
    readHosts.splice(0, readHosts.length, ...next);
    for (const host of readHosts) directClient(host);
  } catch {
    readHosts.splice(0, readHosts.length);
  }
  // Same in-flight lookups on Oracle and on the ODL. Spreading round-robins
  // those lookups across secondaries. It does not add workers per node.
  slots = concurrency;
}

async function odlLookup(id) {
  // One indexed find on mongod, by the customer id. Not a search, not mongot.
  const pool = state.spread ? readHosts : readHosts.slice(0, 1);
  const pinned = pool.length ? pool[hostCursor++ % pool.length] : null;
  const collection = pinned
    ? directClient(pinned).db(ODL_DB).collection("customer360")
    : customer360;
  await collection.findOne(
    { _id: id },
    { projection: { name: 1, mobiles: 1, status: 1 } },
  );
  if (pinned) state.nodeOps[pinned] = (state.nodeOps[pinned] || 0) + 1;
}

async function worker(index) {
  while (true) {
    if (!state.running || index >= slots) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      continue;
    }
    const id = randomCustomerId(seed);
    const target = state.target;
    const started = performance.now();
    try {
      if (target === "odl") await odlLookup(id);
      else await oracleLookup(id);
      const ms = performance.now() - started;
      if (target === "odl") {
        state.odlLat.push(ms);
        state.odlOps += 1;
      } else {
        state.oracleLat.push(ms);
        state.oracleOps += 1;
      }
    } catch {
      if (target === "odl") state.odlErrors += 1;
      else state.oracleErrors += 1;
    }
  }
}

for (let i = 0; i < concurrency; i += 1) {
  worker(i).catch((error) => log(`worker stopped: ${error.message}`));
}

async function sampleLoop() {
  while (true) {
    const started = Date.now();
    const reading = await oracleCpuReading(oracleContainer);
    state.lastCpu = reading?.share ?? null;
    if (reading?.cores) state.cores = reading.cores;
    if (state.target === "odl" || state.spread) await refreshHosts();
    snapshot();
    const wait = Math.max(200, 1000 - (Date.now() - started));
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}
sampleLoop().catch((error) => log(`sampler stopped: ${error.message}`));

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/stats") {
      send(res, 200, statsBody());
      return;
    }
    if (req.method === "POST" && url.pathname === "/control") {
      const body = await readJson(req);
      if (typeof body.running === "boolean") state.running = body.running;
      if (body.target === "oracle" || body.target === "odl") state.target = body.target;
      if (typeof body.spread === "boolean") state.spread = body.spread;
      if (state.target === "odl" || state.spread) await refreshHosts();
      send(res, 200, statsBody());
      return;
    }
    send(res, 404, { message: "Not found" });
  } catch (error) {
    send(res, 500, { message: error.message || "load generator failed" });
  }
});

server.listen(port, "0.0.0.0", () => log(`load generator listening on ${port}`));
