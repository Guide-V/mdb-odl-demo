import { isDeepStrictEqual } from "node:util";
import { accountAt, accountId, lanes } from "./traffic.mjs";

export function config(env) {
  const workload = env.WORKLOAD ?? "profile";
  const sources = (env.SOURCES ?? "oracle,mongo").split(",").map(s => s.trim());
  const allowed = workload === "enriched" ? ["oracle", "mongo"] : ["oracle", "mongo", "secondary", "duality", "snapshot"];
  if (!["lookup", "profile", "eligibility", "enriched"].includes(workload)) {
    throw new Error("WORKLOAD must be lookup, profile, eligibility or enriched");
  }
  if (!sources.includes("oracle") || sources.length < 2 || new Set(sources).size !== sources.length ||
      sources.some(s => !allowed.includes(s))) {
    throw new Error(`SOURCES must include oracle and unique alternatives from ${allowed.join(",")}`);
  }
  function number(key, fallback, min = 1, max = 2147483647) {
    const value = env[key] ?? fallback;
    if (!/^\d+$/.test(value) || +value < min || +value > max) {
      throw new Error(`${key} must be an integer in ${min}..${max}`);
    }
    return +value;
  }
  return {
    workload, sources, accounts: number("SEED_ACCOUNTS", 20000, 20, 1000000),
    seed: number("SEED", 42, 0, 0xffffffff),
    rate: number("RATE", 20), legacyRate: number("LEGACY_RATE", 5),
    vus: number("VUS", 20), legacyVus: number("LEGACY_VUS", 5),
    warmup: number("WARMUP", 10), measure: number("DURATION", 60),
  };
}

export function parityIds(c) {
  // Cover the seed's single-line, second-service, second-line and second-bill shapes.
  const fixed = [1, 5, 10, 20, c.accounts].filter(n => n <= c.accounts).map(accountId);
  const trace = Array.from({ length: 5 }, (_, i) => accountAt(i, c.accounts, c.seed));
  return [...new Set([...fixed, ...trace])];
}

export function verifyParity(oracle, candidate) {
  if (!isDeepStrictEqual(oracle.result, candidate.result)) {
    throw new Error(`Result parity failed: ${candidate.source} vs oracle, ${oracle.workload}, ${oracle.accountId}`);
  }
}

export function summarize(c, source, phase, metrics) {
  return Object.entries(lanes(c, source)).map(([lane, spec]) => {
    // The k6 Rate receives true for an error, so its "passes" count errors.
    const { passes: errors, fails: ok } = metrics[`${lane}_errors`].values;
    const completed = errors + ok;
    const latency = metrics[`${lane}_ms`]?.values;
    return {
      source, phase, lane, stack: spec.source, workload: spec.workload,
      workers: 1, concurrent_users: spec.vus, seed: c.seed, lane_seed: spec.seed,
      accounts: c.accounts, warmup_s: c.warmup, duration_s: c.measure, window_s: c[phase],
      main_rps: c.rate, legacy_rps: c.legacyRate, main_vus: c.vus, legacy_vus: c.legacyVus,
      completed, completed_rps: completed / c[phase], success_rps: ok / c[phase],
      errors, error_rate: errors / completed,
      dropped: metrics[`dropped_iterations{scenario:${lane}}`]?.values.count ?? 0,
      p50_ms: latency?.["p(50)"], p95_ms: latency?.["p(95)"], p99_ms: latency?.["p(99)"],
    };
  });
}

export function compare(rows) {
  const measured = rows.filter(row => row.phase === "measure");
  const keys = ["lane", "workload", "workers", "seed", "accounts", "warmup_s", "duration_s",
    "main_rps", "legacy_rps", "main_vus", "legacy_vus"];
  const stats = ["p50_ms", "p95_ms", "p99_ms", "completed_rps", "success_rps", "errors", "error_rate", "dropped"];
  return measured.filter(row => row.source !== "oracle").map(row => {
    const base = measured.find(b => b.source === "oracle" && keys.every(k => b[k] === row[k]));
    if (!base) throw new Error(`No matching Oracle baseline for ${row.source}/${row.lane}`);
    const delta = stats.map(k => [`delta_${k}`, row[k] == null || base[k] == null ? null : row[k] - base[k]]);
    return { source: row.source, lane: row.lane, ...Object.fromEntries(delta) };
  });
}

export function csv(rows) {
  const keys = Object.keys(rows[0]);
  const field = value => {
    const s = String(value ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return [keys.join(","), ...rows.map(row => keys.map(k => field(row[k])).join(","))].join("\n") + "\n";
}
