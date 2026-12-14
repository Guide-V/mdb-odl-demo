const $ = (id) => document.getElementById(id);

const state = {
  accountId: null,
  assets: [],
  timelineId: null,
  timelineTimer: null,
  changeTimer: null,
  changeStarted: 0,
  lastBody: null,
};

function thaiId() {
  let body = "89";
  for (let i = 0; i < 10; i += 1) body += Math.floor(Math.random() * 10);
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(body[i]) * (13 - i);
  return body + String((11 - (sum % 11)) % 10);
}

function el(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}

function showTab(name) {
  for (const button of document.querySelectorAll(".tabs button")) {
    const on = button.dataset.tab === name;
    button.setAttribute("aria-selected", on ? "true" : "false");
  }
  for (const panel of document.querySelectorAll(".panel")) {
    panel.hidden = panel.dataset.panel !== name;
  }
}

async function getJson(url) {
  const response = await fetch(url);
  const body = await response.json();
  if (!response.ok) throw new Error(body.message || response.statusText);
  return body;
}

function personButton(person, current) {
  const button = el("button");
  button.type = "button";
  if (current) button.setAttribute("aria-current", "true");
  button.append(el("strong", person.name || person.accountId));
  const mobile = (person.mobiles || [])[0];
  button.append(el("small", [person.accountNo, mobile].filter(Boolean).join(" · ")));
  button.addEventListener("click", () => loadCustomer(person.accountId));
  return button;
}

function renderPeople(node, people) {
  node.replaceChildren(...people.map((person) => personButton(person, person.accountId === state.accountId)));
}

async function loadSamples() {
  const people = await getJson("/api/samples");
  renderPeople($("samples"), people);
  if (!state.accountId && people.length) {
    const preferred = people.find((person) => person.accountId === "CA00000020") || people[0];
    await loadCustomer(preferred.accountId);
  }
}

async function search(query) {
  const result = await getJson(`/api/search?q=${encodeURIComponent(query)}`);
  $("search-source").textContent = result.source === "search"
    ? "MongoDB Search · lucene.thai"
    : result.source;
  renderPeople($("search-results"), result.customers);
}

function legacyRow(row) {
  const address = [row.ADDR_LINE1, row.SUBDISTRICT_TH, row.ZIPCODE].filter(Boolean).join(" ");
  const cells = [
    row.CA_NUM, row.CA_NAME, row.BA_NUM, row.BILL_CYCLE, row.SA_NUM,
    row.MSISDN, row.ASSET_STATUS, address,
  ];
  const tr = el("tr");
  if (row.error) {
    tr.append(el("td", row.error));
    return tr;
  }
  cells.forEach((value, index) => {
    const cell = el("td", value == null ? "" : String(value));
    if (index === cells.length - 1) cell.className = "addr";
    tr.append(cell);
  });
  return tr;
}

function greyDuplicates(table) {
  const rows = [...table.tBodies[0].rows];
  for (let r = 1; r < rows.length; r += 1) {
    const cells = rows[r].cells;
    const above = rows[r - 1].cells;
    for (let c = 0; c < cells.length && c < above.length; c += 1) {
      if (cells[c].textContent !== "" && cells[c].textContent === above[c].textContent) {
        cells[c].classList.add("dup");
      }
    }
  }
}

function renderTables(tables) {
  const payload = tables || { rows: {} };
  const rows = payload.rows || {};
  const names = ["CP_ACCOUNT", "CP_ADDRESS", "CP_ACCNT_ADDR", "CP_ZIPCODE", "CP_BILL_PROFILE", "CP_ASSET_INSTANCE"];
  $("oracle-tables").replaceChildren(...names.map((name) => {
    const list = rows[name] || [];
    const card = el("section");
    card.className = "mini";
    card.append(el("h3", `${name} · ${list.length}`));
    const wrap = el("div");
    wrap.className = "scroll";
    const table = document.createElement("table");
    const keys = list[0] ? Object.keys(list[0]) : [];
    const head = document.createElement("thead");
    const hr = document.createElement("tr");
    for (const key of keys) hr.append(el("th", key));
    head.append(hr);
    const body = document.createElement("tbody");
    for (const row of list) {
      const tr = document.createElement("tr");
      for (const key of keys) tr.append(el("td", row[key] == null ? "" : String(row[key])));
      body.append(tr);
    }
    if (!list.length) {
      const tr = document.createElement("tr");
      tr.append(el("td", "No rows"));
      body.append(tr);
    }
    table.append(head, body);
    wrap.append(table);
    card.append(wrap);
    return card;
  }));
  const source = payload.source === "oracle"
    ? "Read just now from CustomerProfileDB. Nothing here was copied by hand."
    : (payload.warning || "Showing the CDC landing zone.");
  $("tables-meta").textContent = source;
}

function renderAddon(doc) {
  const addon = doc.extensions?.esim5g;
  const note = $("addon-note");
  if (!addon) {
    note.textContent = "A new field on this document. No ALTER TABLE, no outage.";
    return;
  }
  note.textContent = "That field is only on the document. Oracle's tables did not change, and nothing restarted.";
  const block = el("section");
  block.className = "fresh";
  block.append(el("h3", addon.productName));
  block.append(el("p", `${addon.status} · ICCID ${addon.iccid}`));
  $("doc-card").append(block);
}

function renderDocument(doc) {
  const card = $("doc-card");
  const lines = [];
  const bits = [
    ["Name", doc.name],
    ["Account", doc.accountNo],
    ["National ID", doc.nationalId],
    ["Status", doc.status],
  ];
  if (doc.address) {
    bits.push(["Address", [doc.address.line1, doc.address.district, doc.address.province, doc.address.zipcode].filter(Boolean).join(" ")]);
  }
  const head = el("div");
  for (const [label, value] of bits) {
    const row = el("div");
    row.className = "kv";
    row.append(el("span", label), el("strong", value || ""));
    head.append(row);
  }
  card.replaceChildren(head);
  for (const billing of doc.billingAccounts || []) {
    const block = el("section");
    block.className = "ba";
    const count = (billing.serviceAccounts || []).reduce((sum, service) => sum + (service.assets || []).length, 0);
    block.append(el("h3", `Billing ${billing.accountNo} · ${billing.status}`));
    for (const service of billing.serviceAccounts || []) {
      for (const asset of service.assets || []) {
        lines.push(asset);
        block.append(el("p", `${asset.msisdn} · ${asset.productName} · ${asset.status}`));
      }
    }
    if (!count) block.append(el("p", "No lines on this billing account."));
    card.append(block);
  }
  if (!(doc.billingAccounts || []).length) {
    card.append(el("p", "Prospect. No billing account yet."));
  }
  renderAddon(doc);
  return lines;
}

function fillChange(doc, assets) {
  state.assets = assets;
  $("change-who").textContent = `${doc.name} · ${doc.accountNo}. This writes straight to CustomerProfileDB. The ODL is not called.`;
  $("change-asset").replaceChildren(...assets.map((asset) => {
    const option = el("option", `${asset.msisdn} · ${asset.status} · ${asset.rowId}`);
    option.value = asset.rowId;
    return option;
  }));
  const first = assets[0];
  $("change-mobile").value = first ? first.msisdn : (doc.mobiles || [])[0] || "";
  $("change-asset").onchange = () => {
    const asset = state.assets.find((item) => item.rowId === $("change-asset").value);
    if (asset) $("change-mobile").value = asset.msisdn;
  };
}

async function loadCustomer(accountId) {
  const payload = await getJson(`/api/customer360?id=${encodeURIComponent(accountId)}`);
  state.accountId = accountId;
  const rows = payload.legacy || [];
  const body = $("legacy-table").tBodies[0];
  body.replaceChildren(...rows.map(legacyRow));
  greyDuplicates($("legacy-table"));
  renderTables(payload.tables);
  $("join-sql").textContent = payload.joinSql || "";
  const timings = payload.timings || {};
  $("legacy-meta").textContent = `${rows.length} flattened row${rows.length === 1 ? "" : "s"} · ${timings.legacyMs ?? "–"} ms · duplicated cells are grey`;
  const assets = renderDocument(payload.customer);
  const lineCount = assets.length;
  $("doc-meta").textContent = `1 document · ${lineCount} line${lineCount === 1 ? "" : "s"} · ${timings.customerMs ?? "–"} ms`;
  fillChange(payload.customer, assets);
  for (const button of document.querySelectorAll(".stack button")) {
    button.toggleAttribute("aria-current", button.querySelector("strong")?.textContent === payload.customer.name);
  }
}

function stopChangeTimer(caption) {
  if (state.changeTimer) clearInterval(state.changeTimer);
  state.changeTimer = null;
  $("timer-caption").textContent = caption;
}

async function updateInOracle(event) {
  event.preventDefault();
  $("change-error").textContent = "";
  const rowId = $("change-asset").value;
  const status = $("change-status").value;
  const accountId = state.accountId;
  if (!rowId || !accountId) {
    $("change-error").textContent = "Choose a customer with a mobile line first.";
    return;
  }
  state.changeStarted = performance.now();
  $("timer").classList.remove("idle");
  $("timer").textContent = "0.0s";
  $("timer-caption").textContent = "Oracle accepted the update. Waiting for Customer 360.";
  $("odl-status").textContent = "";
  if (state.changeTimer) clearInterval(state.changeTimer);
  state.changeTimer = setInterval(() => {
    $("timer").textContent = `${((performance.now() - state.changeStarted) / 1000).toFixed(1)}s`;
  }, 100);
  const response = await fetch("/api/oracle/asset-status", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rowId, status }),
  });
  const body = await response.json();
  if (!response.ok || !body.updated) {
    stopChangeTimer("The legacy update did not land.");
    $("change-error").textContent = body.message || "Oracle did not update that line.";
    return;
  }
  const started = Date.now();
  const watch = async () => {
    if (state.accountId !== accountId) return;
    const payload = await getJson(`/api/customer360?id=${encodeURIComponent(accountId)}`);
    const assets = [];
    for (const billing of payload.customer.billingAccounts || []) {
      for (const service of billing.serviceAccounts || []) assets.push(...(service.assets || []));
    }
    const asset = assets.find((item) => item.rowId === rowId);
    $("odl-status").textContent = asset ? `Customer 360 line status: ${asset.status}` : "Line not on the document yet.";
    if (asset && asset.status === status) {
      stopChangeTimer("The change is on the Customer 360 document.");
      fillChange(payload.customer, assets);
      return;
    }
    if (Date.now() - started > 20000) {
      stopChangeTimer("Still waiting after 20s.");
      return;
    }
    setTimeout(watch, 300);
  };
  watch();
}

function setStep(id, mode) {
  $(id).dataset.state = mode;
}

function renderTimeline(payload) {
  setStep("step-mongo", payload.mongoCommitted ? "done" : "run");
  const oracle = $("step-oracle");
  if (payload.oracleWritten) {
    oracle.dataset.state = "done";
    oracle.textContent = "Written to Oracle";
  } else if (payload.outboxStatus === "RETRYING" || payload.outboxStatus === "PENDING") {
    oracle.dataset.state = "run";
    oracle.textContent = `Written to Oracle · ${payload.outboxStatus}`;
  } else {
    oracle.dataset.state = "wait";
    oracle.textContent = "Written to Oracle";
  }
  setStep("step-cdc", payload.cdcCaptured ? "done" : (payload.oracleWritten ? "run" : "wait"));
  $("oracle-rows").textContent = payload.oracleRows ? JSON.stringify(payload.oracleRows, null, 2) : "";
}

function renderOutbox(events) {
  const body = $("outbox-table").tBodies[0];
  body.replaceChildren(...events.map((event) => {
    const tr = el("tr");
    tr.append(el("td", event.accountNo || event.accountId || ""));
    tr.append(el("td", event.status || ""));
    tr.append(el("td", String(event.attempts ?? "")));
    return tr;
  }));
}

async function refreshWrite(accountId) {
  const [timeline, outbox] = await Promise.all([
    getJson(`/api/timeline?accountId=${encodeURIComponent(accountId)}`),
    getJson("/api/outbox"),
  ]);
  renderTimeline(timeline);
  renderOutbox(outbox);
  const done = timeline.mongoCommitted && timeline.oracleWritten && timeline.cdcCaptured;
  if (!done && state.timelineId === accountId) {
    state.timelineTimer = setTimeout(() => refreshWrite(accountId), 500);
  }
}

function watchAccount(accountId) {
  state.timelineId = accountId;
  if (state.timelineTimer) clearTimeout(state.timelineTimer);
  setStep("step-mongo", "run");
  setStep("step-oracle", "wait");
  setStep("step-cdc", "wait");
  $("step-oracle").textContent = "Written to Oracle";
  refreshWrite(accountId);
}

async function postAccount(body) {
  state.lastBody = body;
  const response = await fetch("/customer-account/v3/customer/accounts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  $("create-result").textContent = `${response.status}\n${JSON.stringify(payload, null, 2)}`;
  if (response.ok) watchAccount(payload.accountId);
}

function formBody() {
  return {
    activity: $("activity").value,
    idCardNum: $("idCardNum").value.trim(),
    firstName: $("firstName").value.trim(),
    lastName: $("lastName").value.trim(),
    houseNo: $("houseNo").value.trim(),
    zipcode: $("zipcode").value.trim(),
  };
}

function freshId() {
  $("activity").value = "Prospect";
  $("zipcode").value = "10330";
  $("idCardNum").value = thaiId();
}

document.querySelectorAll(".tabs button").forEach((button) => {
  button.addEventListener("click", () => showTab(button.dataset.tab));
});

$("search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  search($("search").value.trim());
});

$("btn-addon").addEventListener("click", async () => {
  if (!state.accountId) return;
  $("addon-note").textContent = "Writing the new field…";
  const response = await fetch("/api/customer360/addon", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ accountId: state.accountId }),
  });
  const body = await response.json();
  if (!response.ok) {
    $("addon-note").textContent = body.message || "The add-on could not be saved.";
    return;
  }
  await loadCustomer(state.accountId);
});

$("change-form").addEventListener("submit", updateInOracle);

$("create-form").addEventListener("submit", (event) => {
  event.preventDefault();
  postAccount(formBody());
});

$("btn-invalid").addEventListener("click", () => {
  $("idCardNum").value = "1100400000014";
  $("activity").value = "Prospect";
  postAccount(formBody());
});

$("btn-zip").addEventListener("click", () => {
  freshId();
  $("zipcode").value = "99999";
  postAccount(formBody());
});

$("btn-new").addEventListener("click", () => {
  freshId();
  $("activity").value = "New";
  postAccount(formBody());
});

$("btn-again").addEventListener("click", () => {
  if (state.lastBody) postAccount(state.lastBody);
});

$("btn-fresh").addEventListener("click", freshId);

const loadUi = { running: false, target: "oracle", enabled: true };
let loadGen = 0;

function fmt(value, suffix) {
  if (value == null || Number.isNaN(value)) return "–";
  return `${value}${suffix || ""}`;
}

function drawChart(samples) {
  const svg = $("load-chart");
  if (!svg) return;
  const width = 640;
  const height = 170;
  const pad = 12;
  const list = samples.length ? samples : [{ oracleCpu: 0, oracleOps: 0, odlOps: 0, target: "oracle" }];
  const cpuMax = Math.max(40, ...list.map((sample) => sample.oracleCpu || 0));
  const opsMax = Math.max(5, ...list.map((sample) => Math.max(sample.oracleOps || 0, sample.odlOps || 0)));
  const x = (index) => pad + (list.length < 2 ? 0 : (index / (list.length - 1)) * (width - pad * 2));
  const yOf = (value, max) => height - pad - (value / max) * (height - pad * 2);
  const path = (pick, max) => list.map((sample, index) => {
    const cmd = index === 0 ? "M" : "L";
    return `${cmd}${x(index).toFixed(1)},${yOf(pick(sample) || 0, max).toFixed(1)}`;
  }).join(" ");
  const cpu = path((sample) => sample.oracleCpu, cpuMax);
  const ops = path((sample) => (sample.target === "odl" ? sample.odlOps : sample.oracleOps), opsMax);
  svg.replaceChildren();
  for (const [d, name] of [[cpu, "cpu"], [ops, "ops"]]) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", "path");
    node.setAttribute("d", d);
    node.setAttribute("class", name);
    svg.append(node);
  }
}

function paintLoad(body) {
  loadUi.enabled = body.enabled !== false;
  loadUi.running = Boolean(body.running);
  loadUi.target = body.target || "oracle";
  const latest = body.latest || {};
  $("stat-cpu").textContent = fmt(latest.oracleCpu, "%");
  const cores = latest.oracleCores;
  if ($("stat-cpu-note")) {
    $("stat-cpu-note").textContent = cores ? `of ${cores} cores allowed` : "Oracle CPU";
  }
  $("stat-ora-ms").textContent = fmt(latest.oracleLatencyMs, " ms");
  $("stat-ora-ops").textContent = fmt(latest.oracleOps);
  $("stat-odl-ms").textContent = fmt(latest.odlLatencyMs, " ms");
  $("stat-odl-ops").textContent = fmt(latest.odlOps);
  if ($("stat-ora-note")) {
    $("stat-ora-note").textContent = latest.oracleLatencyFresh
      ? "Oracle p50, this second"
      : "Oracle p50, last second";
  }
  if ($("stat-odl-note")) {
    $("stat-odl-note").textContent = latest.odlLatencyFresh
      ? "ODL p50, this second"
      : "ODL p50, last second";
  }
  $("btn-spike").textContent = loadUi.running ? "Stop the spike" : "Start the spike";
  $("btn-target").textContent = loadUi.target === "odl"
    ? "Serve this spike from Oracle"
    : "Serve this spike from the ODL";
  if (!loadUi.enabled) {
    $("load-caption").textContent = body.message || "Lite mode is on, so the spike is not running.";
  } else if (loadUi.running && loadUi.target === "odl") {
    $("load-caption").textContent = "The spike is on the ODL. Oracle CPU is the share of cores this container may use. The reads are one find by customer id.";
  } else if (loadUi.running) {
    $("load-caption").textContent = "The spike is on Oracle, the 8-join. Move it to the ODL and watch this CPU share.";
  }
  const latestNodes = latest.nodes || {};
  const nodeText = Object.entries(latestNodes)
    .map(([host, ops]) => {
      const name = host.split(":")[0];
      return `${name === "mongo4" ? "mongo4 read-only, no vote" : name} ${ops}/s`;
    })
    .join(" · ");
  $("node-reads").textContent = nodeText
    ? `${body.spread || latest.spread ? "Reads spread across secondaries" : "Reads pinned to one secondary"}: ${nodeText}`
    : "";
  const capacity = body.capacity || {};
  const capacityBody = $("capacity-body");
  if (capacityBody) {
    const coreNote = cores ? ` Each figure is a share of the ${cores} cores this container may use.` : "";
    capacityBody.textContent = capacity.ready
      ? `Spike on Oracle: ${capacity.onOracle}% CPU. Spike on the ODL: ${capacity.onOdl}% CPU. Difference on this run: ${capacity.points} percentage points.${coreNote}`
      : "Oracle capacity freed appears after the spike has run on Oracle and on the ODL. Both numbers are a share of the cores this container may use. Nothing is projected.";
  }
  drawChart(body.samples || []);
}

async function refreshLoad() {
  const gen = ++loadGen;
  try {
    const body = await getJson("/api/load");
    if (gen !== loadGen) return;
    paintLoad(body);
  } catch (error) {
    if (gen === loadGen) $("load-caption").textContent = error.message;
  }
}

async function postLoad(body) {
  const gen = ++loadGen;
  const response = await fetch("/api/load", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (gen !== loadGen) return;
  paintLoad(payload);
}

$("btn-spike").addEventListener("click", () => {
  if (!loadUi.enabled) return;
  postLoad({ running: !loadUi.running, target: loadUi.target });
});

$("btn-target").addEventListener("click", () => {
  if (!loadUi.enabled) return;
  postLoad({ running: true, target: loadUi.target === "odl" ? "oracle" : "odl" });
});

$("btn-scale").addEventListener("click", async () => {
  $("scale-note").textContent = "Starting a fourth MongoDB node and waiting for it to join…";
  const response = await fetch("/api/scale/node", { method: "POST" });
  const body = await response.json();
  if (!response.ok) {
    $("scale-note").textContent = body.message || "The node did not join.";
    return;
  }
  const quiet = body.votes === 0 && body.priority === 0;
  $("scale-note").textContent = quiet
    ? `${body.host} is ${body.state}. Read-only, no vote. The voters stay an odd number, so this node adds read capacity and cannot be elected. This is not sharding.`
    : `${body.host} is ${body.state}. Reads now spread across secondaries. This is not sharding. The data is still one copy. Sharding is the Atlas story.`;
  refreshLoad();
});

setInterval(refreshLoad, 1000);

const drillUi = { mongo: { phase: "idle" }, oracle: { phase: "unknown" } };

function paintDrill(body) {
  drillUi.mongo = body.mongo || drillUi.mongo;
  drillUi.oracle = body.oracle || drillUi.oracle;
  const orders = body.orders;
  if (orders && orders.accepted != null) {
    $("orders-accepted").textContent = String(orders.accepted);
    $("orders-synced").textContent = String(orders.synced);
    $("orders-lost").textContent = String(orders.lost);
    document.body.classList.toggle("lost", orders.lost !== 0);
  }
  const mongo = drillUi.mongo;
  if (mongo.phase === "electing" && mongo.startedAt) {
    $("election-timer").classList.remove("idle");
    $("election-timer").textContent = `${((Date.now() - mongo.startedAt) / 1000).toFixed(1)}s`;
    $("election-caption").textContent = `Electing a new primary. ${mongo.stopped || "The old primary"} is stopped.`;
  } else if (mongo.electionMs != null) {
    $("election-timer").classList.remove("idle");
    $("election-timer").textContent = `${(mongo.electionMs / 1000).toFixed(1)}s`;
    $("election-caption").textContent = mongo.newPrimary
      ? `New primary ${mongo.newPrimary}. The app kept serving.`
      : "Election finished.";
  }
  if (mongo.phase === "rejoining") {
    $("election-caption").textContent = `${mongo.stopped} is rejoining the set.`;
  }
  $("mongo-reads").textContent = mongo.phase === "idle"
    ? ""
    : `Customer 360 reads during the election: ${mongo.readsOk || 0} served, ${mongo.readsFailed || 0} failed.`;
  const oracle = drillUi.oracle;
  const shown = document.querySelector("[data-phase][aria-pressed='true']")?.dataset.phase || "live";
  const oracleLabel = {
    up: "Oracle is up.",
    down: shown === "1"
      ? "Maintenance window. A channel still on Oracle cannot reach the database. Flip it to MongoDB and the reads stay up. Purchases pause: there is no outbox yet. At a real cutover, CDC is re-pointed to the new 26ai."
      : "Oracle is down. Customer 360 is still answered from the ODL. Waiting writes are in the outbox.",
    starting: "Oracle is opening.",
    unknown: "Checking Oracle.",
  };
  $("oracle-state").textContent = oracleLabel[oracle.phase] || oracle.phase;
  $("oracle-reads").textContent = (oracle.phase === "down" || oracle.phase === "starting")
    ? `Customer 360 reads while Oracle is away: ${oracle.readsOk || 0} served, ${oracle.readsFailed || 0} failed.`
    : "";
  const customer = body.customer || {};
  $("drill-customer").textContent = customer.ok
    ? `อัง is on screen${customer.name ? `: ${customer.name}` : ""} · ${customer.ms} ms`
    : "อัง's document is not answering this instant.";
}

async function refreshDrill() {
  try {
    paintDrill(await getJson("/api/drills"));
  } catch (error) {
    $("orders-caption").textContent = error.message;
  }
}

async function postDrill(path) {
  const response = await fetch(path, { method: "POST" });
  const body = await response.json();
  if (!response.ok) {
    $("orders-caption").textContent = body.message || "The drill did not run.";
    return;
  }
  paintDrill(body);
}

$("btn-kill-primary").addEventListener("click", () => postDrill("/api/drills/kill-primary"));
$("btn-restore-mongo").addEventListener("click", () => postDrill("/api/drills/restore-mongo"));
$("btn-kill-oracle").addEventListener("click", () => postDrill("/api/drills/kill-oracle"));
$("btn-maintenance").addEventListener("click", () => {
  const shown = document.querySelector("[data-phase][aria-pressed='true']")?.dataset.phase || "live";
  $("maintenance-note").textContent = shown === "1"
    ? "Maintenance window. Leave a channel on Oracle and it cannot reach the database. Flip that channel to MongoDB and home, the bill, the balance, the lines, and search stay up. Purchases pause: there is no outbox yet. At a real cutover, CDC is re-pointed to the new 26ai."
    : "Phase 3 keeps the write. The outbox holds it until Oracle is back. Lost stays at zero.";
  postDrill("/api/drills/kill-oracle");
});
$("btn-restore-oracle").addEventListener("click", () => postDrill("/api/drills/restore-oracle"));

function formatRedo(bytes) {
  if (!Number.isFinite(bytes)) return "—";
  if (Math.abs(bytes) >= 1e6) return `${(bytes / 1e6).toFixed(2)} MB/min`;
  return `${Math.round(bytes / 1000)} KB/min`;
}

function formatImpact(body) {
  if (!body || body.status !== "ready") return body?.message || "Measuring the same load with CDC running, then with CDC paused.";
  const side = (sample) => {
    const cpu = sample?.cpu == null ? "—" : `${sample.cpu}% CPU`;
    const join = sample?.latencyMs == null ? "—" : `${sample.latencyMs} ms`;
    return `${cpu} · redo ${formatRedo(sample?.redoBytesPerMin)} · join ${join}`;
  };
  const diff = body.difference || {};
  return [
    `CDC running: ${side(body.running)}`,
    `CDC paused: ${side(body.paused)}`,
    `Difference, running minus paused: ${diff.cpu} percentage points CPU · redo ${formatRedo(diff.redoBytesPerMin)} · join ${diff.latencyMs} ms`,
  ].join(" ");
}

$("btn-cdc-impact")?.addEventListener("click", async () => {
  const note = $("cdc-impact-body");
  $("btn-cdc-impact").disabled = true;
  note.textContent = "Measuring. CDC stays running for a short window, then pauses, then starts again. Same load both times.";
  try {
    const response = await fetch("/api/cdc/impact", { method: "POST" });
    const body = await response.json();
    note.textContent = response.ok ? formatImpact(body) : (body.message || "The measurement did not finish.");
  } catch (error) {
    note.textContent = error.message;
  } finally {
    $("btn-cdc-impact").disabled = false;
  }
});

setInterval(() => {
  if (drillUi.mongo.phase === "electing" && drillUi.mongo.startedAt) {
    $("election-timer").textContent = `${((Date.now() - drillUi.mongo.startedAt) / 1000).toFixed(1)}s`;
  }
}, 100);
setInterval(refreshDrill, 700);

$("hood-toggle").addEventListener("click", () => {
  const on = document.body.classList.toggle("show-hood");
  $("hood-toggle").setAttribute("aria-pressed", on ? "true" : "false");
  $("hood-toggle").textContent = on ? "Hide the machinery" : "Under the hood";
});

document.querySelectorAll("[data-layout]").forEach((button) => {
  button.addEventListener("click", () => {
    document.body.classList.remove("layout-phone", "layout-ops");
    if (button.dataset.layout === "phone") document.body.classList.add("layout-phone");
    if (button.dataset.layout === "ops") document.body.classList.add("layout-ops");
    for (const other of document.querySelectorAll("[data-layout]")) {
      other.setAttribute("aria-pressed", other === button ? "true" : "false");
    }
  });
});

const agent = { accountId: "CA00000020", signature: "", collapsed: false };

function renderAgent(payload) {
  const care = payload.care || {};
  const card = $("agent-card");
  const bits = [
    ["Name", care.name],
    ["Account", care.accountNo],
    ["Plan", care.plan?.name],
    ["Bill due", care.bill ? `${care.bill.amountThb} THB · ${care.bill.dueDate}` : ""],
    ["Balance", care.balanceThb != null ? `${care.balanceThb} THB` : ""],
    ["Read", `${payload.ms ?? "–"} ms from Customer 360`],
  ];
  card.replaceChildren();
  for (const [label, value] of bits) {
    const row = el("div");
    row.className = "kv";
    row.append(el("span", label), el("strong", value || ""));
    card.append(row);
  }
  for (const line of care.lines || []) {
    card.append(el("p", `${line.msisdn} · ${line.productName} · ${line.status}`));
  }
  for (const order of care.orders || []) {
    const row = el("p", `${order.nameEn} · ${order.status}`);
    row.dataset.order = order.id;
    row.dataset.status = order.status;
    if (order.status === "activating") row.className = "fresh";
    card.append(row);
  }
  if (care.esim) {
    const block = el("section");
    block.className = "fresh";
    block.dataset.tile = "esim";
    block.append(el("h3", care.esim.productName));
    block.append(el("p", `${care.esim.status} · ${care.esim.iccid}`));
    card.append(block);
  }
  $("agent-caption").textContent = `${care.name || "Customer"} · same Customer 360 document as the phone.`;
}

async function refreshAgent() {
  if (!agent.accountId) return;
  try {
    const payload = await getJson(`/api/agent/customer?id=${encodeURIComponent(agent.accountId)}`);
    const signature = JSON.stringify(payload.care);
    if (signature === agent.signature) return;
    agent.signature = signature;
    renderAgent(payload);
  } catch (error) {
    $("agent-caption").textContent = error.message;
  }
}

function chooseAgent(person, { collapse = true } = {}) {
  agent.accountId = person.accountId;
  agent.signature = "";
  agent.collapsed = collapse;
  for (const button of $("agent-results").querySelectorAll("[role='option']")) {
    const on = button.dataset.id === person.accountId;
    button.setAttribute("aria-current", on ? "true" : "false");
    button.setAttribute("aria-selected", on ? "true" : "false");
  }
  $("agent-results").classList.toggle("is-collapsed", Boolean(agent.collapsed));
  const expand = $("agent-expand");
  if (expand) expand.hidden = !agent.collapsed;
  refreshAgent();
}

function renderAgentResults(customers) {
  const node = $("agent-results");
  node.replaceChildren();
  node.setAttribute("role", "listbox");
  node.setAttribute("aria-label", "Search results");
  const people = customers || [];
  people.forEach((person, index) => {
    const button = el("button");
    button.type = "button";
    button.setAttribute("role", "option");
    button.dataset.id = person.accountId;
    button.dataset.index = String(index);
    const selected = person.accountId === agent.accountId;
    button.setAttribute("aria-current", selected ? "true" : "false");
    button.setAttribute("aria-selected", selected ? "true" : "false");
    button.append(el("strong", person.name || person.accountId));
    button.append(el("small", person.accountNo || ""));
    button.addEventListener("click", () => chooseAgent(person));
    node.append(button);
  });
  const expand = el("button", people.length ? `Show all ${people.length} matches` : "");
  expand.type = "button";
  expand.id = "agent-expand";
  expand.hidden = !agent.collapsed || people.length < 2;
  expand.addEventListener("click", () => {
    agent.collapsed = false;
    node.classList.remove("is-collapsed");
    expand.hidden = true;
    node.querySelector("[role='option']")?.focus();
  });
  node.append(expand);
  node.classList.toggle("is-collapsed", Boolean(agent.collapsed) && people.some((person) => person.accountId === agent.accountId));
}

async function agentSearch(query) {
  let result;
  try {
    result = await getJson(`/api/agent/search?q=${encodeURIComponent(query)}`);
  } catch (error) {
    $("agent-source").textContent = error.message;
    renderAgentResults([]);
    return;
  }
  $("agent-source").textContent = result.source === "search"
    ? "MongoDB Search · lucene.thai"
    : result.source === "oracle"
      ? "Oracle · the lifted app's lookup"
      : result.source;
  agent.collapsed = false;
  renderAgentResults(result.customers || []);
}

function moveAgentResult(step) {
  const buttons = [...$("agent-results").querySelectorAll("[role='option']")].filter((button) => button.offsetParent);
  if (!buttons.length) return;
  const current = buttons.indexOf(document.activeElement);
  const next = current === -1 ? (step > 0 ? 0 : buttons.length - 1) : Math.min(buttons.length - 1, Math.max(0, current + step));
  buttons[next].focus();
}

$("agent-form").addEventListener("submit", (event) => {
  event.preventDefault();
  agentSearch($("agent-search").value.trim());
});
$("agent-search").addEventListener("keydown", (event) => {
  if (event.key !== "ArrowDown") return;
  event.preventDefault();
  moveAgentResult(1);
});
$("agent-results").addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown") {
    event.preventDefault();
    moveAgentResult(1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    moveAgentResult(-1);
  }
});

setInterval(refreshAgent, 1000);

showTab("read");
freshId();
loadSamples().then(() => Promise.all([search("อัง"), agentSearch("อัง")])).catch((error) => {
  $("search-source").textContent = error.message;
});
