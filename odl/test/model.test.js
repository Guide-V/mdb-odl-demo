import assert from "node:assert/strict";
import test from "node:test";
import { buildCustomer360, esimAddon, groupAccounts, rowFromRaw, withExtensions } from "../src/model.js";

const rows = {
  accounts: [
    {
      ROW_ID: "CA1", ACCOUNT_NUM: "42100000000001", ACCOUNT_TYPE: "Customer",
      PARENT_ROW_ID: null, ROOT_ROW_ID: "CA1", FIRST_NAME: "สมชาย", LAST_NAME: "ใจดี",
      NAME: "สมชาย ใจดี", NATIONAL_ID: "1100400000013", STATUS_CD: "Active",
      CURRENCY_CD: "THB", MODIFICATION_NUM: "0",
    },
    {
      ROW_ID: "BA1", ACCOUNT_NUM: "42100010000001", ACCOUNT_TYPE: "Billing",
      PARENT_ROW_ID: "CA1", ROOT_ROW_ID: "CA1", NAME: "สมชาย ใจดี",
      STATUS_CD: "Active", MODIFICATION_NUM: "2",
    },
    {
      ROW_ID: "SA1", ACCOUNT_NUM: "42100030000001", ACCOUNT_TYPE: "Service",
      PARENT_ROW_ID: "BA1", ROOT_ROW_ID: "CA1", NAME: "สมชาย ใจดี",
      STATUS_CD: "Active", MODIFICATION_NUM: 1,
    },
    {
      ROW_ID: "SA2", ACCOUNT_NUM: "42100030000002", ACCOUNT_TYPE: "Service",
      PARENT_ROW_ID: "BA1", ROOT_ROW_ID: "CA1", NAME: "สมชาย ใจดี",
      STATUS_CD: "Active", MODIFICATION_NUM: 0,
    },
  ],
  addresses: [
    { ROW_ID: "AR1", ADDR_LINE1: "1/1", SUBDISTRICT_TH: "ลุมพินี", DISTRICT_TH: "ปทุมวัน", PROVINCE_TH: "กรุงเทพมหานคร", ZIPCODE: "10330", COUNTRY_CD: "TH" },
    { ROW_ID: "AB1", ADDR_LINE1: "9/9", SUBDISTRICT_TH: "สีลม", DISTRICT_TH: "บางรัก", PROVINCE_TH: "กรุงเทพมหานคร", ZIPCODE: "10500", COUNTRY_CD: "TH" },
  ],
  links: [
    { ROW_ID: "LK1", ACCOUNT_ID: "CA1", ADDRESS_ID: "AR1", ADDR_TYPE_CD: "Primary" },
    { ROW_ID: "LB1", ACCOUNT_ID: "BA1", ADDRESS_ID: "AB1", ADDR_TYPE_CD: "Billing" },
  ],
  zipcodes: [
    { ZIPCODE: "10330", SUBDISTRICT_TH: "ลุมพินี", DISTRICT_TH: "ปทุมวัน", PROVINCE_TH: "กรุงเทพมหานคร", SUBDISTRICT_EN: "Lumphini", DISTRICT_EN: "Pathum Wan", PROVINCE_EN: "Bangkok" },
    { ZIPCODE: "10500", SUBDISTRICT_TH: "สีลม", DISTRICT_TH: "บางรัก", PROVINCE_TH: "กรุงเทพมหานคร", SUBDISTRICT_EN: "Si Lom", DISTRICT_EN: "Bang Rak", PROVINCE_EN: "Bangkok" },
  ],
  billProfiles: [
    { ROW_ID: "BP1", ACCOUNT_ID: "BA1", BILL_CYCLE: "05", PAYMENT_METHOD: "Cash", BILL_LANG: "TH", MODIFICATION_NUM: "3" },
  ],
  assets: [
    { ROW_ID: "AI2", SERVICE_ACCOUNT_ID: "SA1", ASSET_NUM: "AST2", MSISDN: "0811111112", STATUS_CD: "Active", PRODUCT_NAME: "5G Max", MODIFICATION_NUM: "0" },
    { ROW_ID: "AI1", SERVICE_ACCOUNT_ID: "SA1", ASSET_NUM: "AST1", MSISDN: "0811111111", STATUS_CD: "Suspend - Debt", PRODUCT_NAME: "5G Net 499", MODIFICATION_NUM: "4" },
  ],
};

test("groupAccounts keeps customers and parent links", () => {
  const grouped = groupAccounts(rows.accounts);
  assert.deepEqual(grouped.customers.map((account) => account.ROW_ID), ["CA1"]);
  assert.equal(grouped.byParent.get("CA1").length, 1);
  assert.equal(grouped.byParent.get("BA1").length, 2);
});

test("buildCustomer360 embeds the hierarchy and indexes fields", () => {
  const [doc] = buildCustomer360(rows);
  assert.equal(doc._id, "CA1");
  assert.equal(doc.accountNo, "42100000000001");
  assert.equal(doc.name, "สมชาย ใจดี");
  assert.equal(doc.nationalId, "1100400000013");
  assert.equal(doc.modificationNum, 0);
  assert.equal(doc.address.line1, "1/1");
  assert.equal(doc.zipcode.provinceEn, "Bangkok");
  assert.equal(doc.billingAccounts.length, 1);
  assert.equal(doc.billingAccounts[0].billingProfile.billCycle, "05");
  assert.equal(doc.billingAccounts[0].billingProfile.modificationNum, 3);
  assert.deepEqual(
    doc.billingAccounts[0].serviceAccounts.map((service) => service.rowId),
    ["SA1", "SA2"],
  );
  assert.deepEqual(
    doc.billingAccounts[0].serviceAccounts[0].assets.map((asset) => asset.rowId),
    ["AI1", "AI2"],
  );
  assert.equal(doc.billingAccounts[0].serviceAccounts[0].assets[0].status, "Suspend - Debt");
  assert.deepEqual(doc.mobiles, ["0811111111", "0811111112"]);
  assert.deepEqual(doc.baNumbers, ["42100010000001"]);
});

test("rowFromRaw copies the primary key off _id", () => {
  const row = rowFromRaw({
    _id: { ROW_ID: "CA1" },
    ACCOUNT_TYPE: "Customer",
    NAME: "สมชาย ใจดี",
  });
  assert.equal(row.ROW_ID, "CA1");
  assert.equal(row._id, undefined);
  const zip = rowFromRaw({ _id: { ZIPCODE: "10330" }, PROVINCE_EN: "Bangkok" });
  assert.equal(zip.ZIPCODE, "10330");
});

test("a projector rebuild keeps an eSIM field that Oracle does not have", () => {
  const [rebuilt] = buildCustomer360(rows);
  const addon = esimAddon(new Date("2026-12-11T10:00:00.000Z"));
  const kept = withExtensions(rebuilt, { extensions: { esim5g: addon } });
  assert.equal(kept.accountId, "CA1");
  assert.deepEqual(kept.extensions.esim5g, addon);
  assert.equal(withExtensions(rebuilt, {}), rebuilt);
  assert.equal(addon.productName, "eSIM 5G add-on");
  assert.equal(addon.iccid.startsWith("8966"), true);
});

test("a write-shaped row set matches the CDC-shaped row set", () => {
  const fromWrite = buildCustomer360(rows);
  const fromCdc = buildCustomer360({
    accounts: rows.accounts.map((account) => rowFromRaw({ _id: { ROW_ID: account.ROW_ID }, ...account, ROW_ID: undefined })),
    addresses: rows.addresses.map((address) => rowFromRaw({ _id: { ROW_ID: address.ROW_ID }, ...address, ROW_ID: undefined })),
    links: rows.links,
    zipcodes: rows.zipcodes.map((zip) => rowFromRaw({ _id: { ZIPCODE: zip.ZIPCODE }, ...zip, ZIPCODE: undefined })),
    billProfiles: rows.billProfiles,
    assets: rows.assets,
  });
  assert.deepEqual(fromCdc, fromWrite);
});
