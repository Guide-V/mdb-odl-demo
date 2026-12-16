import http from "k6/http";
import exec from "k6/execution";
import { Rate, Trend } from "k6/metrics";
import { requestAt, readUrl, validRead } from "./traffic.mjs";

const { base, accounts, seconds, lanes } = JSON.parse(__ENV.PLAN);
const metrics = {};
const scenarios = {};
const thresholds = {};
for (const [name, lane] of Object.entries(lanes)) {
  scenarios[name] = {
    executor: "constant-arrival-rate", rate: lane.rate, timeUnit: "1s",
    duration: `${seconds}s`, preAllocatedVUs: lane.vus, maxVUs: lane.vus, gracefulStop: "12s",
  };
  metrics[name] = { errors: new Rate(`${name}_errors`), ms: new Trend(`${name}_ms`, true) };
  // Materialize per-scenario counters in k6's summary, even when no iterations drop.
  thresholds[`dropped_iterations{scenario:${name}}`] = ["count>=0"];
}

export const options = {
  scenarios, thresholds, summaryTrendStats: ["p(50)", "p(95)", "p(99)"],
  systemTags: ["scenario", "name", "status"],
};

export default function () {
  const name = exec.scenario.name;
  const lane = lanes[name];
  const request = requestAt(lane, exec.scenario.iterationInTest, accounts, seconds);
  if (!request) return;
  const res = http.get(readUrl(base, request), {
    timeout: "10s", redirects: 0, tags: { name: `${lane.source}/${lane.workload}` },
  });
  let valid = false;
  if (res.status === 200) {
    try { valid = validRead(res.json(), request); } catch { /* malformed JSON */ }
  }
  metrics[name].errors.add(!valid);
  if (valid) metrics[name].ms.add(res.timings.duration);
}

export function handleSummary(data) {
  return { stdout: JSON.stringify(data.metrics) };
}
