// Registers the Oracle source and MongoDB sink, and creates telco_raw collections.
// Indexes and the Atlas Search index are added with the projector.

import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { MongoClient } from "mongodb";
import { ODL_DB, RAW_DB, RAW_TABLES } from "./tables.js";
import { NAME_SEARCH_ANALYZER, nameSearchIndex } from "./search.js";

const connectUrl = process.env.CONNECT_URL || "http://connect:8083";
const mongoUri = process.env.MONGODB_URI || "mongodb://admin:admin@atlas:27017/?directConnection=true&authSource=admin";
const connectorsDir = process.env.CONNECTORS_DIR || "/opt/odl/connectors";
const pluginWaitMs = Number(process.env.PLUGIN_WAIT_MS || 300000);
const runningWaitMs = Number(process.env.CONNECTOR_RUNNING_WAIT_MS || 180000);

const REQUIRED_PLUGINS = [
  "io.debezium.connector.oracle.OracleConnector",
  "com.mongodb.kafka.connect.MongoSinkConnector",
];

const CONNECTOR_FILES = ["oracle-source.json", "mongodb-sink.json"];

function log(message) {
  console.log(`telco-odl: ${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function substitute(value) {
  return value.replace(/\$\{([A-Z0-9_]+)\}/g, (_, name) => {
    const found = process.env[name];
    if (found === undefined || found === "") {
      throw new Error(`missing environment variable ${name} in connector config`);
    }
    return found;
  });
}

async function waitForPlugins() {
  const deadline = Date.now() + pluginWaitMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${connectUrl}/connector-plugins`);
      if (response.ok) {
        const plugins = await response.json();
        const classes = new Set(plugins.map((plugin) => plugin.class));
        const missing = REQUIRED_PLUGINS.filter((name) => !classes.has(name));
        if (missing.length === 0) {
          log(`connect plugins ready (${plugins.length} installed)`);
          return;
        }
        last = `waiting for ${missing.join(", ")}`;
      } else {
        last = `connector-plugins HTTP ${response.status}`;
      }
    } catch (error) {
      last = error.message;
    }
    log(last);
    await sleep(3000);
  }
  throw new Error(`Connect plugins were not ready: ${last}`);
}

async function ensureRawCollections(client) {
  const db = client.db(RAW_DB);
  const existing = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map((item) => item.name),
  );
  for (const name of RAW_TABLES) {
    if (!existing.has(name)) {
      await db.createCollection(name);
      log(`created ${RAW_DB}.${name}`);
    }
  }
}

function stable(config) {
  const keys = Object.keys(config).sort();
  const sorted = {};
  for (const key of keys) sorted[key] = config[key];
  return JSON.stringify(sorted);
}

async function registerConnector(definition) {
  const name = definition.name;
  const desired = definition.config;
  const currentResponse = await fetch(`${connectUrl}/connectors/${encodeURIComponent(name)}/config`);
  if (currentResponse.ok) {
    const current = await currentResponse.json();
    if (stable(current) === stable(desired)) {
      log(`connector ${name} already configured`);
      return name;
    }
  } else if (currentResponse.status !== 404) {
    throw new Error(`reading ${name} config failed: HTTP ${currentResponse.status}`);
  }

  const put = await fetch(`${connectUrl}/connectors/${encodeURIComponent(name)}/config`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(desired),
  });
  if (!put.ok) {
    throw new Error(`registering ${name} failed: HTTP ${put.status} ${await put.text()}`);
  }
  log(`registered connector ${name}`);
  return name;
}

async function waitUntilRunning(name) {
  const deadline = Date.now() + runningWaitMs;
  let last = "";
  while (Date.now() < deadline) {
    const response = await fetch(`${connectUrl}/connectors/${encodeURIComponent(name)}/status`);
    if (response.ok) {
      const status = await response.json();
      const connectorState = status.connector?.state;
      const taskStates = (status.tasks || []).map((task) => task.state);
      const failed = connectorState === "FAILED" || taskStates.includes("FAILED");
      if (failed) {
        throw new Error(`${name} FAILED ${JSON.stringify(status)}`);
      }
      if (connectorState === "RUNNING" && taskStates.length > 0 && taskStates.every((state) => state === "RUNNING")) {
        log(`connector ${name} RUNNING`);
        return;
      }
      last = `${connectorState || "UNKNOWN"} tasks=${taskStates.join(",") || "none"}`;
    } else {
      last = `HTTP ${response.status}`;
    }
    log(`${name} ${last}`);
    await sleep(3000);
  }
  throw new Error(`${name} did not reach RUNNING (${last})`);
}

export async function ensureCustomer360(odl, raw) {
  for (const name of RAW_TABLES) {
    try {
      await raw.command({
        collMod: name,
        changeStreamPreAndPostImages: { enabled: true },
      });
    } catch (error) {
      log(`pre-image ${name}: ${error.message}`);
    }
  }
  const customer360 = odl.collection("customer360");
  await customer360.createIndex({ nationalId: 1 }, { unique: true, sparse: true, name: "national_id" });
  await customer360.createIndex({ accountNo: 1 }, { unique: true, name: "account_no" });
  await customer360.createIndex({ mobiles: 1 }, { name: "mobiles" });
  await customer360.createIndex({ baNumbers: 1 }, { name: "ba_numbers" });
  const analyzers = [NAME_SEARCH_ANALYZER, "lucene.standard"];
  let created = false;
  for (const analyzer of analyzers) {
    try {
      await customer360.createSearchIndex(nameSearchIndex(analyzer));
      log(`created search index customer360_name_th with ${analyzer}`);
      created = true;
      break;
    } catch (error) {
      const message = String(error.message || error);
      if (/already exists|IndexAlreadyExists|equivalent index/i.test(message)) {
        created = true;
        break;
      }
      log(`search analyzer ${analyzer} was not accepted: ${message}`);
    }
  }
  if (!created) {
    throw new Error("mongot did not accept a name search index");
  }
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    try {
      const indexes = await customer360.listSearchIndexes("customer360_name_th").toArray();
      const index = indexes[0];
      if (index && (index.queryable || index.status === "READY")) {
        log(`search index customer360_name_th is ${index.status || "queryable"}`);
        return;
      }
      log(`search index customer360_name_th is ${index?.status || "not listed yet"}`);
    } catch (error) {
      log(`search index status: ${error.message}`);
    }
    await sleep(2000);
  }
  throw new Error("search index customer360_name_th did not become queryable");
}

async function main() {
  process.env.DBZ_PASSWORD ||= "Dbz26ai1";
  process.env.MONGODB_URI ||= mongoUri;
  log("waiting for Kafka Connect plugins");
  await waitForPlugins();

  const client = new MongoClient(mongoUri);
  await client.connect();
  try {
    await ensureRawCollections(client);
    log(`raw collections ready in ${RAW_DB}`);
  } finally {
    await client.close();
  }

  const names = [];
  for (const fileName of CONNECTOR_FILES) {
    const raw = await readFile(`${connectorsDir}/${fileName}`, "utf8");
    const parsed = JSON.parse(substitute(raw));
    const definitions = Array.isArray(parsed) ? parsed : [parsed];
    for (const definition of definitions) {
      names.push(await registerConnector(definition));
    }
  }
  const stale = await fetch(`${connectUrl}/connectors/telco-raw-sink`, { method: "DELETE" });
  if (stale.ok) log("removed stale connector telco-raw-sink");
  for (const name of names) {
    await waitUntilRunning(name);
  }
  const odlClient = new MongoClient(mongoUri);
  await odlClient.connect();
  try {
    await ensureCustomer360(odlClient.db(ODL_DB), odlClient.db(RAW_DB));
  } finally {
    await odlClient.close();
  }
  log("connectors registered");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`telco-odl: init failed: ${error.stack || error.message}`);
    process.exit(1);
  });
}
