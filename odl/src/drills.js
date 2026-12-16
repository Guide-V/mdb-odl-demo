// Failure drills. State lives in this process so the timer still answers
// while MongoDB is electing a primary.
import { MongoClient } from "mongodb";
import { containerName, downMembers, primaryMember, queueSummary } from "./orders.js";
import { killContainer, startContainer } from "./dockerctl.js";
import { createReconciler } from "./reconciliation.js";
import { readCustomer, sampleElectionReads } from "./election-probe.js";
import { ODL_DB } from "./tables.js";

function freshMongo() {
  return {
    phase: "idle",
    stopped: null,
    stoppedHost: null,
    startedAt: null,
    electionMs: null,
    newPrimary: null,
    readProbePhase: "idle",
    readRecoveryMs: null,
    readInterruptionMs: null,
    readsOk: 0,
    readsFailed: 0,
  };
}

export function createDrills({ client, probeUri, customer360, outbox, oraclePing, withOracle }) {
  const reconcilePurchases = createReconciler({ client, customer360, outbox, withOracle });
  let mongo = freshMongo();
  const oracle = { phase: "unknown", since: null, readsOk: 0, readsFailed: 0 };
  let lastCustomer = { ok: false, ms: null, name: null };
  let orders = queueSummary(null);
  let refreshedAt = 0;
  let refreshing;

  function directUri(host) {
    const match = String(probeUri).match(/^mongodb:\/\/([^@]+)@/);
    const auth = match ? match[1] : "";
    return `mongodb://${auth ? `${auth}@` : ""}${host}/?directConnection=true&authSource=admin`;
  }

  const probe = new MongoClient(probeUri, {
    maxPoolSize: 2,
    serverSelectionTimeoutMS: 1500,
  });
  probe.connect().catch(() => {});
  const customers = probe.db(ODL_DB).collection("customer360");

  async function sampleCustomer(run) {
    const customer = await readCustomer(customers);
    if (run === mongo) {
      lastCustomer = customer;
      if (oracle.phase === "down" || oracle.phase === "starting") {
        if (customer.ok) oracle.readsOk += 1;
        else oracle.readsFailed += 1;
      }
    }
    return customer;
  }

  async function readStatus() {
    return client.db("admin").command({ replSetGetStatus: 1 });
  }

  async function watchElection(run, survivors) {
    const watcher = new MongoClient(directUri(survivors[0] || "mongo2:27017"), {
      maxPoolSize: 1,
      serverSelectionTimeoutMS: 2000,
      directConnection: true,
    });
    const deadline = run.startedAt + 25000;
    try {
      await watcher.connect();
      while (run.phase === "electing" && Date.now() < deadline) {
        try {
          const hello = await watcher.db("admin").command({ hello: 1 }, { timeoutMS: 2000 });
          if (run.phase === "electing" && hello.primary && hello.primary !== run.stoppedHost) {
            run.finishedAt = Date.now();
            run.electionMs = run.finishedAt - run.startedAt;
            run.newPrimary = hello.primary;
            run.phase = "serving";
            return;
          }
        } catch {
          // The survivor is still in the election.
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    } catch {
      // Fall through to the timeout phase.
    } finally {
      await watcher.close().catch(() => {});
    }
    if (run.phase === "electing") run.phase = "timed-out";
  }

  async function killPrimary() {
    const status = await readStatus();
    const down = downMembers(status);
    if (down.length > 0) {
      const error = new Error("A MongoDB node is already down. Restore it before killing another. Two nodes down loses the majority.");
      error.status = 409;
      throw error;
    }
    const primary = primaryMember(status);
    if (!primary) throw new Error("No primary to stop");
    const name = containerName(primary.name.split(":")[0]);
    if (!name) throw new Error(`Refusing to stop ${primary.name}`);
    const previous = mongo;
    const run = {
      ...freshMongo(),
      phase: "electing",
      stopped: name,
      stoppedHost: primary.name,
      startedAt: Date.now(),
    };
    mongo = run;
    lastCustomer = { ok: false, ms: null, name: null };
    refreshedAt = 0;
    const survivors = status.members
      .map((member) => member.name)
      .filter((name) => name && name !== primary.name);
    try {
      await killContainer(name);
    } catch (error) {
      mongo = previous;
      throw error;
    }
    watchElection(run, survivors).catch(() => {
      if (run.phase === "electing") run.phase = "timed-out";
    });
    sampleElectionReads(run, () => sampleCustomer(run)).catch(() => {
      run.readProbePhase = "unavailable";
    });
    return snapshot();
  }

  async function restoreMongo() {
    if (!mongo.stopped) {
      const error = new Error("No MongoDB node is waiting to be restored");
      error.status = 409;
      throw error;
    }
    await startContainer(mongo.stopped);
    mongo.phase = "rejoining";
    return snapshot();
  }

  async function killOracle() {
    await killContainer("telco-odl-oracle");
    oracle.phase = "down";
    oracle.since = Date.now();
    oracle.readsOk = 0;
    oracle.readsFailed = 0;
    refreshedAt = 0;
    return snapshot();
  }

  async function restoreOracle() {
    await startContainer("telco-odl-oracle");
    oracle.phase = "starting";
    oracle.since = Date.now();
    refreshedAt = 0;
    return snapshot();
  }

  function snapshot() {
    return {
      mongo: { ...mongo },
      oracle: { ...oracle },
      orders: null,
      customer: lastCustomer,
    };
  }

  async function readQueue() {
    try {
      const groups = await outbox.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ], { timeoutMS: 1000 }).toArray();
      return queueSummary(groups);
    } catch {
      return queueSummary(null);
    }
  }

  async function refresh(run) {
    const phase = oracle.phase;
    const [queue, up] = await Promise.all([
      readQueue(),
      phase === "down" ? false : oraclePing().catch(() => false),
      sampleCustomer(run),
    ]);
    if (run !== mongo || phase !== oracle.phase) return;
    orders = queue;
    if (up) oracle.phase = "up";
    else if (phase !== "starting") oracle.phase = "down";
    refreshedAt = Date.now();
  }

  async function statusView() {
    // A dashboard refresh must not wait behind primary selection or determine
    // how often the election probe runs. Coalesce routine checks across tabs.
    if (mongo.phase === "electing" || mongo.readProbePhase === "probing") {
      return { ...snapshot(), orders: queueSummary(null) };
    }
    if (Date.now() - refreshedAt >= 1000) {
      refreshing ??= refresh(mongo).finally(() => { refreshing = null; });
      await refreshing;
    }
    return { ...snapshot(), orders };
  }

  return { killPrimary, restoreMongo, killOracle, restoreOracle, statusView, reconcilePurchases };
}
