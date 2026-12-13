// อัง's self-care app. Every home read is her Customer 360 document.
// Purchases go to the outbox. The screen never replaces itself with an error.

const PERSONA = "CA00000020";

const copy = {
  th: {
    brand: "MyTelco",
    tag: "ดูแลเบอร์ของคุณ",
    hello: (name) => `สวัสดี ${name.split(" ")[0] || ""}`,
    nav: { home: "หน้าแรก", bill: "บิล", addons: "เสริม", topup: "เติมเงิน", search: "ค้นหา" },
    plan: "แพ็กเกจหลัก",
    perMonth: "/ เดือน",
    data: "เน็ตคงเหลือ",
    voice: "โทรคงเหลือ",
    unlimited: "ไฟเบอร์บ้าน",
    billDue: "ยอดที่ต้องชำระ",
    due: "ครบกำหนด",
    lines: "เบอร์ของฉัน",
    promoCta: "กดรับโปร",
    promoAgain: "กดรับอีกครั้ง",
    promoGot: "รับโปรแล้ว",
    latency: "เวลาที่ได้คำตอบ",
    buy: "ซื้อ",
    bought: "ซื้อแล้ว",
    activating: "กำลังเปิดใช้",
    active: "ใช้งานแล้ว",
    retry: "กำลังเชื่อมต่อใหม่",
    unreachable: "ติดต่อฐานข้อมูลไม่ได้",
    paused: "การซื้อหยุดไว้ก่อน เฟสนี้ยังไม่มี outbox",
    later: "การซื้อนี้ยังไม่อยู่ในช่วงลิฟต์ outbox มาในเฟส 2",
    balance: "เงินคงเหลือ",
    topupHint: "เติมแล้วใช้ได้ทันที ระบบจะซิงก์กลับไปที่บิล",
    searchPh: "ค้นหาแพ็กเกจหรือบริการเสริม",
    searchBtn: "ค้นหา",
    searchHint: "ค้นจากแคตตาล็อก · lucene.thai",
    searchEmpty: "พิมพ์คำว่า แพ็กเกจ, อีซิม หรือ เติมเงิน",
    searchNone: "ไม่พบรายการ",
    esimNew: "เพิ่มให้แล้ว โดยไม่ต้องอัปเดตแอป",
    orders: "รายการของฉัน",
    cycle: "รอบบิล",
    pay: "วิธีชำระ",
    ba: "บัญชีบิล",
    account: "เลขที่บัญชี",
    primary: "สายหลัก",
    status: { Active: "ใช้งานอยู่", "Suspend - Debt": "ระงับชั่วคราว", Inactive: "ไม่ใช้งาน" },
    kind: { plan: "แพ็กเกจ", addon: "บริการเสริม", topup: "เติมเงิน", promo: "โปรโมชัน" },
    minutes: "นาที",
  },
  en: {
    brand: "MyTelco",
    tag: "Your lines, in one place",
    hello: (name) => `Hello ${name.split(" ")[0] || ""}`,
    nav: { home: "Home", bill: "Bill", addons: "Add-ons", topup: "Top up", search: "Search" },
    plan: "Main plan",
    perMonth: "/ month",
    data: "Data left",
    voice: "Voice left",
    unlimited: "Home fibre",
    billDue: "Amount due",
    due: "Due",
    lines: "My lines",
    promoCta: "Claim promo",
    promoAgain: "Claim again",
    promoGot: "Promo claimed",
    latency: "Time to an answer",
    buy: "Buy",
    bought: "Bought",
    activating: "Activating",
    active: "Active",
    retry: "Trying again",
    unreachable: "Can't reach the database",
    paused: "Purchases pause. This phase has no outbox yet.",
    later: "Lift-only does not take this purchase. The outbox arrives in phase 2.",
    balance: "Balance",
    topupHint: "The balance updates here. Oracle catches up from the outbox.",
    searchPh: "Find a plan or add-on",
    searchBtn: "Search",
    searchHint: "Catalog search · lucene.thai",
    searchEmpty: "Try แพ็กเกจ, อีซิม, or เติมเงิน",
    searchNone: "Nothing matched",
    esimNew: "Added with no app release",
    orders: "My orders",
    cycle: "Bill cycle",
    pay: "Payment",
    ba: "Billing account",
    account: "Account",
    primary: "Main line",
    status: { Active: "Active", "Suspend - Debt": "Suspended", Inactive: "Inactive" },
    kind: { plan: "Plan", addon: "Add-on", topup: "Top up", promo: "Promo" },
    minutes: "min",
  },
};

const phone = {
  lang: "th",
  screen: "home",
  home: null,
  catalog: [],
  results: null,
  query: "",
  promo: null,
  retry: false,
  notice: "",
  holdUntil: 0,
  inflight: false,
  signature: "",
  scroll: 0,
};

const screenRoot = document.getElementById("phone-screen");

function t() {
  return copy[phone.lang];
}

function dom(tag, text, classNames) {
  const node = document.createElement(tag);
  if (classNames) node.setAttribute("class", classNames);
  if (text != null) node.textContent = text;
  return node;
}

function money(amount) {
  return new Intl.NumberFormat(phone.lang === "th" ? "th-TH" : "en-GB", {
    style: "currency",
    currency: "THB",
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

function quota(mb) {
  if (!mb) return t().unlimited;
  const gb = mb / 1024;
  return `${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB`;
}

function dueLabdom(iso) {
  return new Intl.DateTimeFormat(phone.lang === "th" ? "th-TH" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

function itemName(item) {
  return phone.lang === "th" ? item.nameTh : item.nameEn;
}

function itemBlurb(item) {
  return phone.lang === "th" ? item.blurbTh : item.blurbEn;
}

function orderFor(sku) {
  return (phone.home?.care?.orders || []).find((order) => order.sku === sku) || null;
}

function statusLabdom(status) {
  return t().status[status] || status || "";
}

function meter(usedLabel, left, total) {
  const wrap = dom("div", null, "meter-block");
  const row = dom("div", null, "meter-row");
  row.append(dom("span", usedLabel), dom("strong", total ? quota(left) : left));
  const track = dom("div", null, "meter");
  const fill = dom("div", null, "meter-fill");
  const pct = total ? Math.max(6, Math.min(100, Math.round((left / total) * 100))) : 100;
  fill.style.width = `${pct}%`;
  track.append(fill);
  wrap.append(row, track);
  return wrap;
}

function chip(status) {
  const node = dom("span", status === "active" ? t().active : t().activating, `chip ${status}`);
  node.dataset.status = status;
  return node;
}

function renderChrome() {
  const text = t();
  const name = phone.home?.care?.name || "อัง นาคินทร์";
  screenRoot.querySelector("[data-hello]").textContent = text.hello(name);
  screenRoot.querySelector("[data-tag]").textContent = text.tag;
  screenRoot.querySelector("[data-brand]").textContent = text.brand;
  const retry = screenRoot.querySelector("[data-retry]");
  retry.hidden = !phone.retry;
  retry.textContent = text[phone.notice] || text.retry;
  screenRoot.classList.toggle("is-unreachable", phone.notice === "unreachable" && phone.retry);
  for (const button of screenRoot.querySelectorAll("[data-lang]")) {
    button.setAttribute("aria-pressed", button.dataset.lang === phone.lang ? "true" : "false");
  }
  for (const button of screenRoot.querySelectorAll("[data-screen]")) {
    const on = button.dataset.screen === phone.screen;
    button.setAttribute("aria-current", on ? "page" : "false");
    const label = button.querySelector("span");
    if (label) label.textContent = text.nav[button.dataset.screen];
  }
  const clock = screenRoot.querySelector("[data-clock]");
  if (clock) {
    clock.textContent = new Intl.DateTimeFormat(phone.lang === "th" ? "th-TH" : "en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());
  }
}

function promoBanner() {
  const text = t();
  const banner = dom("section", null, "promo");
  const offer = phone.promo?.offer;
  banner.append(dom("p", offer ? (phone.lang === "th" ? offer.nameTh : offer.nameEn) : text.kind.promo, "promo-kicker"));
  banner.append(dom("h2", offer ? (phone.lang === "th" ? offer.blurbTh : offer.blurbEn) : "โปรคืนนี้ · เน็ตเพิ่ม 10GB"));
  if (phone.promo) {
    const latency = dom("p", null, "latency");
    latency.append(dom("strong", `${phone.promo.clientMs} ms`));
    latency.append(dom("span", text.latency));
    banner.append(latency);
  }
  const button = dom("button", phone.promo ? text.promoAgain : text.promoCta);
  button.type = "button";
  button.id = "phone-promo";
  button.addEventListener("click", claimPromo);
  banner.append(button);
  return banner;
}

function lineCard(line, primary) {
  const card = dom("article", null, "line-card");
  const top = dom("div", null, "line-top");
  top.append(dom("strong", line.msisdn));
  top.append(dom("span", statusLabdom(line.status), `line-status ${line.status === "Active" ? "ok" : "hold"}`));
  card.append(top);
  card.append(dom("p", `${line.productName}${primary ? ` · ${t().primary}` : ""}`, "muted"));
  return card;
}

function esimTile() {
  const esim = phone.home?.care?.esim;
  if (!esim) return null;
  const tile = dom("article", null, "tile fresh-tile");
  tile.dataset.tile = "esim";
  tile.append(dom("span", phone.lang === "th" ? "ใหม่" : "New", "ribbon"));
  tile.append(dom("h3", esim.productName));
  tile.append(dom("p", `${esim.status} · ${esim.iccid}`, "muted"));
  tile.append(dom("p", t().esimNew, "tile-note"));
  return tile;
}

function orderTiles() {
  const wrap = dom("div", null, "stack-tight");
  for (const order of phone.home?.care?.orders || []) {
    const tile = dom("article", null, "tile");
    tile.dataset.order = order.id;
    const row = dom("div", null, "line-top");
    row.append(dom("h3", itemName(order)));
    row.append(chip(order.status));
    tile.append(row);
    tile.append(dom("p", money(order.priceThb), "muted"));
    wrap.append(tile);
  }
  return wrap;
}

function renderHome(body) {
  const text = t();
  const care = phone.home.care;
  body.append(promoBanner());
  const plan = dom("article", null, "plan-card");
  plan.append(dom("p", text.plan, "kicker"));
  plan.append(dom("h2", care.plan.name));
  plan.append(dom("p", `${money(care.plan.priceThb)} ${text.perMonth}`, "muted"));
  if (care.data.totalMb) body.append(plan, meter(text.data, care.data.remainingMb, care.data.totalMb));
  else body.append(plan);
  if (care.voice.totalMin) {
    const voice = meter(text.voice, care.voice.remainingMin, care.voice.totalMin);
    voice.querySelector("strong").textContent = `${care.voice.remainingMin} ${text.minutes}`;
    body.append(voice);
  }
  const bill = dom("button", null, "bill-peek");
  bill.type = "button";
  bill.append(dom("span", text.billDue), dom("strong", money(care.bill.amountThb)), dom("small", `${text.due} ${dueLabdom(care.bill.dueDate)}`));
  bill.addEventListener("click", () => showScreen("bill"));
  body.append(bill);
  body.append(dom("h3", text.lines, "section-title"));
  care.lines.forEach((line, index) => body.append(lineCard(line, index === 0)));
  const esim = esimTile();
  if (esim) body.append(esim);
  if ((care.orders || []).length) {
    body.append(dom("h3", text.orders, "section-title"));
    body.append(orderTiles());
  }
}

function renderBill(body) {
  const text = t();
  const bill = phone.home.care.bill;
  const card = dom("article", null, "plan-card");
  card.append(dom("p", text.billDue, "kicker"));
  card.append(dom("h2", money(bill.amountThb), "bill-amount"));
  card.append(dom("p", `${text.due} ${dueLabdom(bill.dueDate)}`));
  body.append(card);
  for (const [label, value] of [
    [text.cycle, bill.cycle],
    [text.pay, bill.paymentMethod],
    [text.ba, bill.billingAccountNo],
    [text.account, phone.home.care.accountNo],
    [text.plan, phone.home.care.plan.name],
  ]) {
    const row = dom("div", null, "bill-row");
    row.append(dom("span", label), dom("strong", value || "–"));
    body.append(row);
  }
}

function productButton(item) {
  const order = orderFor(item.sku);
  const card = dom("article", null, "tile");
  card.append(dom("p", t().kind[item.kind] || item.kind, "kicker"));
  const row = dom("div", null, "line-top");
  row.append(dom("h3", itemName(item)));
  if (order) row.append(chip(order.status));
  card.append(row);
  if (itemBlurb(item)) card.append(dom("p", itemBlurb(item), "muted"));
  card.append(dom("p", money(item.priceThb), "price"));
    if (item.kind === "addon" || item.kind === "topup") {
    const button = dom("button", order ? (order.status === "active" ? t().bought : t().activating) : t().buy);
    button.type = "button";
    button.dataset.sku = item.sku;
    if (item.sku === "addon-esim") button.id = "phone-buy-esim";
    button.disabled = Boolean(order);
    button.addEventListener("click", () => buy(item.sku, button));
    card.append(button);
  }
  return card;
}

function renderAddons(body) {
  const esim = esimTile();
  if (esim) body.append(esim);
  const addons = phone.catalog.filter((item) => item.kind === "addon");
  for (const item of addons) body.append(productButton(item));
  const bought = (phone.home?.care?.orders || []).filter((order) => order.kind === "addon");
  if (bought.length) {
    body.append(dom("h3", t().orders, "section-title"));
    body.append(orderTiles());
  }
}

function renderTopup(body) {
  const text = t();
  const card = dom("article", null, "plan-card");
  card.append(dom("p", text.balance, "kicker"));
  card.append(dom("h2", money(phone.home.care.balanceThb), "bill-amount"));
  card.dataset.balance = String(phone.home.care.balanceThb);
  body.append(card);
  body.append(dom("p", text.topupHint, "muted"));
  const row = dom("div", null, "topup-row");
  for (const item of phone.catalog.filter((entry) => entry.kind === "topup")) {
    row.append(productButton(item));
  }
  body.append(row);
}

function renderSearch(body) {
  const text = t();
  const form = document.createElement("form");
  form.id = "phone-search-form";
  form.className = "search-form";
  const input = document.createElement("input");
  input.id = "phone-search";
  input.value = phone.query;
  input.placeholder = text.searchPh;
  input.autocomplete = "off";
  const button = dom("button", text.searchBtn);
  button.type = "submit";
  form.append(input, button);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    phone.query = input.value.trim();
    runSearch(phone.query);
  });
  body.append(form);
  body.append(dom("p", text.searchHint, "muted"));
  if (!phone.results) {
    body.append(dom("p", text.searchEmpty, "muted"));
    return;
  }
  if (!phone.results.length) {
    body.append(dom("p", text.searchNone, "muted"));
    return;
  }
  for (const item of phone.results) body.append(productButton(item));
}

function renderScreen(keepScroll = true) {
  const scroller = screenRoot.querySelector("[data-scroll]");
  if (keepScroll && scroller) phone.scroll = scroller.scrollTop;
  const body = dom("div", null, "app-body");
  body.dataset.scroll = "1";
  if (!phone.home) {
    body.append(dom("p", t().retry, "muted"));
  } else if (phone.screen === "home") renderHome(body);
  else if (phone.screen === "bill") renderBill(body);
  else if (phone.screen === "addons") renderAddons(body);
  else if (phone.screen === "topup") renderTopup(body);
  else renderSearch(body);
  const existing = screenRoot.querySelector("[data-scroll]");
  existing.replaceWith(body);
  body.scrollTop = phone.scroll;
  renderChrome();
}

function showScreen(name) {
  phone.screen = name;
  phone.scroll = 0;
  renderScreen(false);
}

function shell() {
  screenRoot.replaceChildren();
  const app = dom("div", null, "mytelco");
  const bar = dom("div", null, "status-bar");
  bar.append(dom("span", "", "clock"));
  bar.lastChild.dataset.clock = "1";
  bar.append(dom("span", "", "island"));
  bar.append(dom("span", "5G", "sig"));
  const head = dom("header", null, "mytelco-head");
  const brand = dom("div", null, "mytelco-brand");
  brand.append(dom("span", "MyTelco", "mark"));
  brand.lastChild.dataset.brand = "1";
  const titles = dom("div");
  titles.append(dom("strong", "", "hello"));
  titles.lastChild.dataset.hello = "1";
  titles.append(dom("small", "", "tag"));
  titles.lastChild.dataset.tag = "1";
  brand.append(titles);
  const langs = dom("div", null, "langs");
  for (const code of ["th", "en"]) {
    const button = dom("button", code.toUpperCase());
    button.type = "button";
    button.dataset.lang = code;
    button.addEventListener("click", () => {
      phone.lang = code;
      renderScreen();
    });
    langs.append(button);
  }
  head.append(brand, langs);
  const retry = dom("p", "", "retry");
  retry.dataset.retry = "1";
  retry.hidden = true;
  retry.setAttribute("role", "status");
  const nav = dom("nav", null, "app-nav");
  for (const name of ["home", "bill", "addons", "topup", "search"]) {
    const button = dom("button");
    button.type = "button";
    button.dataset.screen = name;
    button.append(dom("span", copy.th.nav[name]));
    button.addEventListener("click", () => showScreen(name));
    nav.append(button);
  }
  const body = dom("div", null, "app-body");
  body.dataset.scroll = "1";
  app.append(bar, head, retry, body, nav);
  screenRoot.append(app);
  renderScreen();
}

let refreshGen = 0;

function noteFrom(body, status) {
  if (body?.code === "unreachable" || status === 503) return "unreachable";
  if (body?.code === "paused") return "paused";
  if (body?.code === "later") return "later";
  return "retry";
}

function showNotice(kind) {
  phone.retry = true;
  phone.notice = kind;
  if (kind === "paused" || kind === "later") phone.holdUntil = Date.now() + 12000;
}

function clearNotice() {
  if ((phone.notice === "paused" || phone.notice === "later") && Date.now() < phone.holdUntil) return;
  phone.retry = false;
  phone.notice = "";
}

async function refresh() {
  const gen = ++refreshGen;
  if (phone.inflight) return;
  phone.inflight = true;
  const slow = setTimeout(() => {
    if (gen !== refreshGen) return;
    phone.retry = true;
    if (screenRoot.querySelector("[data-retry]")) renderChrome();
  }, 700);
  let follow = false;
  try {
    const started = performance.now();
    const response = await fetch(`/api/app/home?id=${PERSONA}`);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (gen === refreshGen) showNotice(noteFrom(body, response.status));
      if (screenRoot.querySelector("[data-retry]")) renderChrome();
      return;
    }
    reportPhone(Math.max(1, Math.round(performance.now() - started)));
    if (gen !== refreshGen) {
      follow = true;
      return;
    }
    const signature = JSON.stringify(body.care);
    const changed = signature !== phone.signature;
    phone.home = body;
    phone.signature = signature;
    clearNotice();
    if (changed || !screenRoot.querySelector("[data-scroll]")) renderScreen();
    else renderChrome();
  } catch {
    if (gen === refreshGen) {
      phone.retry = true;
      if (screenRoot.querySelector("[data-retry]")) renderChrome();
    } else {
      follow = true;
    }
  } finally {
    clearTimeout(slow);
    if (gen !== refreshGen) follow = true;
    phone.inflight = false;
    if (follow) refresh();
  }
}

async function loadCatalog() {
  try {
    const response = await fetch("/api/app/catalog");
    if (!response.ok) return;
    const body = await response.json();
    const next = JSON.stringify(body.items || []);
    if (next === JSON.stringify(phone.catalog)) return;
    phone.catalog = body.items || [];
    if (phone.screen === "addons" || phone.screen === "topup") renderScreen();
  } catch {
    // The home screen still renders from Customer 360.
  }
}

function reportPhone(ms) {
  const body = JSON.stringify({ ms });
  fetch("/api/app/seen", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  }).catch(() => {});
}

async function claimPromo() {
  const button = document.getElementById("phone-promo");
  if (button) button.disabled = true;
  const started = performance.now();
  try {
    const response = await fetch("/api/app/promo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accountId: PERSONA }),
    });
    const body = await response.json();
    if (!response.ok) {
      showNotice(noteFrom(body, response.status));
      return;
    }
    const clientMs = Math.max(1, Math.round(performance.now() - started));
    phone.promo = { offer: body.offer, clientMs, serverMs: body.ms };
    reportPhone(clientMs);
    clearNotice();
  } catch {
    showNotice("retry");
  } finally {
    if (button) button.disabled = false;
    renderScreen();
  }
}

async function buy(sku, button) {
  button.disabled = true;
  try {
    const response = await fetch("/api/app/purchase", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accountId: PERSONA, sku }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      showNotice(noteFrom(body, response.status));
      return;
    }
    phone.signature = "";
    await refresh();
  } catch {
    showNotice("retry");
  } finally {
    button.disabled = false;
    renderChrome();
  }
}

async function runSearch(query) {
  if (!query) {
    phone.results = null;
    renderScreen();
    return;
  }
  try {
    const response = await fetch(`/api/app/search?q=${encodeURIComponent(query)}`);
    const body = await response.json();
    if (!response.ok) {
      showNotice(noteFrom(body, response.status));
      phone.results = [];
    } else {
      phone.results = body.results || [];
      clearNotice();
    }
  } catch {
    showNotice("retry");
  }
  renderScreen();
  const input = document.getElementById("phone-search");
  if (input) input.focus();
}

shell();
refresh();
loadCatalog();
setInterval(refresh, 1000);
setInterval(loadCatalog, 4000);
setInterval(() => {
  const clock = screenRoot.querySelector("[data-clock]");
  if (!clock) return;
  clock.textContent = new Intl.DateTimeFormat(phone.lang === "th" ? "th-TH" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());
}, 10000);
