import { walkLines } from "./care.js";

// Two local fixture feeds, not live billing/loyalty integrations. No artificial latency.
export function enrichment(accountId) {
  const n = Number(accountId.slice(2));
  return {
    billing: { overdue: n % 11 === 0, lastInvoiceThb: 299 + (n % 9) * 100 },
    loyalty: { tier: ["Gold", "Silver", "Member"][n % 3], marketingConsent: n % 7 !== 0 },
  };
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

export function campaignRequest({ source, workload, accountId }) {
  if (!/^CA\d{8}$/.test(accountId) || !["oracle", "mongo", "secondary", "duality", "snapshot"].includes(source)
    || !["lookup", "profile", "eligibility", "legacy", "enriched"].includes(workload)
    || (workload === "legacy" && source !== "oracle")) {
    fail(400, "Choose a supported source, workload and seeded customer ID.");
  }
  return { source, workload, accountId };
}

export function fromDuality(doc) {
  return {
    ...doc, accountId: doc._id,
    billingAccounts: doc.billingAccounts.map(({ profiles, ...billing }) => ({
      ...billing, billingProfile: profiles[0],
    })),
  };
}

function eligibleForRoaming(status, lines) {
  const active = lines.filter((line) => line.status === "Active");
  return status === "Active" && active.some((line) => line.productName?.startsWith("5G "))
    && !active.some((line) => line.productName === "ASEAN roaming");
}

export function campaignResult(doc, workload) {
  const { accountId, accountNo, name, status } = doc;
  const identity = { accountId, accountNo, name, status };
  if (workload === "lookup") return identity;
  const lines = walkLines(doc);
  if (workload === "eligibility") {
    return { accountId, eligible: eligibleForRoaming(status, lines) };
  }
  const profile = { ...identity, lines: lines.sort((a, b) => a.rowId.localeCompare(b.rowId)) };
  if (workload !== "enriched") return profile;
  if (!doc.campaign) fail(409, "Missing fixture feeds. Run make prepare-campaign.");
  const { billing, loyalty } = doc.campaign;
  const roamingOffer = eligibleForRoaming(status, lines) && billing.overdue === false
    && loyalty.marketingConsent === true && ["Silver", "Gold"].includes(loyalty.tier);
  return { ...profile, billing, loyalty, roamingOffer };
}

export async function readCampaign(request, { oracle, mongo }) {
  const { source, workload, accountId } = campaignRequest(request);
  const start = performance.now();
  let doc, node = null;
  if (source === "mongo" || source === "secondary") {
    const projection = workload === "lookup" ? { name: 1, accountId: 1, accountNo: 1, status: 1 } : undefined;
    ({ doc, node } = await mongo(accountId, {
      readPreference: source === "secondary" ? "secondary" : "primary", projection,
    }));
  } else {
    doc = await oracle(accountId, workload, source);
    if (doc && workload === "enriched") doc = { ...doc, campaign: enrichment(accountId) };
  }
  if (!doc) fail(404, "Profile unavailable on this source. Check seed, CDC or snapshot.");
  const result = campaignResult(doc, workload);
  return { source, workload, accountId, result, node, ms: performance.now() - start };
}
