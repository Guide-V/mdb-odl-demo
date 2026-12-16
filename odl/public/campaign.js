import { checkParity, csv, lane, routingCounts } from "./campaign-run.js";

const el = (id) => document.getElementById(id);
const label = { oracle: "Oracle SQL", duality: "Oracle Duality", snapshot: "Oracle snapshot",
  mongo: "MongoDB primary", secondary: "MongoDB secondary" };
const results = [];
let controller, activeSamples;

async function json(path, options) {
  const response = await fetch(path, { cache: "no-store", ...options });
  const body = await response.json();
  if (!response.ok) throw new Error(body.message || `HTTP ${response.status}`);
  return body;
}

function read(source, workload, accountId, signal = controller.signal) {
  const params = new URLSearchParams({ source, workload, accountId });
  return json(`/api/bench/read?${params}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
}

const fixed = (n, unit = "") => Number.isFinite(n) ? `${n.toFixed(1)}${unit}` : "–";

async function poll() {
  if (!controller && el("panel-peak").hidden && el("panel-fail").hidden) return;
  try {
    const { source, batch, lag, version, marker, now, cpu } = await json("/api/bench/telemetry");
    if (Number.isFinite(cpu)) activeSamples?.push(cpu);
    const age = batch ? fixed((now - Date.parse(batch)) / 1000, "s ago") : "unknown";
    const offsets = Object.entries(lag).map(([host, ms]) => `${host.split(":")[0]} ${ms} ms`);
    el("campaign-health").textContent = `CDC ${source} · Last projected batch: ${age} (not source lag) · Secondary optime gaps: ${offsets.join(", ") || "unknown"}`;
    const elapsed = marker ? fixed(((marker.observed ?? now) - marker.committed) / 1000, "s") : "";
    el("cdc-marker").textContent = `CDC ${source} · Customer 360 v${version ?? "?"}` +
      (marker ? ` · Oracle marker v${marker.version} · ${marker.observed ? "Seen after" : "Waiting"} ${elapsed}` : "");
  } catch {
    el("campaign-health").textContent = el("cdc-marker").textContent = "Telemetry unavailable.";
  }
}
setInterval(poll, 2000);

function render({ run, source, rate, workload, digital, legacy, cpu, stopped }) {
  const row = el("campaign-results").tBodies[0].insertRow();
  const errors = digital.errors + legacy.errors, drops = digital.dropped + legacy.dropped;
  const title = `${run} · ${label[source]}`;
  for (const text of [title, fixed(digital.rps), fixed(digital.p95), fixed(digital.p99),
    fixed(legacy.p95), fixed(cpu, "%"), `${errors} / ${drops}`]) row.insertCell().textContent = text;
  const nodes = Object.entries(digital.nodes).sort().map(([host, count]) => `${host.split(":")[0]}: ${count}`);
  const routes = routingCounts(source, digital, legacy);
  const detail = el("campaign-results").tBodies[0].insertRow().insertCell();
  detail.colSpan = 7;
  detail.textContent = `${workload} · ${rate}/s · Successful reads: ${routes.oracleReads} Oracle (${legacy.ok} legacy), ${routes.odlReads} ODL` +
    (nodes.length ? ` · ${nodes.join(" · ")}` : "") +
    (stopped ? " · stopped" : errors || drops ? " · incomplete traffic" : "");
  if (errors || drops || stopped) detail.className = "error";
  results.push({
    run, time: new Date().toISOString(), stack: source, workload, workers: 1, digital_users_max: 12,
    legacy_users_max: 2, target_rps: rate, legacy_target_rps: 5, scheduled_seconds: 10, stopped,
    ...digital, ...routes, nodes: JSON.stringify(digital.nodes), legacy_ok: legacy.ok, legacy_p95_ms: legacy.p95,
    legacy_errors: legacy.errors, legacy_drops: legacy.dropped, oracle_container_cpu_pct: cpu,
  });
  el("campaign-save").disabled = false;
}

let run = 0;
el("campaign").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (controller) return;
  controller = new AbortController();
  const { signal } = controller;
  const message = el("campaign-message");
  const progress = el("campaign-progress");
  const workload = el("campaign-workload").value;
  const rate = Number(el("campaign-rate").value);
  const sources = [el("campaign-oracle").value, el("campaign-mongo").value];
  if (++run % 2 === 0) sources.reverse();
  const controls = el("campaign").querySelectorAll("select, [type=submit]");
  controls.forEach((control) => { control.disabled = true; });
  el("campaign-stop").disabled = false;
  el("campaign-detail").hidden = true;
  progress.value = 0;
  let timer;
  try {
    message.textContent = "Checking 100 customer responses against live Oracle SQL…";
    const expected = await checkParity(read, sources, workload);
    await read("oracle", "legacy", "CA00000020");
    el("campaign-example").textContent = JSON.stringify(JSON.parse(expected.get("CA00000020")), null, 2);
    el("campaign-detail").hidden = false;
    for (const [index, source] of sources.entries()) {
      const start = performance.now();
      message.textContent = `100 profiles matched. Running ${label[source]} (${index + 1}/2)…`;
      timer = setInterval(() => {
        progress.value = index * 10 + Math.min(10, (performance.now() - start) / 1000);
      }, 100);
      activeSamples = [];
      const [digital, legacy] = await Promise.all([
        lane({ source, workload, read, expected, rate, users: 12, seconds: 10, signal }),
        lane({ source: "oracle", workload: "legacy", read, rate: 5, users: 2, seconds: 10, signal }),
      ]);
      clearInterval(timer);
      const cpu = activeSamples.length ? activeSamples.reduce((a, b) => a + b) / activeSamples.length : null;
      activeSamples = null;
      render({ run, source, workload, rate, cpu, digital, legacy, stopped: signal.aborted });
      signal.throwIfAborted();
    }
    progress.value = 20;
    message.textContent = "Run complete. Compare legacy p95 only when both paths served the offered traffic without errors or drops.";
  } catch (error) {
    message.textContent = signal.aborted ? "Run stopped." : error.message;
  } finally {
    controller = activeSamples = null;
    clearInterval(timer);
    controls.forEach((control) => { control.disabled = false; });
    el("campaign-stop").disabled = true;
  }
});

el("campaign-stop").onclick = () => controller?.abort();
el("campaign-save").onclick = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv(results)], { type: "text/csv" }));
  link.download = `campaign-${Date.now()}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

el("btn-cdc-drill").onclick = async () => {
  const button = el("btn-cdc-drill"), note = el("cdc-drill-message");
  button.disabled = true;
  note.textContent = "Waiting for the source to pause, mark the line and resume…";
  try {
    await json("/api/drills/cdc", { method: "POST" });
    note.textContent = "Source resumed. The marker is checked every two seconds.";
  } catch (error) {
    note.textContent = `${error.message} Verify the source in Kafka Connect.`;
  } finally { button.disabled = false; }
};

el("btn-reconcile").onclick = async () => {
  const button = el("btn-reconcile"), note = el("reconciliation");
  button.disabled = true;
  note.textContent = "Comparing customer orders with the outbox and Oracle…";
  try {
    const check = await json("/api/drills/reconcile");
    note.textContent = [
      `${new Date(check.checkedAt).toLocaleTimeString()} · ${check.state}`,
      check.unavailable && `${check.unavailable} unavailable`,
      `${check.committed ?? "?"} purchases`, `${check.outbox ?? "?"} events`,
      `${check.assetsFound ?? "?"}/${check.assetsExpected ?? "?"} add-ons matched in Oracle`,
      check.unverifiedTopups && `${check.unverifiedTopups} top-ups not independently verifiable`,
      ...check.issues.slice(0, 5).map((item) => `${item.orderId}: ${item.reason}`),
    ].filter(Boolean).join(" · ");
  } catch (error) { note.textContent = error.message; }
  finally { button.disabled = false; }
};
