// Shared by Node (parity checks) and k6. No per-VU state.
export function lanes(c, source) {
  return {
    main: { source, workload: c.workload, rate: c.rate, vus: c.vus, seed: c.seed },
    legacy: {
      source: "oracle", workload: "legacy", rate: c.legacyRate, vus: c.legacyVus,
      seed: (c.seed ^ 0x9e3779b9) >>> 0,
    },
  };
}

export const accountId = n => `CA${String(n).padStart(8, "0")}`;

// Mix the global scenario index with the seed (MurmurHash3 finalizer).
// Exactly four in five target the first fifth of the seeded accounts.
export function accountAt(index, size, seed) {
  let x = (index + seed) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  const hash = (x ^ (x >>> 16)) >>> 0;
  const hot = Math.floor(size / 5);
  return accountId(1 + (index % 5 === 4 ? hot + hash % (size - hot) : hash % hot));
}

export function requestAt(lane, index, size, seconds) {
  // The k6 scheduler can start an extra iteration exactly at the end boundary.
  if (index >= seconds * lane.rate) return null;
  return { source: lane.source, workload: lane.workload, accountId: accountAt(index, size, lane.seed) };
}

export function readUrl(base, { source, workload, accountId }) {
  return `${base}/api/bench/read?source=${source}&workload=${workload}&accountId=${accountId}`;
}

export function validRead(body, request) {
  return body?.source === request.source && body.workload === request.workload &&
    body.accountId === request.accountId && Number.isFinite(body.ms) && body.ms >= 0 &&
    (body.node === null || typeof body.node === "string") &&
    body.result !== null && typeof body.result === "object" && !Array.isArray(body.result);
}
