// The self-care screen is a view of one Customer 360 document.
// Allowances and the bill are derived from the plan and the billing cycle
// already on that document. Purchases live in extensions, which the projector
// keeps across a CDC rebuild. Activation follows the outbox: RETRYING or
// PENDING is "activating", DONE is "active".

export const PERSONA_ID = "CA00000020";
export const CATALOG_SEARCH_INDEX = "catalog_th";
export const CATALOG_SEARCH_ANALYZER = "lucene.thai";

export const PLANS = {
  "5G Max": { priceThb: 699, dataMb: 102400, voiceMin: 400 },
  "5G Net 499": { priceThb: 499, dataMb: 61440, voiceMin: 200 },
  "4G Unlimited": { priceThb: 399, dataMb: 40960, voiceMin: 100 },
  "Fibre 1 Gbps": { priceThb: 599, dataMb: 0, voiceMin: 0 },
  "Family Share": { priceThb: 199, dataMb: 20480, voiceMin: 80 },
};

export const CATALOG = [
  {
    _id: "plan-5g-max",
    kind: "plan",
    nameTh: "แพ็กเกจ 5G แม็กซ์",
    nameEn: "5G Max",
    blurbTh: "เน็ต 100GB โทร 400 นาที",
    blurbEn: "100GB and 400 minutes",
    priceThb: 699,
    dataMb: 102400,
    voiceMin: 400,
    productName: "5G Max",
  },
  {
    _id: "plan-5g-499",
    kind: "plan",
    nameTh: "แพ็กเกจ 5G เน็ต 499",
    nameEn: "5G Net 499",
    blurbTh: "เน็ต 60GB โทร 200 นาที",
    blurbEn: "60GB and 200 minutes",
    priceThb: 499,
    dataMb: 61440,
    voiceMin: 200,
    productName: "5G Net 499",
  },
  {
    _id: "plan-4g",
    kind: "plan",
    nameTh: "แพ็กเกจ 4G อันลิมิต",
    nameEn: "4G Unlimited",
    blurbTh: "เน็ต 40GB โทร 100 นาที",
    blurbEn: "40GB and 100 minutes",
    priceThb: 399,
    dataMb: 40960,
    voiceMin: 100,
    productName: "4G Unlimited",
  },
  {
    _id: "addon-esim",
    kind: "addon",
    nameTh: "อีซิม 5G",
    nameEn: "eSIM 5G add-on",
    blurbTh: "ซิมดิจิทัล เปิดเบอร์เสริมได้ทันที",
    blurbEn: "A digital SIM for an extra line",
    priceThb: 99,
    writesAsset: true,
    productName: "eSIM 5G add-on",
  },
  {
    _id: "addon-roam",
    kind: "addon",
    nameTh: "โรมมิ่งอาเซียน",
    nameEn: "ASEAN roaming",
    blurbTh: "เน็ตโรมมิ่ง 7 วัน",
    blurbEn: "Roaming data for 7 days",
    priceThb: 299,
    writesAsset: true,
    productName: "ASEAN roaming",
  },
  {
    _id: "addon-stream",
    kind: "addon",
    nameTh: "สตรีมไม่ลดสปีด",
    nameEn: "Streaming pass",
    blurbTh: "ดูหนังไม่กินเน็ตหลัก",
    blurbEn: "Streaming that does not use the main quota",
    priceThb: 149,
    writesAsset: true,
    productName: "Streaming pass",
  },
  {
    _id: "topup-50",
    kind: "topup",
    nameTh: "เติมเงิน 50 บาท",
    nameEn: "Top up 50",
    blurbTh: "เติมเงินเข้ากระเป๋า",
    blurbEn: "Add 50 baht to the balance",
    priceThb: 50,
  },
  {
    _id: "topup-100",
    kind: "topup",
    nameTh: "เติมเงิน 100 บาท",
    nameEn: "Top up 100",
    blurbTh: "เติมเงินเข้ากระเป๋า",
    blurbEn: "Add 100 baht to the balance",
    priceThb: 100,
  },
  {
    _id: "topup-300",
    kind: "topup",
    nameTh: "เติมเงิน 300 บาท",
    nameEn: "Top up 300",
    blurbTh: "เติมเงินเข้ากระเป๋า",
    blurbEn: "Add 300 baht to the balance",
    priceThb: 300,
  },
  {
    _id: "promo-night",
    kind: "promo",
    nameTh: "โปรคืนนี้ เน็ตเพิ่ม",
    nameEn: "Tonight's extra data",
    blurbTh: "กดรับโปร เน็ตเพิ่ม 10GB คืนนี้",
    blurbEn: "Claim 10GB extra tonight",
    priceThb: 0,
    dataMb: 10240,
  },
];

const PLAN_NAMES = new Set(Object.keys(PLANS));

export function catalogItem(sku) {
  return CATALOG.find((item) => item._id === sku) || null;
}

export function catalogSearchIndex(analyzer = CATALOG_SEARCH_ANALYZER) {
  return {
    name: CATALOG_SEARCH_INDEX,
    definition: {
      mappings: {
        dynamic: false,
        fields: {
          nameTh: { type: "string", analyzer },
          blurbTh: { type: "string", analyzer },
        },
      },
    },
  };
}

export function catalogSearchPipeline(query) {
  return [
    {
      $search: {
        index: CATALOG_SEARCH_INDEX,
        text: { query, path: ["nameTh", "blurbTh"] },
      },
    },
    { $limit: 8 },
  ];
}

export function walkLines(doc) {
  const lines = [];
  for (const billing of doc?.billingAccounts || []) {
    for (const service of billing.serviceAccounts || []) {
      for (const asset of service.assets || []) {
        lines.push({
          rowId: asset.rowId,
          msisdn: asset.msisdn,
          productName: asset.productName,
          status: asset.status,
          serviceAccountId: service.rowId,
          billingAccountNo: billing.accountNo,
          billCycle: billing.billingProfile?.billCycle || null,
          paymentMethod: billing.billingProfile?.paymentMethod || null,
        });
      }
    }
  }
  return lines;
}

function hashAccount(accountId) {
  let hash = 0;
  for (const ch of String(accountId || "")) hash = (hash * 33 + ch.charCodeAt(0)) >>> 0;
  return hash;
}

export function billDueDate(cycle, now) {
  const day = Math.min(Math.max(Number(cycle) || 1, 1), 28);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const today = now.getUTCDate();
  const dueMonth = today <= day ? month : month + 1;
  const due = new Date(Date.UTC(year, dueMonth, day));
  return due.toISOString().slice(0, 10);
}

export function presentOrder(order, outboxStatus) {
  let status = order?.status === "active" ? "active" : "activating";
  if (outboxStatus === "DONE") status = "active";
  if (outboxStatus === "RETRYING" || outboxStatus === "PENDING") status = "activating";
  return {
    id: order.id,
    sku: order.sku,
    kind: order.kind,
    nameTh: order.nameTh,
    nameEn: order.nameEn,
    priceThb: order.priceThb || 0,
    status,
    outboxStatus: outboxStatus || null,
  };
}

export function selfCareView(doc, { outboxByOrder = new Map(), now = new Date() } = {}) {
  const lines = walkLines(doc);
  const planLines = lines.filter((line) => PLAN_NAMES.has(line.productName));
  const primary = planLines[0] || lines[0] || null;
  const planName = primary?.productName || "5G Net 499";
  const plan = PLANS[planName] || PLANS["5G Net 499"];
  const hash = hashAccount(doc?.accountId || doc?._id);
  const dataFrac = Math.min(0.9, 0.4 + (hash % 41) / 100);
  const voiceFrac = Math.min(0.92, 0.45 + ((hash >>> 8) % 31) / 100);
  const orders = (doc?.extensions?.orders || []).map((order) => presentOrder(order, outboxByOrder.get(order.id)));
  const toppedUp = orders
    .filter((order) => order.kind === "topup" && order.status === "active")
    .reduce((sum, order) => sum + (order.priceThb || 0), 0);
  const profile = (doc?.billingAccounts || []).find((billing) => billing.billingProfile) || null;
  const cycle = profile?.billingProfile?.billCycle || primary?.billCycle || "01";
  const esim = doc?.extensions?.esim5g
    ? {
      productName: doc.extensions.esim5g.productName,
      status: doc.extensions.esim5g.status,
      iccid: doc.extensions.esim5g.iccid,
    }
    : null;
  return {
    accountId: doc?.accountId || doc?._id || null,
    accountNo: doc?.accountNo || null,
    name: doc?.name || "",
    nationalId: doc?.nationalId || null,
    plan: {
      name: planName,
      priceThb: plan.priceThb,
      msisdn: primary?.msisdn || null,
    },
    data: {
      totalMb: plan.dataMb,
      remainingMb: plan.dataMb ? Math.round(plan.dataMb * dataFrac) : 0,
    },
    voice: {
      totalMin: plan.voiceMin,
      remainingMin: plan.voiceMin ? Math.round(plan.voiceMin * voiceFrac) : 0,
    },
    bill: {
      amountThb: Math.round(plan.priceThb * 1.07),
      dueDate: billDueDate(cycle, now),
      cycle,
      paymentMethod: profile?.billingProfile?.paymentMethod || primary?.paymentMethod || null,
      billingAccountNo: profile?.accountNo || primary?.billingAccountNo || null,
    },
    balanceThb: 20 + (hash % 60) + toppedUp,
    lines: planLines.map((line) => ({
      msisdn: line.msisdn,
      productName: line.productName,
      status: line.status,
      rowId: line.rowId,
    })),
    orders,
    esim,
  };
}

function field(row, name) {
  if (!row) return undefined;
  return row[name] ?? row[name.toLowerCase()];
}

// The legacy join, grouped into the Customer 360 shape the phone already renders.
// Used when the presenter is on Phase 1 and the read really is Oracle.
export function legacyCustomer(rows) {
  const usable = (rows || []).filter((row) => row && !row.error && field(row, "CA_ID"));
  const first = usable[0];
  if (!first) return null;
  const billing = new Map();
  for (const row of usable) {
    const billingId = field(row, "BA_ID");
    if (!billing.has(billingId)) {
      billing.set(billingId, {
        rowId: billingId,
        accountNo: field(row, "BA_NUM"),
        billingProfile: {
          billCycle: field(row, "BILL_CYCLE"),
          paymentMethod: field(row, "PAYMENT_METHOD"),
        },
        serviceAccounts: new Map(),
      });
    }
    const services = billing.get(billingId).serviceAccounts;
    const serviceId = field(row, "SA_ID");
    if (!services.has(serviceId)) {
      services.set(serviceId, { rowId: serviceId, accountNo: field(row, "SA_NUM"), assets: [] });
    }
    services.get(serviceId).assets.push({
      rowId: field(row, "ASSET_ID"),
      msisdn: field(row, "MSISDN"),
      status: field(row, "ASSET_STATUS"),
      productName: field(row, "PRODUCT_NAME"),
    });
  }
  return {
    accountId: field(first, "CA_ID"),
    accountNo: field(first, "CA_NUM"),
    name: field(first, "CA_NAME"),
    status: field(first, "CA_STATUS"),
    nationalId: field(first, "NATIONAL_ID"),
    billingAccounts: [...billing.values()].map((account) => ({
      rowId: account.rowId,
      accountNo: account.accountNo,
      billingProfile: account.billingProfile,
      serviceAccounts: [...account.serviceAccounts.values()],
    })),
  };
}

export function promoOffer() {
  const item = catalogItem("promo-night");
  return {
    sku: item._id,
    nameTh: item.nameTh,
    nameEn: item.nameEn,
    blurbTh: item.blurbTh,
    blurbEn: item.blurbEn,
    dataMb: item.dataMb,
  };
}
