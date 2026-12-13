import assert from "node:assert/strict";
import test from "node:test";
import {
  MEMBER_SLOTS, NODES, SAMPLE_TEXT, VIEWPORTS, cdcEdge, cdcLabelText, gap, intersects, scaled, sceneBoxes, textFits,
} from "../public/diagram-layout.js";

const PHASES = ["live", "1", "2", "3"];

function contains(outer, inner) {
  return inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5
    && inner.x + inner.w <= outer.x + outer.w + 0.5
    && inner.y + inner.h <= outer.y + outer.h + 0.5;
}

function pairs(boxes) {
  const found = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (!intersects(boxes[i], boxes[j])) continue;
      if (contains(boxes[i], boxes[j]) || contains(boxes[j], boxes[i])) continue;
      found.push([boxes[i].id, boxes[j].id]);
    }
  }
  return found;
}

for (const phase of PHASES) {
  for (const hasMongo4 of [false, true]) {
    for (const viewport of VIEWPORTS) {
      test(`phase ${phase} mongo4 ${hasMongo4 ? "present" : "absent"} at ${viewport.w}x${viewport.h} does not overlap`, () => {
        const boxes = sceneBoxes(phase, { hasMongo4 }).map((box) => scaled(box, viewport));
        const hits = pairs(boxes);
        assert.deepEqual(hits, [], hits.map((pair) => pair.join(" ∩ ")).join(", "));
        const nodes = boxes.filter((box) => box.kind === "node");
        for (let i = 0; i < nodes.length; i += 1) {
          for (let j = i + 1; j < nodes.length; j += 1) {
            if (contains(nodes[i], nodes[j]) || contains(nodes[j], nodes[i])) continue;
            const space = gap(nodes[i], nodes[j]) / Math.min(viewport.w / 1200, viewport.h / 640);
            assert.ok(space >= 8, `${nodes[i].id} and ${nodes[j].id} are only ${space.toFixed(1)}px apart`);
          }
        }
      });
    }
  }
}

test("titles and subtitles stay inside their boxes", () => {
  for (const node of Object.values(NODES)) {
    assert.equal(textFits(node, node.title, 15, 28), true, node.title);
    if (node.sub) assert.equal(textFits(node, node.sub, 12, 48), true, node.sub);
  }
});

test("the CDC arrow ends on the replica set, under the primary, and not on mongot", () => {
  const cluster = NODES.mongo;
  const search = NODES.mongot;
  for (const id of ["mongo1", "mongo2", "mongo3", "mongo4"]) {
    const edge = cdcEdge(id);
    const slot = MEMBER_SLOTS[id];
    assert.equal(edge.end.y, cluster.y + cluster.h, id);
    assert.equal(edge.end.x, cluster.x + slot.x + slot.w / 2, id);
    assert.ok(edge.end.x > cluster.x && edge.end.x < cluster.x + cluster.w, id);
    const onSearch = edge.end.x >= search.x && edge.end.x <= search.x + search.w
      && edge.end.y >= search.y && edge.end.y <= search.y + search.h;
    assert.equal(onSearch, false, id);
    assert.ok(!edge.d.endsWith("283"), id);
  }
});

test("the CDC label names the last change and does not cover a box", () => {
  assert.equal(cdcLabelText({ flowing: true, ageMs: 1000 }), "CDC · streaming");
  assert.equal(cdcLabelText({ flowing: false, ageMs: 26 * 60 * 1000 }), "CDC · last change 26m ago");
  assert.equal(cdcLabelText({ down: true, flowing: true, ageMs: 1000 }), "CDC down");
  assert.equal(SAMPLE_TEXT.cdc.startsWith("CDC · last change"), true);
  for (const phase of PHASES) {
    const boxes = sceneBoxes(phase, { hasMongo4: true });
    const label = boxes.find((box) => box.id === "cdc-label");
    assert.ok(label, phase);
    for (const box of boxes) {
      if (box.id === "cdc-label") continue;
      assert.equal(intersects(label, box), false, `${phase}: CDC label overlaps ${box.id}`);
    }
  }
});

test("the longest edge labels stay inside the drawing", () => {
  const boxes = sceneBoxes("3", { hasMongo4: true });
  for (const box of boxes) {
    assert.ok(box.x >= 0 && box.y >= 0, box.id);
    assert.ok(box.x + box.w <= 1200, `${box.id} runs past the right edge`);
    assert.ok(box.y + box.h <= 640, `${box.id} runs past the bottom edge`);
  }
  assert.ok(SAMPLE_TEXT.election.includes("primary"));
});
