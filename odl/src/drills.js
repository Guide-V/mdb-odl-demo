// Failure drills. State lives in this process so the timer still answers
// while MongoDB is electing a primary.
import { MongoClient } from "mongodb";
import { containerName, downMembers, orderCounts, primaryMember } from "./orders.js";
import { killContainer, startContainer } from "./dockerctl.js";

function freshMongo() {
  return {
    phase: "idle",
    stopped: null,
    stoppedHost: null,
    startedAt: null,
    electionMs: null,
    newPrimary: null,
    readsOk: 0,
    readsFailed: 0,
  };
}

export function createDrills({ client, probeUri, outbox, oraclePing }) {
  const mongo = freshMongo();
  const oracle = { phase: "unknown", since: null, readsOk: 0, readsFailed: 0 };
  let probing = false;
  let lastCustomer = { ok: false, ms: null, name: null };

  function directUri(host) {
    const match = String(probeUri).match(/^mongodb:\/\/([^@]+)@/);
    const auth = match ? match[1] : "";
    return `mongodb://${auth}@${host}/?directConnection=true&authSource=admin`;
  }

  const probe = new MongoClient(probeUri, {
    maxPoolSize: 2,
    serverSelectionTimeoutMS: 1500,
  });
  probe.connect().catch(() => {});

  async function readStatus() {
    return client.db("admin").command({ replSetGetStatus: 1 });
  }

  async function watchElection(stoppedHost, startedAt, survivors) {
    const watcher = new MongoClient(directUri(survivors[0] || "mongo2:27017"), {
      maxPoolSize: 1,
      serverSelectionTimeoutMS: 2000,
      directConnection: true,
    });
    const deadline = Date.now() + 25000;
    try {
      await watcher.connect();
      while (Date.now() < deadline) {
        try {
          const hello = await watcher.db("admin").command({ hello: 1 });
          if (hello.primary && hello.primary !== stoppedHost) {
            mongo.electionMs = Date.now() - startedAt;
            mongo.finishedAt = Date.now();
            mongo.newPrimary = hello.primary;
            mongo.phase = "serving";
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
    if (mongo.phase === "electing") mongo.phase = "timed-out";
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
    const startedAt = Date.now();
    Object.assign(mongo, {
      phase: "electing",
      stopped: name,
      stoppedHost: primary.name,
      startedAt,
      electionMs: null,
      newPrimary: null,
      readsOk: 0,
      readsFailed: 0,
    });
    const survivors = status.members
      .map((member) => member.name)
      .filter((name) => name && name !== primary.name);
    await killContainer(name);
    watchElection(primary.name, startedAt, survivors).catch(() => {
      if (mongo.phase === "electing") mongo.phase = "timed-out";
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
    return snapshot();
  }

  async function restoreOracle() {
    await startContainer("telco-odl-oracle");
    oracle.phase = "starting";
    oracle.since = Date.now();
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

  async function statusView() {
    let orders = { accepted: 0, synced: 0, retrying: 0, pending: 0, lost: 0 };
    try {
      const events = await outbox.find({}, { projection: { status: 1 } }).toArray();
      orders = orderCounts(events);
    } catch {
      orders = { ...orders, unavailable: true };
    }
    let customer = { ok: false, ms: null, name: null };
    if (!probing) {
      probing = true;
      const started = Date.now();
      try {
        const doc = await probe.db("telco_odl").collection("customer360").findOne(
          { _id: "CA00000020" },
          { projection: { name: 1 }, maxTimeMS: 1200 },
        );
        customer = { ok: Boolean(doc), ms: Date.now() - started, name: doc?.name || null };
        if (mongo.phase === "electing") mongo.readsOk += 1;
        if (oracle.phase === "down" || oracle.phase === "starting") oracle.readsOk += 1;
      } catch {
        customer = { ok: false, ms: Date.now() - started, name: null };
        if (mongo.phase === "electing") mongo.readsFailed += 1;
        if (oracle.phase === "down" || oracle.phase === "starting") oracle.readsFailed += 1;
      } finally {
        lastCustomer = customer;
        probing = false;
      }
    } else {
      customer = lastCustomer;
    }
    if (oracle.phase !== "down") {
      const up = await oraclePing().catch(() => false);
      if (up && (oracle.phase === "starting" || oracle.phase === "unknown")) {
        oracle.phase = "up";
      } else if (!up && oracle.phase === "up") {
        oracle.phase = "down";
      } else if (!up && oracle.phase === "unknown") {
        oracle.phase = "down";
      }
    }
    return {
      mongo: { ...mongo },
      oracle: { ...oracle },
      orders,
      customer,
    };
  }

  return { killPrimary, restoreMongo, killOracle, restoreOracle, statusView };
}
