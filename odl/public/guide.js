import { GUIDE_STEPS, KEY_NUMBERS, placeCard, stepDone, stepSignature } from "./guide-steps.js";

const toggle = document.getElementById("guide-toggle");
const ring = document.createElement("div");
ring.className = "guide-ring";
ring.hidden = true;
const card = document.createElement("aside");
card.id = "guide-card";
card.className = "guide-card";
card.hidden = true;
card.setAttribute("role", "dialog");
card.setAttribute("aria-label", "Guide");
card.innerHTML = `
  <p class="guide-count"></p>
  <p class="guide-do"></p>
  <p class="guide-say"></p>
  <p class="guide-live" hidden></p>
  <div class="guide-command" hidden>
    <code></code>
    <button type="button" id="guide-copy">Copy</button>
  </div>
  <div class="guide-nav">
    <button type="button" id="guide-back">Back</button>
    <button type="button" id="guide-next">Next</button>
  </div>
  <p class="guide-keys">Arrows move. Esc hides. R restarts.</p>
`;
document.body.append(ring, card);

let on = false;
let index = 0;
let baseline = "";
let revealing = false;

function step() {
  return GUIDE_STEPS[index];
}

function showPanel(name) {
  if (!name) return;
  for (const button of document.querySelectorAll(".tabs button")) {
    button.setAttribute("aria-selected", button.dataset.tab === name ? "true" : "false");
  }
  for (const panel of document.querySelectorAll(".panel")) {
    panel.hidden = panel.dataset.panel !== name;
  }
}

function readNode(selector) {
  const node = document.querySelector(selector);
  if (!node) return null;
  return { text: node.textContent || "", attr: "" };
}

function readDone(done) {
  if (!done) return "";
  const node = document.querySelector(done.selector);
  if (!node) return stepSignature(done, () => null);
  return stepSignature(done, () => ({
    text: node.textContent || "",
    attr: done.attr ? (node.getAttribute(done.attr) || "") : "",
  }));
}

function setOn(next) {
  on = next;
  document.body.classList.toggle("guide-on", on);
  toggle.setAttribute("aria-pressed", on ? "true" : "false");
  if (!on) {
    ring.hidden = true;
    card.hidden = true;
    return;
  }
  card.hidden = false;
  showStep();
}

function showStep() {
  const current = step();
  baseline = "";
  card.querySelector(".guide-count").textContent = `Step ${index + 1} of ${GUIDE_STEPS.length}`;
  card.querySelector(".guide-do").textContent = current.click;
  card.querySelector(".guide-say").textContent = current.say;
  const command = card.querySelector(".guide-command");
  command.hidden = current.kind !== "command";
  command.querySelector("code").textContent = current.command || "";
  card.querySelector("#guide-back").disabled = index === 0;
  card.querySelector("#guide-next").textContent = index === GUIDE_STEPS.length - 1 ? "Done" : "Next";
  reveal(current);
  baseline = readDone(current.done);
  place();
}

function reveal(current) {
  revealing = true;
  if (current.panel) showPanel(current.panel);
  if (current.ensurePhase) {
    const selected = document.querySelector("[data-phase][aria-pressed='true']");
    if (selected?.dataset.phase !== current.ensurePhase) {
      document.querySelector(`[data-phase="${current.ensurePhase}"]`)?.click();
    }
  }
  // Choosing a phase opens Architecture. Put the step's own panel back.
  if (current.panel) showPanel(current.panel);
  revealing = false;
  const target = document.querySelector(current.target);
  target?.scrollIntoView({ block: "center", inline: "nearest" });
}

function liveLine(current) {
  const slot = card.querySelector(".guide-live");
  if (!current.live) {
    slot.hidden = true;
    return;
  }
  const node = document.querySelector(current.live);
  const text = (node?.textContent || "").replace(/\s+/g, " ").trim();
  const useful = text && text !== "–" && text !== "0" && !text.startsWith("Oracle CPU is a share");
  slot.hidden = !useful;
  slot.textContent = useful ? text : "";
}

function place() {
  if (!on) return;
  const current = step();
  liveLine(current);
  const target = document.querySelector(current.target);
  if (!target || target.getClientRects().length === 0) {
    ring.hidden = true;
    return;
  }
  const box = target.getBoundingClientRect();
  if (box.width < 2 || box.height < 2) {
    ring.hidden = true;
    return;
  }
  ring.hidden = false;
  ring.style.left = `${box.x - 4}px`;
  ring.style.top = `${box.y - 4}px`;
  ring.style.width = `${box.width + 8}px`;
  ring.style.height = `${box.height + 8}px`;
  const cardBox = card.getBoundingClientRect();
  const obstacles = KEY_NUMBERS.map((selector) => document.querySelector(selector))
    .filter((node) => node && node !== target && node.getClientRects().length > 0)
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
    })
    .filter((rect) => rect.w > 2 && rect.h > 2);
  const spot = placeCard({
    viewport: { w: window.innerWidth, h: window.innerHeight },
    target: { x: box.x, y: box.y, w: box.width, h: box.height },
    card: { w: cardBox.width || 320, h: cardBox.height || 180 },
    obstacles,
  });
  if (!spot) return;
  card.style.left = `${spot.x}px`;
  card.style.top = `${spot.y}px`;
  const placed = card.getBoundingClientRect();
  let left = placed.x;
  let top = placed.y;
  if (placed.bottom > window.innerHeight - 16) top = Math.max(16, window.innerHeight - 16 - placed.height);
  if (placed.right > window.innerWidth - 16) left = Math.max(16, window.innerWidth - 16 - placed.width);
  const next = { x: left, y: top, w: placed.width, h: placed.height };
  const targetBox = { x: box.x, y: box.y, w: box.width, h: box.height };
  const overlaps = next.x < targetBox.x + targetBox.w + 12
    && next.x + next.w > targetBox.x - 12
    && next.y < targetBox.y + targetBox.h + 12
    && next.y + next.h > targetBox.y - 12;
  if (!overlaps) {
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }
}

function go(next) {
  index = Math.max(0, Math.min(GUIDE_STEPS.length - 1, next));
  if (on) showStep();
}

function restart() {
  index = 0;
  if (!on) setOn(true);
  else showStep();
}

function watch() {
  if (!on || revealing) return;
  const current = step();
  if (!current.done) return;
  const signature = readDone(current.done);
  if (signature !== baseline && stepDone(current.done, signature)) go(index + 1);
}

toggle.addEventListener("click", () => setOn(!on));

card.addEventListener("click", (event) => {
  const action = event.target.closest("button")?.id;
  if (action === "guide-back") go(index - 1);
  if (action === "guide-next") {
    if (index === GUIDE_STEPS.length - 1) setOn(false);
    else go(index + 1);
  }
  if (action === "guide-copy") {
    const command = step().command || "";
    navigator.clipboard?.writeText(command).then(() => {
      event.target.textContent = "Copied";
      setTimeout(() => {
        event.target.textContent = "Copy";
      }, 1200);
    }).catch(() => {});
  }
});

document.addEventListener("click", (event) => {
  if (!on || revealing || card.contains(event.target)) return;
  const current = step();
  if (current.kind === "command" || current.kind === "manual") return;
  if (event.target.closest(current.target)) go(index + 1);
}, true);

document.addEventListener("keydown", (event) => {
  const tag = document.activeElement?.tagName;
  const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  if (event.key === "g" || event.key === "G") {
    if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    setOn(!on);
    return;
  }
  if (!on || typing) return;
  if (event.key === "Escape") {
    event.preventDefault();
    setOn(false);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    if (index === GUIDE_STEPS.length - 1) setOn(false);
    else go(index + 1);
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    go(index - 1);
  } else if (event.key === "r" || event.key === "R") {
    event.preventDefault();
    restart();
  }
});

window.addEventListener("resize", place);
document.addEventListener("scroll", place, true);
setInterval(() => {
  watch();
  if (on) place();
}, 300);

if (new URLSearchParams(location.search).get("guide") === "1") setOn(true);
