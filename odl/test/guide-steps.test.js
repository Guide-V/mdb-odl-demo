import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { GUIDE_STEPS, placeCard, stepDone, stepSignature } from "../public/guide-steps.js";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const phone = readFileSync(new URL("../public/phone.js", import.meta.url), "utf8");

const ORDER = [
  "morning",
  "search",
  "phase-1",
  "campaign",
  "flip-on",
  "flip-off",
  "maintenance",
  "window-on",
  "restore",
  "cdc",
  "phase-2",
  "billing",
  "kill-primary",
  "rejoin",
  "cdc-gap",
  "phase-3",
  "api",
  "node",
  "spread",
  "outage",
  "buy",
  "recover",
  "reconcile",
];

function selectorLives(selector) {
  if (selector === ".bill-peek") return phone.includes("bill-peek");
  if (selector.startsWith("#")) {
    const id = selector.slice(1).split(/[ .:\[]/)[0];
    return html.includes(`id="${id}"`);
  }
  const attrs = [...selector.matchAll(/\[([a-zA-Z0-9-]+)='([^']+)'\]/g)];
  return attrs.length > 0 && attrs.every((part) => html.includes(`${part[1]}="${part[2]}"`));
}

test("the guide steps follow the demo, one beat at a time", () => {
  assert.deepEqual(GUIDE_STEPS.map((step) => step.id), ORDER);
  let beat = 0;
  for (const step of GUIDE_STEPS) {
    assert.ok(step.beat >= beat, step.id);
    beat = step.beat;
    assert.ok(step.click && step.say && step.target, step.id);
  }
  assert.equal(GUIDE_STEPS.filter((step) => step.beat === 1)[0].id, "phase-1");
  assert.equal(GUIDE_STEPS.filter((step) => step.beat === 2)[0].id, "phase-2");
  assert.equal(GUIDE_STEPS.filter((step) => step.beat === 3)[0].id, "phase-3");
});

test("every step target is in the DOM for the phase that step belongs to", () => {
  for (const step of GUIDE_STEPS) {
    assert.equal(selectorLives(step.target), true, step.id);
    if (step.beat === 1 && step.id !== "phase-1") assert.equal(step.ensurePhase, "1", step.id);
    if (step.id === "billing" || step.id === "kill-primary") assert.equal(step.ensurePhase, "2");
    if (step.id === "api" || step.id === "node") assert.equal(step.ensurePhase, "3");
  }
  for (const step of GUIDE_STEPS.filter((item) => item.kind === "command")) {
    assert.match(step.command, /^(make |\.\/scripts\/demo\.sh )/);
    assert.ok(step.done?.includes, step.id);
  }
});

test("the talk track stays fair and does not invent a figure", () => {
  const spoken = GUIDE_STEPS.map((step) => `${step.click} ${step.say} ${step.command || ""}`).join("\n");
  assert.equal(/true cache|vector search|mongodb-compatible|lost stays at zero/i.test(spoken), false);
  assert.match(GUIDE_STEPS.find((step) => step.id === "campaign").say, /legacy p95/);
  assert.match(GUIDE_STEPS.find((step) => step.id === "node").say, /read-only, with no vote/);
  assert.match(GUIDE_STEPS.find((step) => step.id === "cdc").say, /0 to 100/);
  assert.equal(/\b\d+(\.\d+)?\s*(ms|%|points)\b/.test(spoken), false);
});

test("a quiet command step waits for the screen to change", () => {
  const done = { selector: "#oracle-state", includes: "Maintenance window" };
  const before = stepSignature(done, () => ({ text: "Oracle is up." }));
  const after = stepSignature(done, () => ({ text: "Maintenance window. A channel still on Oracle cannot reach the database." }));
  assert.equal(stepDone(done, before), false);
  assert.equal(stepDone(done, after), true);
  assert.notEqual(before, after);
});

test("the coach card stays off the highlight and the numbers", () => {
  const viewport = { w: 1440, h: 900 };
  const target = { x: 80, y: 500, w: 160, h: 48 };
  const numbers = { x: 900, y: 200, w: 280, h: 80 };
  const spot = placeCard({
    viewport,
    target,
    card: { w: 320, h: 180 },
    obstacles: [numbers],
  });
  assert.ok(spot);
  const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  assert.equal(overlaps(spot, target), false);
  assert.equal(overlaps(spot, numbers), false);
  assert.ok(spot.x >= 16 && spot.y >= 16);
  assert.ok(spot.x + spot.w <= viewport.w - 16);
});
