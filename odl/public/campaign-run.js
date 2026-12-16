export function customerId(index) {
  return `CA${String(1 + (index * 37) % 100).padStart(8, "0")}`;
}

export function routingCounts(source, digital, legacy) {
  const odlReads = source === "mongo" || source === "secondary" ? digital.ok : 0;
  return { oracleReads: legacy.ok + digital.ok - odlReads, odlReads };
}

// Warm all routes on exactly the keys in the timed portion. Keep checking
// every digital response so a stale snapshot cannot quietly win on latency.
export async function checkParity(read, sources, workload) {
  const expected = new Map();
  const paths = [...new Set(["oracle", ...sources])];
  for (let i = 0; i < 100; i++) {
    const id = customerId(i);
    const values = await Promise.all(paths.map(async (source) =>
      JSON.stringify((await read(source, workload, id)).result)));
    const mismatch = values.findIndex((value) => value !== values[0]);
    if (mismatch >= 0) throw new Error(`${id} differs on ${paths[mismatch]}. Check CDC or refresh the snapshot.`);
    expected.set(id, values[0]);
  }
  return expected;
}

export function summarize(samples, elapsedMs) {
  const times = [], nodes = {};
  let errors = 0, dropped = 0;
  for (const sample of samples) {
    if (sample.dropped) dropped++;
    else if (sample.error) errors++;
    else {
      times.push(sample.ms);
      if (sample.node) nodes[sample.node] = (nodes[sample.node] ?? 0) + 1;
    }
  }
  times.sort((a, b) => a - b);
  const pct = (p) => times[Math.ceil(times.length * p) - 1] ?? null;
  return { ok: times.length, errors, dropped, p95: pct(.95), p99: pct(.99),
    rps: times.length * 1000 / elapsedMs, nodes };
}

export function csv(rows) {
  const fields = Object.keys(rows[0]);
  const escape = (value) => /[",\n]/.test(value) ? `"${String(value).replaceAll('"', '""')}"` : value ?? "";
  return [fields.join(","), ...rows.map((row) => fields.map((key) => escape(row[key])).join(",")), ""].join("\n");
}

// Fixed arrivals, bounded concurrency. Do not make an overloaded route look
// healthy by silently reducing the offered rate or replaying a delayed burst.
export async function lane({ read, source, workload, rate, users, seconds, expected, signal }) {
  const samples = [], active = new Set();
  const start = performance.now();
  async function issue(id) {
    const before = performance.now();
    try {
      const { result, node } = await read(source, workload, id, signal);
      const ms = performance.now() - before;
      if (expected && JSON.stringify(result) !== expected.get(id)) samples.push({ error: true });
      else samples.push({ ms, node });
    } catch {
      samples.push({ error: true });
    }
  }
  for (let i = 0; i < rate * seconds; i++) {
    const due = start + i * 1000 / rate;
    if (due > performance.now()) await new Promise((resolve) => setTimeout(resolve, due - performance.now()));
    if (signal.aborted) break;
    if (active.size >= users || performance.now() - due >= 1000 / rate) {
      samples.push({ dropped: true });
      continue;
    }
    const task = issue(customerId(i)).finally(() => active.delete(task));
    active.add(task);
  }
  await Promise.all(active);
  const elapsedMs = performance.now() - start;
  return summarize(samples, signal.aborted ? elapsedMs : Math.max(seconds * 1000, elapsedMs));
}
