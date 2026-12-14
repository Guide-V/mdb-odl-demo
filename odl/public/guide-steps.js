// The presenter's path. Edit this file to change the talk track.
// Numbers are read off the screen when the step is showing. Do not put a
// measured figure in a say line.

export const GUIDE_STEPS = [
  {
    id: "morning",
    beat: 0,
    panel: "",
    target: ".bill-peek",
    click: "Open the bill on her phone",
    say: "This is her morning. The plan, the data left, the bill, and her lines are one Customer 360 read.",
  },
  {
    id: "search",
    beat: 0,
    panel: "agent",
    target: "#agent-form button[type='submit']",
    click: "Press Search",
    say: "Search อัง นาคินทร์. This card is the same Customer 360 document as the phone.",
  },
  {
    id: "phase-1",
    beat: 1,
    panel: "arch",
    target: "[data-phase='1']",
    click: "Press Phase 1",
    say: "Phase 1 is the lift on the same JDBC code. CDC fills the ODL beside it, and both channels start on Oracle until you flip one.",
    done: { selector: "[data-phase='1']", attr: "aria-pressed", value: "true" },
  },
  {
    id: "flip-on",
    beat: 1,
    panel: "arch",
    ensurePhase: "1",
    target: "[data-read-channel='mytelco'][data-read-path='mongo']",
    click: "Flip MyTelco to MongoDB",
    say: "Flip MyTelco to MongoDB. The call centre stays on Oracle until you flip that switch too.",
    done: { selector: "[data-read-channel='mytelco'][data-read-path='mongo']", attr: "aria-pressed", value: "true" },
  },
  {
    id: "flip-off",
    beat: 1,
    panel: "arch",
    ensurePhase: "1",
    target: "[data-read-channel='mytelco'][data-read-path='oracle']",
    click: "Flip MyTelco back to Oracle",
    say: "Flip MyTelco back. Oracle is the default read path again, and the other channel never moved.",
    done: { selector: "[data-read-channel='mytelco'][data-read-path='oracle']", attr: "aria-pressed", value: "true" },
  },
  {
    id: "maintenance",
    beat: 1,
    panel: "fail",
    ensurePhase: "1",
    kind: "command",
    command: "./scripts/demo.sh oracle-down",
    target: "#btn-maintenance",
    click: "Run this, or press Oracle maintenance window",
    say: "A channel still on Oracle cannot reach the database. At a real cutover, CDC is re-pointed to the new 26ai.",
    done: { selector: "#oracle-state", includes: "Maintenance window" },
  },
  {
    id: "window-on",
    beat: 1,
    panel: "arch",
    ensurePhase: "1",
    target: "[data-read-channel='mytelco'][data-read-path='mongo']",
    click: "Flip MyTelco to MongoDB",
    say: "That channel stays up: home, the bill, the lines, and Thai search. Purchases pause, because this phase has no outbox yet.",
    done: { selector: "[data-read-channel='mytelco'][data-read-path='mongo']", attr: "aria-pressed", value: "true" },
  },
  {
    id: "restore",
    beat: 1,
    panel: "fail",
    ensurePhase: "1",
    kind: "command",
    command: "./scripts/demo.sh oracle-up",
    target: "#btn-restore-oracle",
    click: "Run this, or press Restore Oracle",
    say: "Bring Oracle back, and flip any channel you moved back to Oracle before you leave phase 1.",
    done: { selector: "#oracle-state", includes: "Oracle is up" },
  },
  {
    id: "cdc",
    beat: 1,
    panel: "peak",
    ensurePhase: "1",
    target: "#btn-cdc-impact",
    click: "Press Measure CDC running and paused",
    say: "Same load, CDC running then paused. Read the CPU, the redo, and the join. The card does not project.",
    live: "#cdc-impact-body",
  },
  {
    id: "spike",
    beat: 1,
    panel: "peak",
    ensurePhase: "1",
    target: "#btn-spike",
    click: "Start the spike",
    say: "Start the spike on Oracle. The big number is Oracle CPU, a share of the cores this container may use, from 0 to 100. Move the spike to the ODL and that share falls. The small p50 figures are the same client's round trip.",
    live: "#capacity-body",
  },
  {
    id: "phase-2",
    beat: 2,
    panel: "arch",
    target: "[data-phase='2']",
    click: "Press Phase 2",
    say: "Phase 2 moves a read path when that channel is ready. The lifted app does not change, and the other legacy apps stay on the nightly file.",
    done: { selector: "[data-phase='2']", attr: "aria-pressed", value: "true" },
  },
  {
    id: "billing",
    beat: 2,
    panel: "arch",
    ensurePhase: "2",
    target: "#legacy-billing",
    click: "Read the billing report",
    say: "The billing report runs the read-only SQL Interface query for อัง. The age is the last CDC batch.",
    live: "#legacy-billing-body",
  },
  {
    id: "kill-primary",
    beat: 2,
    panel: "fail",
    ensurePhase: "2",
    kind: "command",
    command: "make kill-primary",
    target: "#election-timer",
    click: "Run this, or press Kill primary",
    say: "Read the election timer. Lost stays at zero. Oracle does this with RAC or Data Guard. These are three containers.",
    done: { selector: "#election-caption", includes: "New primary" },
    live: "#election-caption",
  },
  {
    id: "phase-3",
    beat: 3,
    panel: "arch",
    target: "[data-phase='3']",
    click: "Press Phase 3",
    say: "Phase 3 writes through MongoDB and the outbox syncs those writes back. Oracle stays the system of record.",
    done: { selector: "[data-phase='3']", attr: "aria-pressed", value: "true" },
  },
  {
    id: "api",
    beat: 3,
    panel: "arch",
    ensurePhase: "3",
    target: "#legacy-case",
    click: "Read the legacy case tool",
    say: "The case tool calls the Customer 360 API with the key. No key returns 401. Lost stays at zero when Oracle returns and the outbox drains.",
    live: "#orders-lost",
  },
  {
    id: "node",
    beat: 3,
    panel: "peak",
    ensurePhase: "3",
    kind: "command",
    command: "make add-node",
    target: "#btn-scale",
    click: "Run this, or press Add a node",
    say: "The fourth member is read-only, with no vote, so the voters stay three and it cannot be elected. This is not sharding.",
    done: { selector: "#scale-note", includes: "Read-only, no vote" },
    live: "#scale-note",
  },
];

// Rects the coach card must leave uncovered, besides the highlighted element.
export const KEY_NUMBERS = [
  "#stat-cpu",
  "#stat-ora-ms",
  "#stat-ora-ops",
  "#stat-odl-ms",
  "#stat-odl-ops",
  "#election-timer",
  "#orders-lost",
  "#capacity-body",
  "#cdc-impact-body",
  "#legacy-billing-body",
  "#phone-promo",
  "#read-paths",
  "#election-caption",
  "#oracle-state",
  "#phone-pane",
];

export function stepSignature(done, read) {
  if (!done) return "";
  const node = read(done.selector);
  if (!node) return "missing";
  if (done.includes) {
    const text = node.text || "";
    return text.includes(done.includes) ? `yes:${text}` : `no:${text}`;
  }
  if (done.attr) return node.attr || "";
  return node.text || "";
}

export function stepDone(done, signature) {
  if (!done) return false;
  if (done.includes) return signature.startsWith("yes:");
  if (done.attr) return signature === done.value;
  return false;
}

function hits(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function pad(rect, gap) {
  return { x: rect.x - gap, y: rect.y - gap, w: rect.w + gap * 2, h: rect.h + gap * 2 };
}

// Pick a spot for the coach card that stays on screen and off the highlight
// and the numbers the room is reading.
export function placeCard({ viewport, target, card, obstacles = [], gap = 12, margin = 16 }) {
  const spots = [
    { x: target.x + target.w + gap, y: target.y },
    { x: target.x - card.w - gap, y: target.y },
    { x: target.x, y: target.y + target.h + gap },
    { x: target.x, y: target.y - card.h - gap },
    { x: margin, y: margin },
    { x: viewport.w - card.w - margin, y: margin },
    { x: margin, y: viewport.h - card.h - margin },
    { x: viewport.w - card.w - margin, y: viewport.h - card.h - margin },
  ];
  const blocked = [target, ...obstacles].filter(Boolean);
  for (const spot of spots) {
    const rect = {
      x: Math.min(Math.max(margin, spot.x), viewport.w - card.w - margin),
      y: Math.min(Math.max(margin, spot.y), viewport.h - card.h - margin),
      w: card.w,
      h: card.h,
    };
    if (rect.x + rect.w > viewport.w - margin || rect.y + rect.h > viewport.h - margin) continue;
    if (blocked.some((box) => hits(rect, pad(box, gap)))) continue;
    return rect;
  }
  for (let y = margin; y <= viewport.h - card.h - margin; y += 24) {
    for (let x = margin; x <= viewport.w - card.w - margin; x += 24) {
      const rect = { x, y, w: card.w, h: card.h };
      if (blocked.some((box) => hits(rect, pad(box, gap)))) continue;
      return rect;
    }
  }
  return null;
}
