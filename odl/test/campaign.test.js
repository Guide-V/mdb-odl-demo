import test from "node:test";
import assert from "node:assert/strict";
import { legacyCustomer } from "../src/care.js";
import { campaignResult, campaignRequest, fromDuality, readCampaign, enrichment } from "../src/campaign.js";

const accountId = "CA00000020";
const row = {
  CA_ID: accountId, CA_NUM: "4", CA_NAME: "อัง", CA_STATUS: "Active",
  BA_ID: "b", BA_NUM: "5", SA_ID: "s", SA_NUM: "6", BILL_CYCLE: "21",
  PAYMENT_METHOD: "Card", ASSET_ID: "a", ASSET_STATUS: "Active",
  MSISDN: "080", PRODUCT_NAME: "5G Max",
};
const asset = { rowId: "a", msisdn: "080", productName: "5G Max", status: "Active" };
const stored = {
  accountId, name: "อัง", accountNo: "4", status: "Active",
  billingAccounts: [{ rowId: "b", accountNo: "5", billingProfile: { billCycle: "21", paymentMethod: "Card" },
    serviceAccounts: [{ rowId: "s", accountNo: "6", assets: [asset] }] }],
};

test("SQL rows, a Duality view and a persisted profile return the same business fields", () => {
  const dual = fromDuality({ _id: accountId, name: "อัง", accountNo: "4", status: "Active",
    billingAccounts: [{ rowId: "b", accountNo: "5", profiles: [stored.billingAccounts[0].billingProfile],
      serviceAccounts: stored.billingAccounts[0].serviceAccounts }] });
  for (const workload of ["lookup", "profile", "eligibility"]) {
    const expected = campaignResult(stored, workload);
    assert.deepEqual(campaignResult(legacyCustomer([row]), workload), expected);
    assert.deepEqual(campaignResult(dual, workload), expected);
  }
  assert.equal(campaignResult(stored, "profile").lines[0].paymentMethod, "Card");
  assert.equal(campaignResult(stored, "eligibility").eligible, true);
  assert.equal(campaignResult(legacyCustomer([{ ...row, ASSET_STATUS: "Inactive" }]), "eligibility").eligible, false);
});

test("eligibility excludes existing roaming; order of returned rows does not change a profile", () => {
  const roaming = { ...row, ASSET_ID: "z", PRODUCT_NAME: "ASEAN roaming" };
  const customer = legacyCustomer([roaming, row]);
  assert.equal(campaignResult(customer, "eligibility").eligible, false);
  assert.deepEqual(campaignResult(customer, "profile"), campaignResult(legacyCustomer([row, roaming]), "profile"));
});

test("enriched profiles require precomputed data on the ODL and match request-time composition", async () => {
  const req = { accountId, workload: "enriched" };
  const oracle = async () => stored;
  const mongo = async () => ({ doc: stored });
  await assert.rejects(readCampaign({ ...req, source: "mongo" }, { mongo }), /prepare-campaign/);
  const precomputed = async () => ({ doc: { ...stored, campaign: enrichment(accountId) } });
  const a = await readCampaign({ ...req, source: "oracle" }, { oracle });
  const b = await readCampaign({ ...req, source: "mongo" }, { mongo: precomputed });
  assert.deepEqual(a.result, b.result);
  assert.ok(a.result.loyalty.tier);
});

test("the enriched offer needs service eligibility, consent, a current bill and a qualifying tier", () => {
  const billing = { overdue: false };
  const loyalty = { marketingConsent: true, tier: "Gold" };
  const qualifies = (override) => campaignResult({
    ...stored, campaign: { billing, loyalty, ...override },
  }, "enriched").roamingOffer;
  assert.equal(qualifies({}), true);
  assert.equal(qualifies({ billing: { overdue: true } }), false);
  assert.equal(qualifies({ loyalty: { ...loyalty, marketingConsent: false } }), false);
  assert.equal(qualifies({ loyalty: { ...loyalty, tier: "Member" } }), false);
});

test("routing is explicit and secondary mode reports the actual selected node", async () => {
  const req = { source: "secondary", workload: "lookup", accountId };
  assert.deepEqual(campaignRequest(req), req);
  for (const change of [{ accountId: "x" }, { source: "any" }, { workload: "legacy" }, { workload: "x" }]) {
    assert.throws(() => campaignRequest({ ...req, ...change }), { status: 400 });
  }
  const result = await readCampaign(req, { mongo: async (id, options) => {
    assert.equal(id, accountId);
    assert.equal(options.readPreference, "secondary");
    assert.equal(options.projection.name, 1);
    return { doc: stored, node: "mongo4:27017" };
  } });
  assert.equal(result.node, "mongo4:27017");
  assert.deepEqual(result.result, { accountId, name: "อัง", accountNo: "4", status: "Active" });
  await assert.rejects(readCampaign(req, { mongo: async () => ({ doc: null }) }), { status: 404 });
});
