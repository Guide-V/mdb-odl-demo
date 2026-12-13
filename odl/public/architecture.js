// Live architecture diagram. The picture is a rendering of /api/architecture.
// Dots are added only while that payload says the path is actually moving.

const NS = "http://www.w3.org/2000/svg";

const EDGES = {
  phoneRead: "M 214 70 C 250 70, 270 108, 300 118",
  agentRead: "M 214 178 C 250 178, 270 150, 300 148",
  read: "M 500 128 C 540 128, 555 110, 580 110",
  search: "M 400 180 C 400 250, 500 330, 580 340",
  cdc: "M 490 400 C 700 400, 900 340, 900 270 L 900 250",
  writeback: "M 580 230 L 230 230 L 230 430 L 280 430",
  directPhone: "M 120 112 C 120 280, 160 400, 280 420",
  directAgent: "M 214 190 C 160 280, 180 460, 280 470",
  migratedWrite: "M 204 424 L 280 450",
  exportFile: "M 360 370 L 310 342",
  ftpHop: "M 400 310 L 430 310",
  legacyHop: "M 560 310 L 590 310",
  sqlHop: "M 590 300 C 420 280, 280 270, 234 300",
  dataApiHop: "M 700 278 C 560 200, 480 150, 430 160",
};

function svg(name, attrs = {}) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function label(text, x, y, className) {
  const node = svg("text", { x, y, class: className || "" });
  node.textContent = text;
  return node;
}

function buildSvg() {
  const root = svg("svg", {
    viewBox: "0 0 1040 540",
    role: "img",
    "aria-label": "Live architecture of the operational data layer",
  });
  root.id = "arch-svg";
  const defs = svg("defs");
  defs.append(svg("marker", {
    id: "arch-arrow",
    viewBox: "0 0 10 10",
    refX: "8",
    refY: "5",
    markerWidth: "7",
    markerHeight: "7",
    orient: "auto-start-reverse",
  }));
  defs.firstChild.append(svg("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: "#5e6b65" }));
  root.append(defs);

  for (const [name, d] of Object.entries(EDGES)) {
    const group = svg("g", { "data-edge": name });
    const path = svg("path", {
      id: `edge-${name}`,
      d,
      class: "arch-edge",
      "marker-end": "url(#arch-arrow)",
    });
    group.append(path, svg("g", { "data-dots": `edge-${name}` }));
    root.append(group);
  }

  root.append(box("phone", 24, 28, 190, 84, "MyTelco", "Self-care app"));
  root.append(box("agent", 24, 148, 190, 84, "Call centre", "Same Customer 360"));
  root.append(box("api", 300, 78, 200, 112, "ODL service", "Reads and the outbox"));
  root.append(cluster());
  root.append(box("mongot", 580, 300, 210, 86, "mongot", "lucene.thai"));
  root.append(box("oracle", 280, 370, 270, 130, "Oracle CustomerProfileDB", "System of record"));
  root.append(box("migrated", 24, 390, 176, 72, "Migrated app", "JDBC, unchanged"));
  root.append(box("sql", 24, 248, 210, 72, "SQL Interface", "Enterprise Advanced · read-only"));
  root.append(box("batch", 250, 278, 150, 64, "Batch export", "Oracle job"));
  root.append(box("ftp", 430, 278, 130, 64, "FTP", "Nightly file"));
  root.append(box("legacy", 590, 272, 250, 76, "10–20 legacy apps", "Billing report and the rest"));
  root.append(label("", 214, 58, "arch-edge-label phone-label"));
  root.append(label("", 214, 198, "arch-edge-label agent-label"));
  root.append(label("CDC", 760, 388, "arch-edge-label cdc-label"));
  root.append(label("Outbox", 250, 218, "arch-edge-label write-label"));
  root.append(label("", 620, 292, "arch-edge-label election-label"));
  root.append(label("", 300, 512, "arch-edge-label lost-label"));
  root.append(label("", 126, 250, "arch-edge-label direct-label"));
  return root;
}

function box(id, x, y, w, h, title, sub) {
  const group = svg("g", { id: `node-${id}`, class: "arch-node", transform: `translate(${x} ${y})` });
  group.append(svg("rect", { width: w, height: h, rx: "12" }));
  group.append(label(title, 14, 28, "arch-title"));
  group.append(label(sub, 14, 48, "arch-sub"));
  const extra = label("", 14, 70, "arch-extra");
  extra.setAttribute("data-extra", id);
  group.append(extra);
  return group;
}

function cluster() {
  const group = svg("g", { id: "node-mongo", class: "arch-node cluster", transform: "translate(580 20)" });
  group.append(svg("rect", { width: "436", height: "250", rx: "14" }));
  group.append(label("MongoDB replica set", 16, 28, "arch-title"));
  const members = svg("g", { id: "arch-members" });
  group.append(members);
  return group;
}

function setText(selector, text) {
  const node = document.querySelector(selector);
  if (node && node.textContent !== text) node.textContent = text;
}

function setFlow(name, flowing, extraClass) {
  const path = document.getElementById(`edge-${name}`);
  if (!path) return;
  path.classList.toggle("flowing", Boolean(flowing));
  path.classList.toggle("waiting", extraClass === "waiting");
  path.classList.toggle("lit", extraClass === "lit");
  const dots = document.querySelector(`[data-dots="edge-${name}"]`);
  if (!dots) return;
  if (!flowing) {
    dots.replaceChildren();
    return;
  }
  if (dots.childElementCount > 0) return;
  for (const begin of ["0s", "0.7s"]) {
    const circle = svg("circle", { r: "4.5", class: "arch-dot" });
    const motion = svg("animateMotion", { dur: "1.5s", repeatCount: "indefinite", begin });
    motion.append(svg("mpath", { href: `#edge-${name}` }));
    circle.append(motion);
    dots.append(circle);
  }
}

function memberLabel(state) {
  return {
    SECONDARY: "Secondary",
    DOWN: "Down",
    STARTUP: "Starting",
    STARTUP2: "Starting",
    RECOVERING: "Catching up",
    PRIMARY: "Primary",
  }[state] || state;
}

function cdcLabel(cdc) {
  if (cdc.flowing) return "CDC · just now";
  if (cdc.ageMs == null || cdc.ageMs < 0) return "CDC quiet";
  const seconds = Math.round(cdc.ageMs / 1000);
  if (seconds < 90) return `CDC quiet · ${Math.max(1, seconds)}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `CDC quiet · ${minutes}m`;
  return `CDC quiet · ${Math.round(minutes / 60)}h`;
}

function memberPill(member) {
  const slot = { mongo1: [16, 52], mongo2: [226, 52], mongo3: [16, 140], mongo4: [226, 140] }[member.id];
  if (!slot) return null;
  const group = svg("g", {
    class: `member${member.primary ? " primary" : ""}${member.health === 0 ? " down" : ""}`,
    transform: `translate(${slot[0]} ${slot[1]})`,
  });
  group.append(svg("rect", { width: "190", height: "72", rx: "10" }));
  if (member.readOnly) {
    group.append(label(`${member.id} · Read-only`, 12, 22, "arch-title compact"));
    group.append(label("no vote", 12, 42, "arch-sub"));
    const detail = member.reads ? `${member.reads} reads` : memberLabel(member.state);
    group.append(label(detail, 12, 60, "arch-extra"));
  } else {
    group.append(label(member.id, 12, 24, "arch-title"));
    const state = member.primary ? "Primary" : memberLabel(member.state);
    group.append(label(state, 12, 44, "arch-sub"));
    const reads = member.reads ? `${member.reads} reads` : "";
    group.append(label(reads, 12, 62, "arch-extra"));
  }
  return group;
}

function paint(view) {
  const mount = document.getElementById("arch-mount");
  if (!mount) return;
  if (!mount.querySelector("#arch-svg")) mount.append(buildSvg());

  const show = view.visible || {
    phone: true, agent: true, oracle: true, api: true, mongo: true, mongot: true,
    migrated: false, direct: false, phoneRead: true, agentRead: true, read: true,
    search: true, cdc: true, writeback: true, migratedWrite: false,
  };
  const phone = view.edges.phoneRead;
  const agent = view.edges.agentRead;
  const direct = view.edges.direct || { flowing: false, ms: null };
  setFlow("phoneRead", show.phoneRead && phone.flowing);
  setFlow("agentRead", show.agentRead && agent.flowing);
  setFlow("read", show.read && (phone.flowing || agent.flowing || (view.load.running && view.load.target === "odl")));
  setFlow("search", show.search && view.edges.search.lit, view.edges.search.lit ? "lit" : "");
  setFlow("cdc", show.cdc && view.edges.cdc.flowing);
  setFlow("writeback", false, show.writeback && view.edges.writeback.tone === "waiting" ? "waiting" : "");
  setFlow("directPhone", show.direct && direct.flowing);
  setFlow("directAgent", show.direct && direct.flowing);
  setFlow("migratedWrite", false);
  setFlow("exportFile", show.ftpPath && view.edges.export?.flowing);
  setFlow("ftpHop", show.ftpPath && view.edges.export?.flowing && view.topology === "1");
  setFlow("legacyHop", show.ftpPath && view.edges.export?.flowing && view.topology === "1");
  setFlow("sqlHop", show.sqlPath && view.edges.sql?.flowing);
  setFlow("dataApiHop", show.dataApi && view.edges.dataApi?.flowing);
  for (const [name, on] of [
    ["phoneRead", show.phoneRead], ["agentRead", show.agentRead], ["read", show.read],
    ["search", show.search], ["cdc", show.cdc], ["writeback", show.writeback],
    ["directPhone", show.direct], ["directAgent", show.direct], ["migratedWrite", show.migratedWrite],
    ["exportFile", show.ftpPath], ["ftpHop", show.ftpPath], ["legacyHop", show.ftpPath],
    ["sqlHop", show.sqlPath], ["dataApiHop", show.dataApi],
  ]) {
    document.querySelector(`[data-edge="${name}"]`)?.classList.toggle("is-off", !on);
  }
  for (const [id, on] of [
    ["phone", show.phone], ["agent", show.agent], ["api", show.api], ["mongo", show.mongo],
    ["mongot", show.mongot], ["oracle", show.oracle], ["migrated", show.migrated],
    ["sql", show.sqlNode], ["batch", show.batch], ["ftp", show.ftp], ["legacy", show.legacyApps],
  ]) {
    document.getElementById(`node-${id}`)?.classList.toggle("is-off", !on);
  }

  setText(".phone-label", show.phoneRead && phone.flowing ? (phone.ms == null ? "reading" : `${phone.ms} ms`) : "");
  setText(".agent-label", show.agentRead && agent.flowing ? "reading" : "");
  setText(".direct-label", show.direct && direct.flowing ? (direct.ms == null ? "JDBC" : `${direct.ms} ms · JDBC`) : "");
  document.querySelector(".phone-label")?.classList.toggle("is-off", !show.phoneRead);
  document.querySelector(".agent-label")?.classList.toggle("is-off", !show.agentRead);
  document.querySelector(".direct-label")?.classList.toggle("is-off", !show.direct);
  document.querySelector(".cdc-label")?.classList.toggle("is-off", !show.cdc);
  document.querySelector(".write-label")?.classList.toggle("is-off", !show.writeback);
  document.querySelector(".election-label")?.classList.toggle("is-off", !show.mongo);
  document.querySelector(".lost-label")?.classList.toggle("is-off", !show.writeback);
  const cdc = view.edges.cdc;
  setText(".cdc-label", cdcLabel(cdc));
  const back = view.edges.writeback;
  setText(".write-label", back.tone === "waiting"
    ? `Outbox · ${back.retrying + back.pending} waiting`
    : "Outbox · in sync");

  const oracle = document.getElementById("node-oracle");
  oracle.classList.toggle("hot", view.oracle.hot);
  oracle.classList.toggle("down", view.oracle.phase === "down" || view.oracle.phase === "starting");
  const cpu = view.oracle.cpu == null ? "" : `${Math.round(view.oracle.cpu)}% CPU`;
  const phase = view.oracle.phase === "down"
    ? "Down · still the system of record"
    : (view.oracle.phase === "starting" ? "Opening" : (view.oracle.hot ? "Serving the spike" : "Up"));
  setText("#node-oracle [data-extra]", [phase, cpu].filter(Boolean).join(" · "));
  const ftpAge = view.legacy?.ftp?.ageMs;
  setText("#node-ftp [data-extra]", show.ftp && ftpAge != null ? (ftpAge >= 8 * 3600000 && ftpAge < 36 * 3600000 ? "last night" : `${Math.round(ftpAge / 1000)}s`) : "");
  const sql = view.edges.sql || {};
  setText("#node-sql [data-extra]", show.sqlNode && sql.ms != null ? `${sql.ms} ms · ${sql.ageMs == null ? "live" : `${Math.max(1, Math.round(sql.ageMs / 1000))}s old`}` : "");

  document.getElementById("node-mongot").classList.toggle("lit", show.mongot && view.edges.search.lit);
  setText("#node-mongot [data-extra]", view.edges.search.lit ? "Search in flight" : "");

  const members = document.getElementById("arch-members");
  const signature = JSON.stringify(view.members);
  if (members.dataset.signature !== signature) {
    members.dataset.signature = signature;
    members.replaceChildren(...view.members.map(memberPill).filter(Boolean));
  }

  let election = "";
  if (view.mongo.electing && view.mongo.startedAt) {
    election = `Electing · ${((Date.now() - view.mongo.startedAt) / 1000).toFixed(1)}s`;
  } else if (view.mongo.showElection && view.mongo.electionMs != null) {
    election = `Election ${(view.mongo.electionMs / 1000).toFixed(1)}s · primary ${view.mongo.primary || view.mongo.newPrimary || ""}`;
  } else if (view.mongo.primary) {
    election = `Primary ${view.mongo.primary}`;
  }
  setText(".election-label", election.trim());

  const lost = document.querySelector(".lost-label");
  lost.textContent = `${view.orders.lost} lost`;
  lost.classList.toggle("bad", view.orders.lost !== 0);

  let status = "";
  if (view.oracle.hot && view.topology === "1") status = "Her tap is the Oracle join. The spike is on that same database.";
  else if (view.oracle.hot) status = "Oracle is serving the spike. Her read is on the path this phase draws.";
  else if (show.writeback && view.oracle.phase === "down") status = "Oracle is down. Waiting writes are in the outbox, not lost.";
  else if (!view.load.enabled && view.topology === "3") status = "Lite mode leaves the spike off. The phone and the outbox still run.";
  const caption = document.getElementById("arch-caption");
  if (caption) caption.textContent = [view.caption, status].filter(Boolean).join(" ");
  for (const button of document.querySelectorAll("[data-phase]")) {
    button.setAttribute("aria-pressed", button.dataset.phase === view.phase ? "true" : "false");
  }
}

async function setPhase(phase) {
  const panel = document.getElementById("panel-arch");
  if (panel?.hidden) document.getElementById("tab-arch")?.click();
  const response = await fetch("/api/architecture/phase", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phase }),
  });
  if (!response.ok) return;
  paint(await response.json());
}

async function refreshArchitecture() {
  const panel = document.getElementById("panel-arch");
  if (!panel || panel.hidden) return;
  try {
    const response = await fetch("/api/architecture");
    if (!response.ok) return;
    paint(await response.json());
  } catch {
    // The next poll tries again. The phone on the left is independent.
  }
}

document.getElementById("tab-arch")?.addEventListener("click", () => {
  setTimeout(refreshArchitecture, 0);
});
document.querySelectorAll("[data-phase]").forEach((button) => {
  button.addEventListener("click", () => setPhase(button.dataset.phase));
});
document.addEventListener("keydown", (event) => {
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  const phase = { 1: "1", 2: "2", 3: "3", 0: "live" }[event.key];
  if (!phase) return;
  event.preventDefault();
  setPhase(phase);
});
setInterval(refreshArchitecture, 700);
