import assert from "node:assert/strict";
import test from "node:test";
import { ageLabel, ageMs, billingCsv, lastNight, parseBillingCsv } from "../src/batch.js";
import { jdbcUri } from "../src/sqlbill.js";
import { ftpGet, ftpPut, startFtp, createFileStore } from "../src/ftpd.js";

test("the nightly file remembers when it was exported", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  const exportedAt = lastNight(now);
  const csv = billingCsv({
    accountId: "CA00000020",
    name: "อัง นาคินทร์",
    accountNo: "42100000000020",
    msisdn: "0600000201",
    product: "5G Max",
    status: "Active",
  }, exportedAt);
  const parsed = parseBillingCsv(csv);
  assert.equal(parsed.name, "อัง นาคินทร์");
  assert.equal(parsed.accountId, "CA00000020");
  assert.equal(parsed.product, "5G Max");
  const age = ageMs(parsed.exportedAt, now.getTime());
  assert.equal(age, 14 * 60 * 60 * 1000);
  assert.equal(ageLabel(age), "last night");
  assert.equal(ageLabel(4_000), "4s");
});

test("the JDBC URL names the Customer 360 database", () => {
  const uri = jdbcUri("mongodb://admin:admin@mongo1:27017,mongo2:27017/?replicaSet=rs0&authSource=admin");
  assert.equal(uri, "jdbc:mongodb://admin:admin@mongo1:27017,mongo2:27017/telco_odl?replicaSet=rs0&authSource=admin");
});

test("a billing file survives a real FTP store and retrieve", async () => {
  const store = createFileStore();
  const ftp = await startFtp(store, { port: 0 });
  const csv = billingCsv({ accountId: "CA00000020", name: "อัง นาคินทร์" }, "2026-12-12T02:00:00Z");
  await ftpPut(ftp, "billing-CA00000020.csv", csv);
  const back = await ftpGet(ftp, "billing-CA00000020.csv");
  assert.equal(parseBillingCsv(back).name, "อัง นาคินทร์");
  await ftp.close();
});
