// Positions for the architecture drawing. The layout test uses the same
// numbers the SVG is built from, so a box that overlaps fails before the demo.

export const VIEWBOX = { w: 1200, h: 640 };

export const NODES = {
  phone: { x: 16, y: 18, w: 200, h: 72, title: "MyTelco", sub: "Self-care app" },
  agent: { x: 16, y: 106, w: 200, h: 72, title: "Call centre", sub: "Same Customer 360" },
  sql: { x: 16, y: 196, w: 280, h: 78, title: "SQL Interface", sub: "Enterprise Advanced · read-only" },
  migrated: { x: 16, y: 292, w: 200, h: 68, title: "Migrated app", sub: "JDBC, unchanged" },
  api: { x: 360, y: 20, w: 210, h: 104, title: "ODL service", sub: "Customer 360" },
  batch: { x: 16, y: 430, w: 180, h: 64, title: "Batch export", sub: "Oracle job" },
  ftp: { x: 212, y: 430, w: 156, h: 64, title: "FTP", sub: "Nightly file" },
  legacy: { x: 384, y: 422, w: 280, h: 80, title: "10–20 legacy apps", sub: "Billing report and the rest" },
  oracle: { x: 700, y: 400, w: 320, h: 140, title: "Oracle CustomerProfileDB", sub: "System of record" },
  mongo: { x: 590, y: 16, w: 590, h: 214, title: "MongoDB replica set", sub: "" },
  mongot: { x: 590, y: 246, w: 230, h: 74, title: "mongot", sub: "lucene.thai" },
};

export const MEMBER_SLOTS = {
  mongo1: { x: 16, y: 42, w: 270, h: 58 },
  mongo2: { x: 302, y: 42, w: 270, h: 58 },
  mongo3: { x: 16, y: 110, w: 270, h: 58 },
  mongo4: { x: 302, y: 110, w: 270, h: 58 },
};

// Text y is the baseline. Width is a conservative estimate for Noto Sans.
export function textBox(x, y, text, fontSize) {
  const value = String(text || "");
  const width = Math.ceil(value.length * fontSize * 0.62);
  return { x, y: y - fontSize, w: Math.max(width, 1), h: fontSize + 3 };
}

export const LABELS = {
  phone: { x: 230, y: 48, size: 13 },
  agent: { x: 230, y: 158, size: 13 },
  direct: { x: 16, y: 386, size: 13 },
  cdc: { x: 868, y: 268, size: 13 },
  write: { x: 700, y: 376, size: 13 },
  election: { x: 606, y: 214, size: 13 },
  lost: { x: 1040, y: 470, size: 16 },
};

const VISIBLE = {
  1: {
    phone: true, agent: true, oracle: true, api: true, mongo: true, mongot: true,
    migrated: true, sql: false, batch: true, ftp: true, legacy: true,
    phoneLabel: true, agentLabel: true, directLabel: true, cdcLabel: true,
    writeLabel: false, electionLabel: true, lostLabel: false,
  },
  2: {
    phone: true, agent: true, oracle: true, api: true, mongo: true, mongot: true,
    migrated: true, sql: true, batch: true, ftp: true, legacy: true,
    phoneLabel: true, agentLabel: true, directLabel: false, cdcLabel: true,
    writeLabel: false, electionLabel: true, lostLabel: false,
  },
  3: {
    phone: true, agent: true, oracle: true, api: true, mongo: true, mongot: true,
    migrated: false, sql: true, batch: true, ftp: true, legacy: true,
    phoneLabel: true, agentLabel: true, directLabel: false, cdcLabel: true,
    writeLabel: true, electionLabel: true, lostLabel: true,
  },
};

export function visibilityFor(phase) {
  const key = phase === "live" ? "3" : String(phase);
  return VISIBLE[key] || VISIBLE["3"];
}

export const SAMPLE_TEXT = {
  phone: "132 ms",
  agent: "reading",
  direct: "132 ms · node-oracledb",
  cdc: "CDC · last change 88m ago",
  write: "Outbox · 12 waiting",
  election: "Election 4.1s · primary mongo3",
  lost: "0 lost",
};

// CDC lands on the bottom edge of the replica set, under whichever member is primary.
// The rise stays to the right of mongot, then crosses the gap under the cluster.
export function cdcEdge(primaryId = "mongo1") {
  const cluster = NODES.mongo;
  const slot = MEMBER_SLOTS[primaryId] || MEMBER_SLOTS.mongo1;
  const end = {
    x: cluster.x + slot.x + slot.w / 2,
    y: cluster.y + cluster.h,
  };
  const oracle = NODES.oracle;
  const clearOfSearch = NODES.mongot.x + NODES.mongot.w + 36;
  const riseX = Math.min(oracle.x + oracle.w - 24, Math.max(clearOfSearch, end.x));
  const gapY = cluster.y + cluster.h + 8;
  return {
    d: `M ${riseX} ${oracle.y} L ${riseX} ${gapY} L ${end.x} ${gapY} L ${end.x} ${end.y}`,
    end,
    label: LABELS.cdc,
  };
}

export function cdcLabelText({ flowing = false, ageMs = null, down = false } = {}) {
  if (down) return "CDC down";
  if (flowing) return "CDC · streaming";
  if (!Number.isFinite(ageMs) || ageMs < 0) return "CDC · waiting";
  const seconds = Math.max(0, Math.round(ageMs / 1000));
  if (seconds < 90) return `CDC · last change ${Math.max(1, seconds)}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `CDC · last change ${minutes}m ago`;
  return `CDC · last change ${Math.round(minutes / 60)}h ago`;
}

export function sceneBoxes(phase, { hasMongo4 = false, texts = SAMPLE_TEXT } = {}) {
  const show = visibilityFor(phase);
  const boxes = [];
  for (const [id, node] of Object.entries(NODES)) {
    if (!show[id]) continue;
    boxes.push({ id, kind: "node", ...node });
  }
  const cluster = NODES.mongo;
  if (show.mongo) {
    for (const id of ["mongo1", "mongo2", "mongo3", ...(hasMongo4 ? ["mongo4"] : [])]) {
      const slot = MEMBER_SLOTS[id];
      boxes.push({
        id,
        kind: "node",
        x: cluster.x + slot.x,
        y: cluster.y + slot.y,
        w: slot.w,
        h: slot.h,
      });
    }
  }
  for (const key of ["phone", "agent", "direct", "cdc", "write", "election", "lost"]) {
    const flag = `${key}Label`;
    if (!show[flag]) continue;
    const spot = LABELS[key];
    boxes.push({ id: `${key}-label`, kind: "label", ...textBox(spot.x, spot.y, texts[key], spot.size) });
  }
  return boxes;
}

export function intersects(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function gap(a, b) {
  const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
  const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
  if (dx === 0 && dy === 0) return 0;
  if (dx === 0) return dy;
  if (dy === 0) return dx;
  return Math.hypot(dx, dy);
}

export function textFits(node, text, fontSize, baseline) {
  const box = textBox(node.x + 14, node.y + baseline, text, fontSize);
  return box.x + box.w <= node.x + node.w - 10 && box.y >= node.y + 4;
}

export const VIEWPORTS = [
  { w: 1280, h: 800 },
  { w: 1440, h: 900 },
];

export function scaled(box, viewport) {
  const scale = Math.min(viewport.w / VIEWBOX.w, viewport.h / VIEWBOX.h);
  return {
    ...box,
    x: box.x * scale,
    y: box.y * scale,
    w: box.w * scale,
    h: box.h * scale,
  };
}
