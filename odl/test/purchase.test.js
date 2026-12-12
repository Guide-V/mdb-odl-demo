import assert from "node:assert/strict";
import test from "node:test";
import { buildCustomer360 } from "../src/model.js";
import { composePurchase, formatPurchaseIds } from "../src/purchase.js";

const doc = buildCustomer360({
  accounts: [
    {
      ROW_ID: "CA00000020", ACCOUNT_NUM: "42100000000020", ACCOUNT_TYPE: "Customer",
      PARENT_ROW_ID: null, ROOT_ROW_ID: "CA00000020", NAME: "สุภา นาคินทร์", STATUS_CD: "Active",
    },
    {
      ROW_ID: "BA00000020", ACCOUNT_NUM: "42100010000020", ACCOUNT_TYPE: "Billing",
      PARENT_ROW_ID: "CA00000020", ROOT_ROW_ID: "CA00000020", NAME: "สุภา นาคินทร์", STATUS_CD: "Active",
    },
    {
      ROW_ID: "SA00000020", ACCOUNT_NUM: "42100030000020", ACCOUNT_TYPE: "Service",
      PARENT_ROW_ID: "BA00000020", ROOT_ROW_ID: "CA00000020", NAME: "สุภา นาคินทร์", STATUS_CD: "Active",
    },
  ],
  billProfiles: [],
  assets: [
    { ROW_ID: "AI00000020", SERVICE_ACCOUNT_ID: "SA00000020", ASSET_NUM: "AST1", MSISDN: "0810000020", STATUS_CD: "Active", PRODUCT_NAME: "5G Max" },
  ],
})[0];

test("purchase ids fit the Oracle asset columns", () => {
  const ids = formatPurchaseIds(42);
  assert.equal(ids.orderId, "PO00000042");
  assert.equal(ids.rowId.length, 10);
  assert.match(ids.msisdn, /^0[689][0-9]{8}$/);
  assert.equal(ids.msisdn, "0690000042");
  assert.throws(() => formatPurchaseIds(100000000));
});

test("an add-on purchase is an activating order plus an asset row", () => {
  const now = new Date("2026-12-12T20:00:00Z");
  const built = composePurchase({ doc, sku: "addon-esim", seq: 7, now });
  assert.equal(built.order.status, "activating");
  assert.equal(built.order.nameTh, "อีซิม 5G");
  assert.equal(built.payload.kind, "purchase");
  assert.equal(built.payload.rows.CP_ASSET_INSTANCE[0].SERVICE_ACCOUNT_ID, "SA00000020");
  assert.equal(built.payload.rows.CP_ASSET_INSTANCE[0].PRODUCT_NAME, "eSIM 5G add-on");
  assert.equal(built.payload.rows.CP_ASSET_INSTANCE[0].STATUS_CD, "Active");
  assert.equal(built.payload.touchAssetId, null);
  assert.equal(built.payload.rows.CP_ASSET_INSTANCE[0].CREATED, now);
});

test("a top-up touches her existing line and does not invent a mobile number", () => {
  const built = composePurchase({ doc, sku: "topup-100", seq: 8 });
  assert.equal(built.order.kind, "topup");
  assert.equal(built.order.priceThb, 100);
  assert.deepEqual(built.payload.rows, {});
  assert.equal(built.payload.touchAssetId, "AI00000020");
});

test("a plan is not a purchase", () => {
  assert.throws(() => composePurchase({ doc, sku: "plan-5g-max", seq: 1 }), (error) => {
    assert.equal(error.status, 400);
    assert.equal(error.body.errorDetails[0].id, "EX5007");
    return true;
  });
});
