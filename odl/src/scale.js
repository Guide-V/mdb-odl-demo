// Adds mongo4 to the replica set while the demo is running.
// The container is cloned from mongo2 so it shares the image, keyfile, and memory cap.
import { MongoClient } from "mongodb";
import { dockerRequest, startContainer } from "./dockerctl.js";
import { configWithNode } from "./orders.js";

const NODE = "telco-odl-mongo4";
const HOST = "mongo4:27017";

async function exists(name) {
  try {
    await dockerRequest("GET", `/containers/${name}/json`);
    return true;
  } catch (error) {
    if (error.status === 404) return false;
    throw error;
  }
}

export async function ensureFourthNode() {
  if (await exists(NODE)) {
    await startContainer(NODE).catch((error) => {
      if (!/already started|304/.test(String(error.message))) throw error;
    });
    return NODE;
  }
  const spec = await dockerRequest("GET", "/containers/telco-odl-mongo2/json");
  const network = Object.keys(spec.NetworkSettings.Networks || {})[0];
  if (!network) throw new Error("mongo2 is not on a Docker network");
  const binds = (spec.HostConfig.Binds || []).map((bind) => bind.replace("mongo2-data", "mongo4-data"));
  const volume = binds.find((bind) => bind.includes("mongo4-data"))?.split(":")[0];
  if (volume) {
    await dockerRequest("POST", "/volumes/create", { body: { Name: volume } }).catch(() => {});
  }
  await dockerRequest("POST", `/containers/create?name=${NODE}`, {
    body: {
      Image: spec.Config.Image,
      Hostname: "mongo4",
      Cmd: spec.Config.Cmd,
      Env: spec.Config.Env,
      HostConfig: {
        Memory: spec.HostConfig.Memory,
        Binds: binds,
        NetworkMode: network,
        RestartPolicy: { Name: "no" },
      },
      NetworkingConfig: { EndpointsConfig: { [network]: { Aliases: ["mongo4"] } } },
    },
  });
  await startContainer(NODE);
  return NODE;
}

async function waitForHello() {
  // No credentials. This node has no users until it joins the set, and hello needs none.
  const direct = new MongoClient(`mongodb://${HOST}/?directConnection=true`, {
    serverSelectionTimeoutMS: 2000,
    directConnection: true,
  });
  const deadline = Date.now() + 30000;
  try {
    while (Date.now() < deadline) {
      try {
        await direct.connect();
        const hello = await direct.db("admin").command({ hello: 1 });
        if (hello.ok) return;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  } finally {
    await direct.close().catch(() => {});
  }
  throw new Error("mongo4 did not answer hello");
}

export async function addFourthMember(client, uri) {
  await ensureFourthNode();
  await waitForHello();
  const current = await client.db("admin").command({ replSetGetConfig: 1 });
  const next = configWithNode(current.config, HOST);
  const added = next.members.length !== current.config.members.length;
  if (added) {
    await client.db("admin").command({ replSetReconfig: next });
  }
  const deadline = Date.now() + 40000;
  let state = "STARTUP";
  while (Date.now() < deadline) {
    const status = await client.db("admin").command({ replSetGetStatus: 1 });
    const member = (status.members || []).find((item) => item.name === HOST);
    state = member?.stateStr || "missing";
    if (state === "SECONDARY" || state === "PRIMARY") {
      return { host: HOST, state, added, members: status.members.length };
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`mongo4 stayed ${state}`);
}
