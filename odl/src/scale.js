// Adds mongo4 to the replica set while the demo is running.
// The container is cloned from mongo2 so it shares the image, keyfile, and memory cap.
import { MongoClient } from "mongodb";
import { dockerRequest, startContainer } from "./dockerctl.js";
import { configWithNode } from "./orders.js";

const NODE = "telco-odl-mongo4";
const HOST = "mongo4:27017";

async function chownVolume(image, volume) {
  const name = "telco-odl-mongo4-perm";
  await dockerRequest("DELETE", `/containers/${name}?force=true`).catch(() => {});
  await dockerRequest("POST", `/containers/create?name=${name}`, {
    body: {
      Image: image,
      User: "0:0",
      Cmd: ["bash", "-lc", "mkdir -p /data/db && chown -R 1000:1000 /data/db"],
      HostConfig: { Binds: [`${volume}:/data/db`] },
    },
  });
  await startContainer(name);
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const info = await dockerRequest("GET", `/containers/${name}/json`);
    if (info.State?.Status === "exited") {
      const code = info.State.ExitCode;
      await dockerRequest("DELETE", `/containers/${name}?force=true`).catch(() => {});
      if (code !== 0) throw new Error(`mongo4 data directory chown exited ${code}`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("mongo4 data directory chown did not finish");
}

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
    await chownVolume(spec.Config.Image, volume);
  }
  await dockerRequest("POST", `/containers/create?name=${NODE}`, {
    body: {
      Image: spec.Config.Image,
      Hostname: "mongo4",
      User: "1000:1000",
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
  const changed = next.version !== current.config.version;
  if (changed) {
    try {
      await client.db("admin").command({ replSetReconfig: next });
    } catch (error) {
      const confirmed = await client.db("admin").command({ replSetGetConfig: 1 }).catch(() => null);
      const landed = (confirmed?.config?.members || []).find((member) => member.host === HOST);
      if (landed?.votes !== 0 || landed?.priority !== 0) throw error;
    }
  }
  const confirmed = await client.db("admin").command({ replSetGetConfig: 1 });
  const configured = (confirmed.config?.members || []).find((member) => member.host === HOST);
  const votes = Number.isFinite(configured?.votes) ? configured.votes : null;
  const priority = Number.isFinite(configured?.priority) ? configured.priority : null;
  if (votes !== 0 || priority !== 0) {
    throw new Error(`mongo4 must join with votes 0 and priority 0, got votes ${votes} priority ${priority}`);
  }
  const deadline = Date.now() + 40000;
  let state = "STARTUP";
  while (Date.now() < deadline) {
    const status = await client.db("admin").command({ replSetGetStatus: 1 });
    const member = (status.members || []).find((item) => item.name === HOST);
    state = member?.stateStr || "missing";
    // priority 0 means this member cannot be primary. Wait until it is serving reads.
    if (state === "SECONDARY") {
      return {
        host: HOST,
        state,
        added,
        reconfigured: changed,
        votes,
        priority,
        readOnly: true,
        members: status.members.length,
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`mongo4 stayed ${state}`);
}
