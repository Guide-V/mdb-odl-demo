import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sql = readFileSync(new URL("../../oracle/init/sql/03_seed.sql", import.meta.url), "utf8");

function nameList(kind) {
  const match = sql.match(new RegExp(`${kind} SYS\\.ODCIVARCHAR2LIST := SYS\\.ODCIVARCHAR2LIST\\(([\\s\\S]*?)\\);`));
  assert.ok(match, kind);
  return [...match[1].matchAll(/'([^']+)'/g)].map((part) => part[1]);
}

const male = nameList("male");
const female = nameList("female");
const families = nameList("families");

// Same rules as cp_seed.given_name and cp_seed.family_name.
function givenName(n) {
  if (n === 20) return "อัง";
  if (n % 2 === 0) return female[(n - 1) % female.length];
  return male[(n - 1) % male.length];
}

function familyName(n) {
  return families[((n - 1) * 7) % families.length];
}

function fullName(n) {
  return `${givenName(n)} ${familyName(n)}`;
}

test("the seed names อัง นาคินทร์ once, on customer 20", () => {
  assert.equal(sql.includes("IF n = 20 THEN"), true);
  assert.equal(female.includes("อัง"), false);
  assert.equal(female.includes("อลิสา"), true);
  assert.equal(male.includes("อัง"), false);
  assert.equal(families.includes("อัง"), false);
  assert.equal(fullName(20), "อัง นาคินทร์");
  for (const size of [19, 20, 100, 20000]) {
    let count = 0;
    for (let n = 1; n <= size; n += 1) {
      if (fullName(n) === "อัง นาคินทร์") count += 1;
    }
    assert.equal(count, size >= 20 ? 1 : 0, `seed size ${size}`);
  }
});
