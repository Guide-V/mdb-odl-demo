import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compare, config, csv, parityIds, summarize, verifyParity } from "./plan.mjs";
import { lanes, readUrl, validRead } from "./traffic.mjs";

const c = config(process.env);
const dir = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.env.ODL_PORT ?? 3000);
const image = process.env.K6_IMAGE ?? "grafana/k6:2.0.0";
const native = image === "native";
const base = `http://${native ? "127.0.0.1" : "host.docker.internal"}:${port}`;

async function read(request) {
  const url = readUrl(`http://127.0.0.1:${port}`, request);
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10000) });
  const body = await res.json().catch(() => null);
  if (res.status !== 200 || !validRead(body, request)) {
    throw new Error(`Invalid preflight response (HTTP ${res.status}): ${url}`);
  }
  return body;
}

async function preflight() {
  const ids = parityIds(c);
  for (const accountId of ids) {
    const request = { source: "oracle", workload: c.workload, accountId };
    const oracle = await read(request);
    for (const source of c.sources) {
      if (source !== "oracle") verifyParity(oracle, await read({ ...request, source }));
    }
  }
  await read({ source: "oracle", workload: "legacy", accountId: ids[0] });
  console.log(`Parity OK: ${c.workload}, ${ids.length} accounts, ${c.sources.join(", ")}. Legacy OK.`);
}

function k6(...args) {
  const host = process.platform === "linux" ? ["--add-host=host.docker.internal:host-gateway"] : [];
  const docker = ["run", "--rm", ...host, "-v", `${dir}:/bench:ro`, "-w", "/bench", image];
  return execFileSync(native ? "k6" : "docker", native ? args : [...docker, ...args], {
    cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}

await preflight();
if (process.env.PREFLIGHT_ONLY === "1") process.exit(0);

const engine = k6("version");
const batch = new Date().toISOString().replaceAll(":", "-");
const out = `${dir}results/${batch}`;
mkdirSync(out, { recursive: true });
console.log(`Writing ${out}`);
const rows = [];
for (const source of c.sources) {
  for (const phase of ["warmup", "measure"]) {
    const started = new Date().toISOString();
    const plan = { base, accounts: c.accounts, seconds: c[phase], lanes: lanes(c, source) };
    console.log(`${source} + Oracle legacy: ${phase} ${plan.seconds}s`);
    const metrics = JSON.parse(k6("run", "--quiet", "--no-usage-report", "-e", `PLAN=${JSON.stringify(plan)}`, "load.js"));
    for (const row of summarize(c, source, phase, metrics)) {
      rows.push({ batch, started, engine, image, port, ...row });
    }
    writeFileSync(`${out}/runs.csv`, csv(rows));
  }
}
const deltas = csv(compare(rows));
writeFileSync(`${out}/comparison.csv`, deltas);
console.log("Measured differences (candidate minus Oracle):\n" + deltas);
if (rows.some(row => row.phase === "measure" && (row.errors || row.dropped))) {
  console.error("Measured errors or drops: check runs.csv before interpreting latency.");
  process.exitCode = 1;
}
