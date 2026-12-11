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
    ? "Atlas Search · lucene.thai"
    : "Regex fallback while the search index builds";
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

$("hood-toggle").addEventListener("click", () => {
  const on = document.body.classList.toggle("show-hood");
  $("hood-toggle").setAttribute("aria-pressed", on ? "true" : "false");
  $("hood-toggle").textContent = on ? "Hide the machinery" : "Under the hood";
});

showTab("read");
freshId();
loadSamples().then(() => search("สุภา")).catch((error) => {
  $("search-source").textContent = error.message;
});
