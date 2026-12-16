// Turns the live demo signals into the architecture diagram.
// Every flag here is a reading: a recent request, a replica-set member,
// an outbox status, or a projector timestamp. Nothing is implied.

export const READ_WINDOW_MS = 2500;
export const CDC_FRESH_MS = 5000;
export const SEARCH_FRESH_MS = 4000;
export const PHONE_MS_FRESH_MS = 5000;
// Share of the cores the Oracle container may use. 100 is all of them.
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
  cdcDown = false,
  legacy = {},
} = {}) {
  const mongo = drill.mongo || {};
  const oraclePhase = drill.oracle?.phase || "unknown";
  const latest = load.latest || {};
  const cpu = Number.isFinite(latest.oracleCpu) ? latest.oracleCpu : null;
  const hot = Boolean(cpu != null && cpu >= ORACLE_HOT_CPU);
  const phoneReads = recentCount(activity.phone, now);
  const agentReads = recentCount(activity.agent, now);
  const phoneFresh = Number.isFinite(activity.phoneMs)
    && Number.isFinite(activity.phoneMsAt)
    && now - activity.phoneMsAt <= PHONE_MS_FRESH_MS;
  const searchLit = recentCount(activity.search, now, SEARCH_FRESH_MS) > 0;
  const cdcAge = Number.isFinite(cdcAt) ? now - cdcAt : null;
  const cdcFlowing = cdcAge != null && cdcAge >= 0 && cdcAge < CDC_FRESH_MS;
  const unavailable = orders.unavailable || !Number.isFinite(orders.retrying) || !Number.isFinite(orders.pending);
  const retrying = unavailable ? null : orders.retrying;
  const pending = unavailable ? null : orders.pending;
  const lost = unavailable ? null : orders.lost ?? null;
  const waiting = unavailable ? null : retrying + pending;
  const paused = oraclePhase === "down" || oraclePhase === "starting";
  const tone = unavailable ? "unavailable" : orders.unclassified ? "unknown"
    : paused || waiting > 0 ? "waiting" : "synced";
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
      cores: Number.isFinite(latest.oracleCores) ? latest.oracleCores : null,
      hot,
      role: "system of record",
    },
    mongo: {
      phase: mongo.phase || "idle",
      electionMs: Number.isFinite(mongo.electionMs) ? mongo.electionMs : null,
      readProbePhase: mongo.readProbePhase || "idle",
      readRecoveryMs: mongo.readRecoveryMs ?? null,
      readInterruptionMs: mongo.readInterruptionMs ?? null,
      readsOk: mongo.readsOk ?? 0,
      readsFailed: mongo.readsFailed ?? 0,
      electing: mongo.phase === "electing",
      startedAt: Number.isFinite(mongo.startedAt) ? mongo.startedAt : null,
      showElection: mongo.phase === "electing"
        || (Number.isFinite(mongo.finishedAt) && now - mongo.finishedAt >= 0 && now - mongo.finishedAt <= 20000),
      primary: viewMembers.find((member) => member.primary)?.id || null,
      newPrimary: mongo.newPrimary ? memberId(mongo.newPrimary) : null,
    },
    members: viewMembers,
    orders: { retrying, pending, lost, waiting },
    edges: {
      phoneRead: {
        flowing: phoneReads > 0,
        count: phoneReads,
        ms: phoneFresh ? Math.round(activity.phoneMs) : null,
      },
      agentRead: { flowing: agentReads > 0, count: agentReads },
      cdc: { flowing: cdcFlowing && !cdcDown, ageMs: cdcAge, down: Boolean(cdcDown) },
      writeback: { tone, retrying, pending, lost },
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
  live: "Live. This laptop is running phase 3: channels read and write MongoDB, the outbox keeps Oracle current, and a legacy app calls the Customer 360 API.",
  1: "Phase 1. The lifted app keeps the same JDBC driver. The demo channels use node-oracledb for Oracle reads. CDC builds Customer 360. Move either channel to MongoDB or switch it back. Legacy reports stay on last night's file.",
  2: "Phase 2, move read paths when a channel is ready. The channels read the ODL. The billing report uses the SQL Interface. The other legacy apps stay on the file. The lifted app does not change.",
  3: "Phase 3, Y-loading. Channels write to MongoDB. The outbox keeps Oracle, the system of record, in sync. A legacy app calls the Customer 360 API. Legacy modules retire one at a time.",
};

export function normalizePhase(phase) {
  const key = String(phase || "live");
  return key === "1" || key === "2" || key === "3" || key === "live" ? key : "live";
}

export const DEFAULT_READ_PATHS = { mytelco: "oracle", agent: "oracle" };

export function normalizeReadPaths(paths) {
  const next = { ...DEFAULT_READ_PATHS };
  for (const channel of ["mytelco", "agent"]) {
    if (paths?.[channel] === "mongo" || paths?.[channel] === "oracle") next[channel] = paths[channel];
  }
  return next;
}

// Phase 1 starts every channel on Oracle. Phase 2 and phase 3 have already moved the reads.
export function channelReadsOracle(phase, paths, channel) {
  if (normalizePhase(phase) !== "1") return false;
  return normalizeReadPaths(paths)[channel] !== "mongo";
}

export function purchasePauses(phase) {
  return normalizePhase(phase) === "1";
}

export function billingFromFile(phase) {
  return normalizePhase(phase) === "1";
}

// Hides the boxes and arrows that do not exist in that phase.
// Live numbers stay on the payload; the picture only shows the ones this phase owns.
export function applyPhase(view, phase = "live") {
  const key = normalizePhase(phase);
  const topology = key === "live" ? "3" : key;
  const paths = normalizeReadPaths(view.readPaths);
  const phoneOracle = channelReadsOracle(key, paths, "mytelco");
  const agentOracle = channelReadsOracle(key, paths, "agent");
  const alongside = topology === "1";
  const moved = topology === "2" || topology === "3";
  const writes = topology === "3";
  const visible = {
    phone: true,
    agent: true,
    oracle: true,
    api: moved || alongside,
    mongo: moved || alongside,
    mongot: moved || alongside,
    migrated: alongside || topology === "2",
    direct: alongside && (phoneOracle || agentOracle),
    phoneRead: moved || (alongside && !phoneOracle),
    agentRead: moved || (alongside && !agentOracle),
    read: moved || (alongside && (!phoneOracle || !agentOracle)),
    search: moved || (alongside && !agentOracle),
    cdc: moved || alongside,
    writeback: writes,
    migratedWrite: topology === "2" || (alongside && (phoneOracle || agentOracle)),
    batch: true,
    ftp: true,
    legacyApps: true,
    ftpPath: true,
    sqlNode: moved,
    sqlPath: moved,
    dataApi: writes,
  };
  const phone = view.edges?.phoneRead || { flowing: false, count: 0, ms: null };
  const agent = view.edges?.agentRead || { flowing: false, count: 0 };
  return {
    ...view,
    phase: key,
    topology,
    readPaths: paths,
    caption: PHASE_CAPTIONS[key],
    visible,
    edges: {
      ...view.edges,
      direct: {
        flowing: alongside && ((phoneOracle && phone.flowing) || (agentOracle && agent.flowing)),
        ms: alongside && phoneOracle ? phone.ms : null,
        count: alongside && (phoneOracle || agentOracle)
          ? (phoneOracle ? (phone.count || 0) : 0) + (agentOracle ? (agent.count || 0) : 0)
          : 0,
      },
    },
  };
}
