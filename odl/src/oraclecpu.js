// Oracle container CPU as a share of the cores it may use. 100 is all of them.
import http from "node:http";
import { allowedCoreCount, cpuPercent, cpuShare } from "./metrics.js";

const socketPath = process.env.DOCKER_SOCKET || "/var/run/docker.sock";

function dockerGet(path) {
  return new Promise((resolve) => {
    const req = http.request({
      socketPath,
      path,
      method: "GET",
      timeout: 4000,
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        if (res.statusCode !== 200) {
          resolve(null);
          return;
        }
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          resolve(null);
        }
      });
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
    req.end();
  });
}

let hostCpu = null;

export async function readOracleCpu(name = process.env.ORACLE_CONTAINER || "telco-odl-oracle") {
  const stats = await dockerGet(`/containers/${encodeURIComponent(name)}/stats?stream=false`);
  if (!stats) return null;
  if (!hostCpu) {
    const info = await dockerGet(`/containers/${encodeURIComponent(name)}/json`);
    const host = info?.HostConfig || {};
    hostCpu = {
      nanoCpus: host.NanoCpus || 0,
      cpuQuota: host.CpuQuota || 0,
      cpuPeriod: host.CpuPeriod || 0,
    };
  }
  const online = stats.cpu_stats?.online_cpus || stats.cpu_stats?.cpu_usage?.percpu_usage?.length || 0;
  const cores = allowedCoreCount({ ...hostCpu, onlineCpus: online });
  const raw = cpuPercent(stats);
  return { raw, share: cpuShare(raw, cores), cores };
}
