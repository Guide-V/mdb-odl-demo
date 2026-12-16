import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { selfCareView } from "../src/care.js";
import { buildCustomer360 } from "../src/model.js";
import { ACCOUNT_SEQ_START } from "../src/validate.js";

const root = new URL("../../", import.meta.url);
const sql = readFileSync(new URL("oracle/init/sql/03_seed.sql", root), "utf8");
const demo = readFileSync(new URL("scripts/demo.sh", root), "utf8");

test("seed settings default to laptop and reject invalid SQL*Plus substitutions", () => {
  const settings = (count, profile) => spawnSync("bash", ["-c", `
    source oracle/init/sql/seed-config.sh || exit 1
    echo "$SEED_ACCOUNTS $SEED_PROFILE"
  `], { cwd: root, env: { SEED_ACCOUNTS: count, SEED_PROFILE: profile }, encoding: "utf8" });
  assert.equal(settings("", "").stdout.trim(), "20000 laptop");
  for (const count of ["20", "100000", "1000000"]) {
    assert.equal(settings(count, "mixed").stdout.trim(), `${count} mixed`);
  }
  for (const count of ["19", "1000001", "-1", "1e5", "22.5", "20;"]) {
    assert.notEqual(settings(count, "mixed").status, 0);
  }
  assert.notEqual(settings("100000", "other").status, 0);
});

test("demo respects seed overrides and waits for both smoke fixtures", () => {
  const loadEnv = demo.match(/load_env\(\) \{[^]*?\n\}/)[0];
  const config = spawnSync("bash", ["-euc", `${loadEnv}
    load_env .env.example
    echo "$SEED_ACCOUNTS $SEED_PROFILE"
  `], { cwd: root, env: { SEED_ACCOUNTS: "1000000", SEED_PROFILE: "mixed" }, encoding: "utf8" });
  assert.equal(config.stdout.trim(), "1000000 mixed");
  const census = demo.match(/census="\$\(mongo_eval '([^']+)'/)[1];
  const { docs } = seed("mixed");
  const records = new Map(docs.map((doc) => [doc._id, doc]));
  const ready = () => {
    let result;
    const db360 = {
      customer360: { countDocuments: () => docs.length, findOne: ({ _id }) => records.get(_id) },
      getCollection: () => ({ countDocuments: () => 1 }),
    };
    runInNewContext(census, { db: { getSiblingDB: () => db360 }, print: (s) => { result = s; } });
    return result.endsWith("|อัง นาคินทร์");
  };
  assert.equal(ready(), true);
  const assets = records.get("CA00000010").billingAccounts[0].serviceAccounts[0].assets;
  const probe = assets.pop();
  assert.equal(ready(), false);
  assets.push(probe);
  records.get("CA00000020").billingAccounts.pop();
  assert.equal(ready(), false);
});

// Run the seed's relational INSERTs, including their actual cohort and line
// predicates. Only Oracle's row generator, date arithmetic and PL/SQL helpers
// are substituted. seed-names.test.js covers the source name lists separately.
function seed(profile, start = 1) {
  const db = new DatabaseSync(":memory:");
  db.function("mod", (n, divisor) => n % divisor);
  db.function("lpad", (n, width, pad) => String(n).padStart(width, pad));
  db.function("to_char", { varargs: true }, (n, fmt) => fmt === "YY" ? "21" : String(n));
  db.function("given_name", (n) => n === 20 ? "อัง" : "สมชาย");
  db.function("family_name", (n) => n === 20 ? "นาคินทร์" : "ใจดี");
  db.function("national_id", (n) => String(n));
  db.exec(`CREATE TABLE dual(dummy); INSERT INTO dual VALUES (1);
    CREATE TABLE cp_seed_zip(rn, cnt, zipcode, subdistrict_th, district_th, province_th);
    INSERT INTO cp_seed_zip VALUES (1, 1, '10200', 'A', 'B', 'C');
    CREATE TABLE customers(n INTEGER);`);
  const insert = db.prepare("INSERT INTO customers VALUES (?)");
  for (let n = start; n < start + 100; n++) insert.run(n);
  const inserts = sql.matchAll(/INSERT INTO (cp_(?:seed_n|account|address|accnt_addr|bill_profile|asset_instance)) \(([^)]+)\)[^;]+;/gi);
  for (const [stmt, table, columns] of inserts) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${table} (${columns.toUpperCase()})`);
    db.exec(stmt.replace(/WITH customers AS \([\s\S]*?\)\s*SELECT n,/i, "SELECT n,")
      .replaceAll("&seed_profile", profile).replace("DATE '2021-01-04'", "0").replaceAll("cp_seed.", ""));
  }
  const rows = (table) => db.prepare(`SELECT * FROM cp_${table}`).all();
  const parts = {
    accounts: rows("account"), assets: rows("asset_instance"), addresses: rows("address"),
    links: rows("accnt_addr"), billProfiles: rows("bill_profile"),
  };
  db.close();
  return { ...parts, docs: buildCustomer360(parts) };
}

test("laptop retains existing counts and both profiles keep the presenter and CDC probe", () => {
  const laptop = seed("laptop");
  assert.equal(laptop.accounts.length, 320);
  assert.equal(laptop.addresses.length, 205);
  assert.equal(laptop.links.length, 205);
  assert.equal(laptop.billProfiles.length, 105);
  assert.equal(laptop.assets.length, 125);
  for (const { docs } of [laptop, seed("mixed")]) {
    const view = (id) => selfCareView(docs.find((doc) => doc._id === id));
    assert.equal(view("CA00000001").name.split(" ")[0], "สมชาย");
    assert.ok(view("CA00000010").lines.some((line) => line.rowId === "AJ00000010"));
    const persona = view("CA00000020");
    assert.equal(persona.name, "อัง นาคินทร์");
    assert.deepEqual(persona.lines.map(({ rowId, msisdn, productName }) => [rowId, msisdn, productName]), [
      ["AI00000020", "0600000201", "5G Max"],
      ["AJ00000020", "0800000202", "Family Share"],
      ["AL00000020", "0600000204", "Fibre 1 Gbps"],
    ]);
  }
});

test("mixed has the intended billing/service/line shapes through the millionth customer", () => {
  for (const start of [1, 99901, 999901]) {
    const { docs, accounts, assets } = seed("mixed", start);
    const shapes = {};
    for (const doc of docs) {
      const bills = doc.billingAccounts;
      const services = bills.flatMap((b) => b.serviceAccounts);
      assert.ok(doc.address && bills.every((b) => b.billingProfile && b.address && b.serviceAccounts.length));
      assert.ok(services.every((s) => s.assets.length));
      const shape = `${bills.length}/${services.length}/${doc.mobiles.length}`;
      shapes[shape] = (shapes[shape] || 0) + 1;
      const n = Number(doc._id.slice(2));
      const bucket = (41 * n + 70) % 100;
      assert.equal(shape, bucket < 55 ? "1/1/1" : bucket < 85 ? "1/2/3" : bucket < 97 ? "2/2/3" : "2/4/6");
      assert.equal(selfCareView(doc).lines.some((line) => line.productName === "Fibre 1 Gbps"), bucket >= 85);
    }
    assert.deepEqual(shapes, { "1/1/1": 55, "1/2/3": 30, "2/2/3": 12, "2/4/6": 3 });
    for (const [rows, key] of [[accounts, "ACCOUNT_NUM"], [assets, "ASSET_NUM"], [assets, "MSISDN"]]) {
      assert.equal(new Set(rows.map((row) => row[key])).size, rows.length);
    }
    for (const { ACCOUNT_NUM } of accounts) {
      assert.match(ACCOUNT_NUM, /^4\d{13}$/);
      assert.ok(Number(ACCOUNT_NUM.slice(3)) < ACCOUNT_SEQ_START);
    }
    for (const { MSISDN, ASSET_NUM, ROW_ID } of assets) {
      assert.match(MSISDN, /^0[689]\d{8}$/);
      assert.ok(!MSISDN.startsWith("069"), "069 is reserved for demo purchases");
      assert.equal(MSISDN.slice(2, 9), ROW_ID.slice(3));
      assert.equal(ASSET_NUM, `AST${ROW_ID.slice(2)}${MSISDN.at(-1)}`);
    }
  }
});
