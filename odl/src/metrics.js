// Pure helpers for the promo-night chart. No sockets, no drivers.

export function percentile(values, p) {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[rank] * 10) / 10;
}

// Docker's CPU formula: 100 means one full core on the host.
export function cpuPercent(stats) {
  const cpu = stats?.cpu_stats;
  const pre = stats?.precpu_stats;
  if (!cpu?.cpu_usage || !pre?.cpu_usage) return null;
  const cpuDelta = cpu.cpu_usage.total_usage - pre.cpu_usage.total_usage;
  const sysDelta = (cpu.system_cpu_usage ?? 0) - (pre.system_cpu_usage ?? 0);
  const cores = cpu.online_cpus || cpu.cpu_usage.percpu_usage?.length || 1;
  if (!(sysDelta > 0) || cpuDelta < 0) return null;
  return Math.round((cpuDelta / sysDelta) * cores * 1000) / 10;
}

// No CPU quota means the container may use every core the host scheduled for it.
export function allowedCoreCount({ nanoCpus = 0, cpuQuota = 0, cpuPeriod = 0, onlineCpus = 0 } = {}) {
  if (Number(nanoCpus) > 0) return Number(nanoCpus) / 1e9;
  if (Number(cpuQuota) > 0) return Number(cpuQuota) / (Number(cpuPeriod) > 0 ? Number(cpuPeriod) : 100000);
  if (Number(onlineCpus) > 0) return Number(onlineCpus);
  return null;
}

// Share of the cores the container is allowed, from 0 to 100.
export function cpuShare(rawPercent, cores) {
  if (rawPercent == null || rawPercent === "") return null;
  const raw = Number(rawPercent);
  const count = Number(cores);
  if (!Number.isFinite(raw) || !(count > 0)) return null;
  return Math.max(0, Math.min(100, Math.round((raw / count) * 10) / 10));
}

export function customerId(index) {
  return `CA${String(index).padStart(8, "0")}`;
}

export function randomCustomerId(seed, random = Math.random) {
  const n = Math.max(1, Math.floor(Number(seed) || 1));
  const index = 1 + Math.floor(random() * n);
  return customerId(index);
}
