import { setTimeout as delay } from "node:timers/promises";
import { PERSONA_ID } from "./care.js";

export async function readCustomer(collection) {
  const started = Date.now();
  try {
    // Bound selection, retries and the read together. The API's normal 12s
    // selection window can hide an entire 4s replica-set election.
    const doc = await collection.findOne({ _id: PERSONA_ID }, {
      projection: { name: 1 }, readPreference: "primary", timeoutMS: 500,
    });
    return { ok: Boolean(doc), ms: Date.now() - started, name: doc?.name ?? null };
  } catch {
    return { ok: false, ms: Date.now() - started, name: null };
  }
}

// Start only after Docker confirms the stop. A primary-only success is the
// client's recovery signal, regardless of when the independent watcher sees it.
export async function sampleElectionReads(mongo, read, {
  now = Date.now, wait = delay, timeoutMs = 25000,
} = {}) {
  const deadline = mongo.startedAt + timeoutMs;
  let firstFailedAt = null;
  mongo.readProbePhase = "probing";
  mongo.readRecoveryMs = null;
  mongo.readInterruptionMs = null;
  mongo.readsOk = 0;
  mongo.readsFailed = 0;
  while (now() < deadline && mongo.phase !== "rejoining") {
    const started = now();
    const { ok } = await read();
    const finished = now();
    if (mongo.phase === "rejoining" || finished > deadline) break;
    if (ok) {
      mongo.readsOk += 1;
      mongo.readRecoveryMs = finished - mongo.startedAt;
      // This observed interval includes retries and sampling delay. It isn't
      // a continuous availability measurement or a count of failed user calls.
      mongo.readInterruptionMs = firstFailedAt == null ? null : finished - firstFailedAt;
      mongo.readProbePhase = "recovered";
      return;
    }
    firstFailedAt ??= started;
    mongo.readsFailed += 1;
    await wait(200);
  }
  mongo.readProbePhase = mongo.phase === "rejoining" ? "cancelled" : "timed-out";
}
