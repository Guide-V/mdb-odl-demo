// CDC impact is two measured windows under the same load.
// The difference is running minus paused. A negative number is a real result too.

export function redoPerMinute(startBytes, endBytes, elapsedMs) {
  const start = Number(startBytes);
  const end = Number(endBytes);
  const elapsed = Number(elapsedMs);
  if (!Number.isFinite(start) || !Number.isFinite(end) || !(elapsed > 0)) return null;
  return Math.round(((end - start) / elapsed) * 60000);
}

function reading(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function subtract(running, paused) {
  if (running == null || paused == null) return null;
  return Math.round((running - paused) * 10) / 10;
}

export function impactDelta(running = {}, paused = {}) {
  const live = {
    cpu: reading(running.cpu),
    latencyMs: reading(running.latencyMs),
    redoBytesPerMin: reading(running.redoBytesPerMin),
  };
  const quiet = {
    cpu: reading(paused.cpu),
    latencyMs: reading(paused.latencyMs),
    redoBytesPerMin: reading(paused.redoBytesPerMin),
  };
  return {
    running: live,
    paused: quiet,
    difference: {
      cpu: subtract(live.cpu, quiet.cpu),
      latencyMs: subtract(live.latencyMs, quiet.latencyMs),
      redoBytesPerMin: subtract(live.redoBytesPerMin, quiet.redoBytesPerMin),
    },
  };
}
