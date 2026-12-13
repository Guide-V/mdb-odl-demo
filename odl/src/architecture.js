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
  legacy = {},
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
  const ftpAt = Date.parse(legacy.ftp?.exportedAt || "");
  const sqlAt = Number(legacy.sql?.at);
  const apiAt = Number(legacy.api?.at);
  const freshAt = Number(legacy.sql?.freshAt);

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
      export: {
        flowing: Number.isFinite(ftpAt),
        ageMs: Number.isFinite(ftpAt) ? Math.max(0, now - ftpAt) : null,
        name: legacy.ftp?.name || null,
      },
      sql: {
        flowing: Number.isFinite(sqlAt) && now - sqlAt >= 0 && now - sqlAt < 8000,
        ms: Number.isFinite(legacy.sql?.ms) ? legacy.sql.ms : null,
        ageMs: Number.isFinite(freshAt) ? Math.max(0, now - freshAt) : null,
        name: legacy.sql?.name || null,
      },
      dataApi: {
        flowing: Number.isFinite(apiAt) && now - apiAt >= 0 && now - apiAt < 8000,
        ms: Number.isFinite(legacy.api?.ms) ? legacy.api.ms : null,
        count: legacy.api?.count || 0,
      },
    },
    legacy: {
      ftp: {
        exportedAt: Number.isFinite(ftpAt) ? new Date(ftpAt).toISOString() : null,
        ageMs: Number.isFinite(ftpAt) ? Math.max(0, now - ftpAt) : null,
        name: legacy.ftp?.name || null,
      },
      sql: {
        ms: Number.isFinite(legacy.sql?.ms) ? legacy.sql.ms : null,
        ageMs: Number.isFinite(freshAt) ? Math.max(0, now - freshAt) : null,
        name: legacy.sql?.name || null,
      },
      api: {
        ms: Number.isFinite(legacy.api?.ms) ? legacy.api.ms : null,
        count: legacy.api?.count || 0,
      },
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
  live: "Live. This laptop is running phase 2: channels read and write MongoDB, the outbox keeps Oracle current, and a legacy app calls the Customer 360 API.",
  lift: "Lift-only. The lifted app is on Oracle 26ai, and Oracle is the only database. At peak the box is hot. The 10–20 legacy apps still read last night's file from FTP. RAC and Data Guard can absorb this. They take cost, complexity, and time.",
  1: "Phase 1, lift plus a read-only ODL. CDC runs beside the lifted app, and that app does not change. The billing report uses the SQL Interface. This track is parallel: if it slips, the 26ai go-live does not move. MyTelco reads switch over with a feature flag. This picture is that flag.",
  2: "Phase 2, Y-loading. Channels write to MongoDB. The outbox keeps Oracle, the system of record, in sync. A legacy app calls the Customer 360 API. Legacy modules retire one at a time.",
};

export function normalizePhase(phase) {
  const key = String(phase || "live");
  return key === "lift" || key === "1" || key === "2" || key === "live" ? key : "live";
}

// Lift-only is the Oracle-only picture. Phase 1 reads MongoDB and does not write.
// Phase 2, and Live, are the Y-loading picture this laptop is running.
export function readsOracle(phase) {
  return normalizePhase(phase) === "lift";
}

export function purchasePauses(phase) {
  return normalizePhase(phase) === "1";
}

// Hides the boxes and arrows that do not exist in that phase.
// Live numbers stay on the payload; the picture only shows the ones this phase owns.
export function applyPhase(view, phase = "live") {
  const key = normalizePhase(phase);
  const topology = key === "live" ? "2" : key;
  const lift = topology === "lift";
  const reads = topology === "1" || topology === "2";
  const writes = topology === "2";
  const visible = {
    phone: true,
    agent: true,
    oracle: true,
    api: reads,
    mongo: reads,
    mongot: reads,
    migrated: topology === "1",
    direct: lift,
    phoneRead: reads,
    agentRead: reads,
    read: reads,
    search: reads,
    cdc: reads,
    writeback: writes,
    migratedWrite: topology === "1",
    batch: true,
    ftp: true,
    legacyApps: true,
    ftpPath: true,
    sqlNode: reads,
    sqlPath: reads,
    dataApi: writes,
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
        flowing: lift && (phone.flowing || agent.flowing),
        ms: lift ? phone.ms : null,
        count: lift ? (phone.count || 0) + (agent.count || 0) : 0,
      },
    },
  };
}
