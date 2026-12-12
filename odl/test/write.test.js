import assert from "node:assert/strict";
import test from "node:test";
import { buildCustomer360 } from "../src/model.js";
import {
  ACCOUNT_COLUMNS, ADDRESS_COLUMNS, ASSET_COLUMNS, LINK_COLUMNS,
  mergeAccountSql, mergeAddressSql, mergeAssetSql, mergeLinkSql,
} from "../src/legacysql.js";
import {
  ACCOUNT_SEQ_START, composeCreateRows, formatAccountNo, isValidThaiId,
  phase1, phase2, RequestError, thaiChecksum,
} from "../src/validate.js";

const zip = {
  ZIPCODE: "10330",
  SUBDISTRICT_TH: "ลุมพินี",
  DISTRICT_TH: "ปทุมวัน",
  PROVINCE_TH: "กรุงเทพมหานคร",
  SUBDISTRICT_EN: "Lumphini",
  DISTRICT_EN: "Pathum Wan",
  PROVINCE_EN: "Bangkok",
};

function prospect(overrides = {}) {
  return {
    activity: "Prospect",
    idCardNum: "1100400000013",
    firstName: "สมชาย",
    lastName: "ใจดี",
    houseNo: "12/3",
    zipcode: "10330",
    ...overrides,
  };
}

test("Thai ID checksum matches the national algorithm", () => {
  assert.equal(thaiChecksum("110040000001"), 3);
  assert.equal(isValidThaiId("1100400000013"), true);
  assert.equal(isValidThaiId("1100400000014"), false);
  assert.equal(isValidThaiId("123"), false);
});

test("account numbers stay in the ODL range", () => {
  assert.equal(formatAccountNo(ACCOUNT_SEQ_START, 2026), "42690000000000");
  assert.equal(formatAccountNo(ACCOUNT_SEQ_START, 2026).length, 14);
  assert.ok(ACCOUNT_SEQ_START > 89999999999);
});

test("phase 1 rejects a bad national ID and activity New", () => {
  assert.throws(() => phase1(prospect({ idCardNum: "1100400000014" })), (error) => {
    assert.equal(error.status, 422);
    assert.equal(error.body.errorDetails[0].id, "EB0048");
    return true;
  });
  assert.throws(() => phase1(prospect({ activity: "New" })), (error) => {
    assert.ok(error instanceof RequestError);
    assert.equal(error.status, 400);
    assert.equal(error.body.errorDetails[0].id, "EX5007");
    return true;
  });
});

test("phase 2 rejects an unknown zip and a duplicate national ID", async () => {
  await assert.rejects(
    () => phase2(prospect({ zipcode: "99999" }), { findZip: async () => null, findNationalId: async () => null }),
    (error) => error.body.errorDetails[0].id === "EX0023",
  );
  await assert.rejects(
    () => phase2(prospect(), { findZip: async () => zip, findNationalId: async () => ({ _id: "CA1" }) }),
    (error) => error.status === 422 && error.body.errorDetails[0].id === "EB0698"
      && error.body.errorDetails[0].statement === "Failed Qualification",
  );
});

test("composed create rows build the same Customer 360 shape", () => {
  const ids = {
    accountNo: "42690000000000",
    accountId: "OD90000000000",
    addressId: "OA90000000000",
    linkId: "OL90000000000",
    createdAt: new Date("2026-12-04T00:00:00Z"),
  };
  const parts = composeCreateRows(prospect(), zip, ids);
  const [doc] = buildCustomer360(parts);
  assert.equal(doc.accountNo, "42690000000000");
  assert.equal(doc.status, "Prospect");
  assert.equal(doc.address.line1, "12/3");
  assert.equal(doc.zipcode.zipcode, "10330");
  assert.deepEqual(doc.billingAccounts, []);
  assert.equal(parts.accounts[0].ROOT_ROW_ID, parts.accounts[0].ROW_ID);
});

test("MERGE statements list the same columns as the write schema", () => {
  const pairs = [
    [ADDRESS_COLUMNS, mergeAddressSql],
    [ACCOUNT_COLUMNS, mergeAccountSql],
    [LINK_COLUMNS, mergeLinkSql],
    [ASSET_COLUMNS, mergeAssetSql],
  ];
  for (const [columns, sql] of pairs) {
    for (const column of columns) {
      assert.match(sql, new RegExp(`:${column.toLowerCase()}\\b`));
      assert.match(sql, new RegExp(`\\b${column.toLowerCase()}\\b`));
    }
  }
  assert.deepEqual(ACCOUNT_COLUMNS.includes("MODIFICATION_NUM"), true);
  assert.deepEqual(ACCOUNT_COLUMNS.includes("NATIONAL_ID"), true);
  assert.equal((mergeAddressSql.match(/MERGE INTO/g) || []).length, 1);
});
