// Turns the live demo signals into the architecture diagram.
// Every flag here is a reading: a recent request, a replica-set member,
// an outbox status, or a projector timestamp. Nothing is implied.

export const READ_WINDOW_MS = 2500;
export const CDC_FRESH_MS = 5000;
export const SEARCH_FRESH_MS = 4000;
export const PHONE_MS_FRESH_MS = 5000;
export const ORACLE_HOT_CPU = 15;

export function memberId(name) {
  const host = String(name || "").split(":")[0];
  return host || null;
}

// rs.conf() is the source of votes and priority. A missing field is MongoDB's
// default of 1. No config document means the snapshot does not invent a role.
export function withMemberConfig(statusMembers, configMembers) {
  const byHost = new Map((configMembers || []).map((member) => [member.host, member]));
  return (statusMembers || []).map((member) => {
    const config = byHost.get(member.name);
    if (!config) return { ...member, votes: null, priority: null };
    return {
      ...member,
      votes: Number.isFinite(config.votes) ? config.votes : 1,
      priority: Number.isFinite(config.priority) ? config.priority : 1,
    };
  });
}

export function recentCount(stamps, now, windowMs = READ_WINDOW_MS) {
  return (stamps || []).filter((stamp) => now - stamp >= 0 && now - stamp <= windowMs).length;
}

export function buildArchitecture({
  now = Date.now(),
  members = [],
  drill = {},
  orders = {},
  load = {},
  activity = {},
  cdcAt = null,
} = {}) {
  const mongo = drill.mongo || {};
  const oraclePhase = drill.oracle?.phase || "unknown";
  const latest = load.latest || {};
  const cpu = Number.isFinite(latest.oracleCpu) ? latest.oracleCpu : null;
  const spikeOnOracle = Boolean(load.enabled !== false && load.running && load.target === "oracle");
  const hot = Boolean(spikeOnOracle && cpu != null && cpu >= ORACLE_HOT_CPU);
  const phoneReads = recentCount(activity.phone, now);
  const agentReads = recentCount(activity.agent, now);
  const phoneFresh = Number.isFinite(activity.phoneMs)
    && Number.isFinite(activity.phoneMsAt)
    && now - activity.phoneMsAt <= PHONE_MS_FRESH_MS;
  const searchLit = recentCount(activity.search, now, SEARCH_FRESH_MS) > 0;
  const cdcAge = Number.isFinite(cdcAt) ? now - cdcAt : null;
  const cdcFlowing = cdcAge != null && cdcAge >= 0 && cdcAge < CDC_FRESH_MS;
  const retrying = orders.retrying || 0;
  const pending = orders.pending || 0;
  const lost = orders.lost || 0;
  const waiting = oraclePhase === "down" || oraclePhase === "starting" || retrying + pending > 0;

  const readsByMember = {};
  for (const [host, ops] of Object.entries(latest.nodes || {})) {
    const id = memberId(host);
    if (id) readsByMember[id] = (readsByMember[id] || 0) + (ops || 0);
  }

  const viewMembers = [];
  for (const member of members) {
    const id = memberId(member.name);
    if (!id || !/^mongo[1-4]$/.test(id)) continue;
    const down = mongo.phase === "electing" && member.name === mongo.stoppedHost;
    const votes = Number.isFinite(member.votes) ? member.votes : null;
    const priority = Number.isFinite(member.priority) ? member.priority : null;
    viewMembers.push({
      id,
      state: down ? "DOWN" : (member.stateStr || "unknown"),
      health: down ? 0 : (member.health ?? 0),
      primary: !down && member.stateStr === "PRIMARY",
      votes,
      priority,
      readOnly: votes === 0 && priority === 0,
      reads: readsByMember[id] || 0,
    });
  }
  viewMembers.sort((a, b) => a.id.localeCompare(b.id));

  return {
    now,
    oracle: {
      phase: oraclePhase,
      cpu,
      hot,
      role: "system of record",
    },
    mongo: {
      phase: mongo.phase || "idle",
      electionMs: Number.isFinite(mongo.electionMs) ? mongo.electionMs : null,
      electing: mongo.phase === "electing",
      startedAt: Number.isFinite(mongo.startedAt) ? mongo.startedAt : null,
      showElection: mongo.phase === "electing"
        || (Number.isFinite(mongo.finishedAt) && now - mongo.finishedAt >= 0 && now - mongo.finishedAt <= 20000),
      primary: viewMembers.find((member) => member.primary)?.id || null,
      newPrimary: mongo.newPrimary ? memberId(mongo.newPrimary) : null,
    },
    members: viewMembers,
    orders: { retrying, pending, lost, waiting: retrying + pending },
    edges: {
      phoneRead: {
        flowing: phoneReads > 0,
        count: phoneReads,
        ms: phoneFresh ? Math.round(activity.phoneMs) : null,
      },
      agentRead: { flowing: agentReads > 0, count: agentReads },
      cdc: { flowing: cdcFlowing, ageMs: cdcAge },
      writeback: { tone: waiting ? "waiting" : "synced", retrying, pending, lost },
      search: { lit: searchLit },
    },
    load: {
      enabled: load.enabled !== false,
      running: Boolean(load.running),
      target: load.target || null,
      spread: Boolean(load.spread || latest.spread),
    },
  };
}

export const PHASE_CAPTIONS = {
  live: "Live. This laptop is running phase 3: channels read and write MongoDB, and the outbox keeps Oracle current.",
  1: "Phase 1, lift and shift. JDBC only, one data-access layer the app owns. The risk is that every channel still waits on Oracle.",
  2: "Phase 2, read-only ODL. CDC feeds MongoDB. New channels read it. No code change to the migrated app.",
  3: "Phase 3, Y-loading. Channels also write to MongoDB. The outbox keeps Oracle, the system of record, in sync.",
};

export function normalizePhase(phase) {
  const key = String(phase || "live");
  return key === "1" || key === "2" || key === "3" || key === "live" ? key : "live";
}

// Hides the boxes and arrows that do not exist in that phase.
// Live numbers stay on the payload; the picture only shows the ones this phase owns.
export function applyPhase(view, phase = "live") {
  const key = normalizePhase(phase);
  const topology = key === "live" ? "3" : key;
  const visible = {
    phone: true,
    agent: true,
    oracle: true,
    api: topology !== "1",
    mongo: topology !== "1",
    mongot: topology !== "1",
    migrated: topology === "2",
    direct: topology === "1",
    phoneRead: topology !== "1",
    agentRead: topology !== "1",
    read: topology !== "1",
    search: topology !== "1",
    cdc: topology !== "1",
    writeback: topology === "3",
    migratedWrite: topology === "2",
  };
  const phone = view.edges?.phoneRead || { flowing: false, count: 0, ms: null };
  const agent = view.edges?.agentRead || { flowing: false, count: 0 };
  return {
    ...view,
    phase: key,
    topology,
    caption: PHASE_CAPTIONS[key],
    visible,
    edges: {
      ...view.edges,
      direct: {
        flowing: topology === "1" && (phone.flowing || agent.flowing),
        ms: topology === "1" ? phone.ms : null,
        count: topology === "1" ? (phone.count || 0) + (agent.count || 0) : 0,
      },
    },
  };
}
