import assert from "node:assert/strict";
import test from "node:test";
import { buildCustomer360 } from "../src/model.js";
import {
  billDueDate, catalogSearchPipeline, CATALOG_SEARCH_ANALYZER, CATALOG_SEARCH_INDEX,
  catalogSearchIndex, legacyCustomer, presentOrder, promoOffer, selfCareView,
} from "../src/care.js";

const doc = buildCustomer360({
  accounts: [
    {
      ROW_ID: "CA1", ACCOUNT_NUM: "42100000000001", ACCOUNT_TYPE: "Customer",
      PARENT_ROW_ID: null, ROOT_ROW_ID: "CA1", NAME: "อัง นาคินทร์",
      NATIONAL_ID: "1100400000013", STATUS_CD: "Active",
    },
    {
      ROW_ID: "BA1", ACCOUNT_NUM: "42100010000001", ACCOUNT_TYPE: "Billing",
      PARENT_ROW_ID: "CA1", ROOT_ROW_ID: "CA1", NAME: "อัง นาคินทร์", STATUS_CD: "Active",
    },
    {
      ROW_ID: "SA1", ACCOUNT_NUM: "42100030000001", ACCOUNT_TYPE: "Service",
      PARENT_ROW_ID: "BA1", ROOT_ROW_ID: "CA1", NAME: "อัง นาคินทร์", STATUS_CD: "Active",
    },
  ],
  addresses: [],
  links: [],
  zipcodes: [],
  billProfiles: [
    { ROW_ID: "BP1", ACCOUNT_ID: "BA1", BILL_CYCLE: "21", PAYMENT_METHOD: "Direct Debit", BILL_LANG: "TH" },
  ],
  assets: [
    { ROW_ID: "AI1", SERVICE_ACCOUNT_ID: "SA1", ASSET_NUM: "AST1", MSISDN: "0810000021", STATUS_CD: "Active", PRODUCT_NAME: "5G Max" },
    { ROW_ID: "AJ1", SERVICE_ACCOUNT_ID: "SA1", ASSET_NUM: "AST2", MSISDN: "0810000022", STATUS_CD: "Active", PRODUCT_NAME: "Family Share" },
  ],
})[0];

test("a Phase 1 Oracle join becomes the same phone view", () => {
  const doc = legacyCustomer([
    {
      CA_ID: "CA00000020", CA_NUM: "42100000000020", CA_NAME: "อัง นาคินทร์", NATIONAL_ID: "1",
      BA_ID: "BA1", BA_NUM: "42100010000020", BILL_CYCLE: "21", PAYMENT_METHOD: "Cash",
      SA_ID: "SA1", SA_NUM: "42100030000020",
      ASSET_ID: "AI1", MSISDN: "0600000201", ASSET_STATUS: "Active", PRODUCT_NAME: "5G Max",
    },
    {
      CA_ID: "CA00000020", CA_NUM: "42100000000020", CA_NAME: "อัง นาคินทร์",
      BA_ID: "BA1", BA_NUM: "42100010000020", BILL_CYCLE: "21", PAYMENT_METHOD: "Cash",
      SA_ID: "SA1", SA_NUM: "42100030000020",
      ASSET_ID: "AJ1", MSISDN: "0800000202", ASSET_STATUS: "Active", PRODUCT_NAME: "Family Share",
    },
  ]);
  const home = selfCareView(doc, { now: new Date("2026-12-12T12:00:00Z") });
  assert.equal(home.name, "อัง นาคินทร์");
  assert.equal(home.plan.name, "5G Max");
  assert.equal(home.lines.length, 2);
  assert.equal(legacyCustomer([{ error: "down" }]), null);
});

test("the home screen is derived from the Customer 360 document", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  const home = selfCareView(doc, { now });
  assert.equal(home.name, "อัง นาคินทร์");
  assert.equal(home.plan.name, "5G Max");
  assert.equal(home.plan.priceThb, 699);
  assert.equal(home.plan.msisdn, "0810000021");
  assert.equal(home.lines.length, 2);
  assert.equal(home.bill.amountThb, Math.round(699 * 1.07));
  assert.equal(home.bill.cycle, "21");
  assert.equal(home.bill.dueDate, "2026-12-21");
  assert.equal(home.bill.paymentMethod, "Direct Debit");
  assert.ok(home.data.remainingMb > 0 && home.data.remainingMb <= home.data.totalMb);
  assert.ok(home.voice.remainingMin > 0);
  assert.equal(home.esim, null);
  assert.deepEqual(selfCareView(doc, { now }).balanceThb, home.balanceThb);
});

test("a bill due after the cycle day rolls to next month", () => {
  assert.equal(billDueDate("05", new Date("2026-12-12T00:00:00Z")), "2027-01-05");
  assert.equal(billDueDate("21", new Date("2026-12-12T00:00:00Z")), "2026-12-21");
});

test("RETRYING stays activating and DONE becomes active", () => {
  const order = { id: "PO1", sku: "addon-esim", kind: "addon", nameTh: "อีซิม 5G", nameEn: "eSIM 5G add-on", priceThb: 99, status: "activating" };
  assert.equal(presentOrder(order, "RETRYING").status, "activating");
  assert.equal(presentOrder(order, "PENDING").status, "activating");
  assert.equal(presentOrder(order, "DONE").status, "active");
  const home = selfCareView({
    ...doc,
    extensions: { orders: [order, { ...order, id: "PO2", kind: "topup", sku: "topup-100", priceThb: 100 }] },
  }, {
    outboxByOrder: new Map([["PO1", "RETRYING"], ["PO2", "DONE"]]),
  });
  assert.equal(home.orders[0].status, "activating");
  assert.equal(home.orders[1].status, "active");
  assert.equal(home.balanceThb, selfCareView(doc).balanceThb + 100);
});

test("an eSIM field on the document becomes a tile", () => {
  const home = selfCareView({
    ...doc,
    extensions: { esim5g: { productName: "eSIM 5G add-on", status: "Active", iccid: "8966000000000000001" } },
  });
  assert.equal(home.esim.productName, "eSIM 5G add-on");
  assert.equal(home.lines.length, 2);
});

test("catalog search uses the Thai analyzer", () => {
  const index = catalogSearchIndex();
  assert.equal(index.name, CATALOG_SEARCH_INDEX);
  assert.equal(index.definition.mappings.fields.nameTh.analyzer, CATALOG_SEARCH_ANALYZER);
  const pipeline = catalogSearchPipeline("แพ็กเกจ");
  assert.equal(pipeline[0].$search.index, CATALOG_SEARCH_INDEX);
  assert.equal(pipeline[0].$search.text.query, "แพ็กเกจ");
  assert.equal(promoOffer().dataMb, 10240);
});
