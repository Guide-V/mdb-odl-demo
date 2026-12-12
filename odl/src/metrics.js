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

export function customerId(index) {
  return `CA${String(index).padStart(8, "0")}`;
}

export function randomCustomerId(seed, random = Math.random) {
  const n = Math.max(1, Math.floor(Number(seed) || 1));
  const index = 1 + Math.floor(random() * n);
  return customerId(index);
}
