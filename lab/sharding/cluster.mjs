import { appendFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { Long, MaxKey, MongoClient } from "mongodb";
import { options, experiment } from "./workload.mjs";

const settings = options(process.env);

async function initiate(name) {
  const host = `${name}:27017`;
  const client = new MongoClient(`mongodb://${host}`, { directConnection: true });
  const admin = client.db("admin");
  try {
    const config = { _id: name, members: [{ _id: 0, host }] };
    if (name === "cfg") config.configsvr = true;
    await admin.command({ replSetInitiate: config });
    for (let attempt = 0; attempt < 120; attempt++) {
      if ((await admin.command({ hello: 1 })).isWritablePrimary) return;
      await delay(500);
    }
    throw new Error(`${name} did not elect a primary`);
  } catch (error) {
    if (error.codeName === "AlreadyInitialized") throw new Error("Run sh run.sh down before repeating the lab");
    throw error;
  } finally {
    await client.close();
  }
}

async function compare(client) {
  const admin = client.db("admin");
  const collection = client.db("telco").collection("customer360");
  const { version } = await admin.command({ buildInfo: 1 });
  const runId = new Date().toISOString();
  const file = `/results/${runId.replaceAll(":", "-")}.csv`;
  const stack = `node${process.version}+driver${process.env.DRIVER_VERSION}+mongos${version}`;

  const bounds = [{ _id: Long.ZERO }, { _id: new MaxKey() }];
  let first = true;
  for await (const sample of experiment(admin, collection, settings, bounds)) {
    const row = { run_id: runId, stack, workers: 1, ...sample };
    const header = first ? `${Object.keys(row).join(",")}\n` : "";
    await appendFile(file, `${header}${Object.values(row).join(",")}\n`, { flag: first ? "wx" : "a" });
    first = false;
    console.log(row);
  }
  console.log(`Complete: .${file}`);
}

if (process.argv[2] === "init") {
  await Promise.all(["cfg", "s1", "s2"].map(initiate));
} else if (process.argv[2] === "compare") {
  const client = new MongoClient("mongodb://router:27017");
  try {
    await compare(client);
  } finally {
    await client.close();
  }
} else {
  throw new Error("Expected init or compare");
}
