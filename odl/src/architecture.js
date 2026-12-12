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
    viewMembers.push({
      id,
      state: down ? "DOWN" : (member.stateStr || "unknown"),
      health: down ? 0 : (member.health ?? 0),
      primary: !down && member.stateStr === "PRIMARY",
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
