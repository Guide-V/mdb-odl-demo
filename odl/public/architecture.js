// Live architecture diagram. The picture is a rendering of /api/architecture.
// Dots are added only while that payload says the path is actually moving.
import { LABELS, MEMBER_SLOTS, NODES, VIEWBOX } from "./diagram-layout.js";

const NS = "http://www.w3.org/2000/svg";

const EDGES = {
  phoneRead: "M 216 54 L 360 60",
  agentRead: "M 216 142 L 360 90",
  read: "M 570 72 L 590 90",
  search: "M 465 124 L 590 270",
  cdc: "M 1020 470 L 1020 300 L 820 283",
  writeback: "M 590 120 L 560 120 L 560 460 L 700 460",
  directPhone: "M 116 90 L 116 400 L 700 450",
  directAgent: "M 216 178 L 250 400 L 700 480",
  migratedWrite: "M 216 326 L 700 500",
  exportFile: "M 780 400 L 106 430",
  ftpHop: "M 196 462 L 212 462",
  legacyHop: "M 368 462 L 384 462",
  sqlHop: "M 384 430 L 131 274",
  dataApiHop: "M 524 422 L 465 124",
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
    viewBox: `0 0 ${VIEWBOX.w} ${VIEWBOX.h}`,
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

  root.append(box("phone", NODES.phone.x, NODES.phone.y, NODES.phone.w, NODES.phone.h, NODES.phone.title, NODES.phone.sub));
  root.append(box("agent", NODES.agent.x, NODES.agent.y, NODES.agent.w, NODES.agent.h, NODES.agent.title, NODES.agent.sub));
  root.append(box("api", NODES.api.x, NODES.api.y, NODES.api.w, NODES.api.h, NODES.api.title, NODES.api.sub));
  root.append(cluster());
  root.append(box("mongot", NODES.mongot.x, NODES.mongot.y, NODES.mongot.w, NODES.mongot.h, NODES.mongot.title, NODES.mongot.sub));
  root.append(box("oracle", NODES.oracle.x, NODES.oracle.y, NODES.oracle.w, NODES.oracle.h, NODES.oracle.title, NODES.oracle.sub));
  root.append(box("migrated", NODES.migrated.x, NODES.migrated.y, NODES.migrated.w, NODES.migrated.h, NODES.migrated.title, NODES.migrated.sub));
  root.append(box("sql", NODES.sql.x, NODES.sql.y, NODES.sql.w, NODES.sql.h, NODES.sql.title, NODES.sql.sub));
  root.append(box("batch", NODES.batch.x, NODES.batch.y, NODES.batch.w, NODES.batch.h, NODES.batch.title, NODES.batch.sub));
  root.append(box("ftp", NODES.ftp.x, NODES.ftp.y, NODES.ftp.w, NODES.ftp.h, NODES.ftp.title, NODES.ftp.sub));
  root.append(box("legacy", NODES.legacy.x, NODES.legacy.y, NODES.legacy.w, NODES.legacy.h, NODES.legacy.title, NODES.legacy.sub));
  root.append(label("", LABELS.phone.x, LABELS.phone.y, "arch-edge-label phone-label"));
  root.append(label("", LABELS.agent.x, LABELS.agent.y, "arch-edge-label agent-label"));
  root.append(label("CDC", LABELS.cdc.x, LABELS.cdc.y, "arch-edge-label cdc-label"));
  root.append(label("Outbox", LABELS.write.x, LABELS.write.y, "arch-edge-label write-label"));
  root.append(label("", LABELS.election.x, LABELS.election.y, "arch-edge-label election-label"));
  root.append(label("", LABELS.lost.x, LABELS.lost.y, "arch-edge-label lost-label"));
  root.append(label("", LABELS.direct.x, LABELS.direct.y, "arch-edge-label direct-label"));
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
  const node = NODES.mongo;
  const group = svg("g", { id: "node-mongo", class: "arch-node cluster", transform: `translate(${node.x} ${node.y})` });
  group.append(svg("rect", { width: String(node.w), height: String(node.h), rx: "14" }));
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
  const slot = MEMBER_SLOTS[member.id];
  if (!slot) return null;
  const group = svg("g", {
    class: `member${member.primary ? " primary" : ""}${member.health === 0 ? " down" : ""}`,
    transform: `translate(${slot.x} ${slot.y})`,
  });
  group.append(svg("rect", { width: String(slot.w), height: String(slot.h), rx: "10" }));
  if (member.readOnly) {
    group.append(label(member.id, 12, 22, "arch-title"));
    group.append(label("read-only, no vote", 12, 42, "arch-sub"));
  } else {
    group.append(label(member.id, 12, 22, "arch-title"));
    const state = member.primary ? "Primary" : memberLabel(member.state);
    group.append(label(state, 12, 42, "arch-sub"));
    const reads = member.reads ? `${member.reads} reads` : "";
    group.append(label(reads, 12, 56, "arch-extra"));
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
  setFlow("ftpHop", show.ftpPath && view.edges.export?.flowing && (view.topology === "1" || view.phase === "1"));
  setFlow("legacyHop", show.ftpPath && view.edges.export?.flowing && (view.topology === "1" || view.phase === "1"));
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
  const cpu = view.oracle.cpu == null ? "" : `${view.oracle.cpu}% CPU`;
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
  const oracleDown = view.oracle.phase === "down" || view.oracle.phase === "starting";
  if (view.topology === "1" && oracleDown) {
    const mine = view.readPaths?.mytelco === "mongo" ? "MongoDB" : "Oracle";
    const desk = view.readPaths?.agent === "mongo" ? "MongoDB" : "Oracle";
    status = `Maintenance window. MyTelco is on ${mine}. The call centre is on ${desk}. A channel left on Oracle cannot reach the database. A channel flipped to MongoDB keeps home, the bill, the balance, the lines, and search. Purchases pause: there is no outbox yet. At a real cutover, CDC is re-pointed to the new 26ai.`;
  } else if (view.oracle.hot && view.topology === "1") status = "Her tap is the Oracle join, until that channel is flipped. The spike is on that same database.";
  else if (view.oracle.hot) status = "Oracle is serving the spike. Her read is on the path this phase draws.";
  else if (show.writeback && oracleDown) status = "Oracle is down. Waiting writes are in the outbox, not lost.";
  else if (!view.load.enabled && view.topology === "3") status = "Lite mode leaves the spike off. The phone and the outbox still run.";
  const caption = document.getElementById("arch-caption");
  if (caption) caption.textContent = [view.caption, status].filter(Boolean).join(" ");
  for (const button of document.querySelectorAll("[data-phase]")) {
    button.setAttribute("aria-pressed", button.dataset.phase === view.phase ? "true" : "false");
  }
  const paths = document.getElementById("read-paths");
  if (paths) {
    paths.hidden = view.phase !== "1";
    for (const button of paths.querySelectorAll("[data-read-channel]")) {
      const selected = view.readPaths?.[button.dataset.readChannel] === button.dataset.readPath;
      button.setAttribute("aria-pressed", selected ? "true" : "false");
    }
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
document.getElementById("read-paths")?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-read-channel]");
  if (!button) return;
  const response = await fetch("/api/architecture/reads", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ channel: button.dataset.readChannel, path: button.dataset.readPath }),
  });
  if (!response.ok) return;
  paint(await response.json());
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
