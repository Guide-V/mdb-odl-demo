// Seeds the small plan and add-on catalog and its Thai search index.
// The collection lives in telco_odl. No extra container.

import { CATALOG, CATALOG_SEARCH_INDEX, catalogSearchIndex } from "./care.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function ensureCatalog(odl, log = () => {}) {
  const catalog = odl.collection("catalog");
  for (const item of CATALOG) {
    await catalog.replaceOne({ _id: item._id }, item, { upsert: true });
  }
  try {
    await catalog.createSearchIndex(catalogSearchIndex());
    log(`created search index ${CATALOG_SEARCH_INDEX}`);
  } catch (error) {
    const message = String(error.message || error);
    if (!/already exists|IndexAlreadyExists|equivalent index/i.test(message)) throw error;
  }
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    const indexes = await catalog.listSearchIndexes(CATALOG_SEARCH_INDEX).toArray();
    const index = indexes[0];
    if (index && (index.queryable || index.status === "READY")) {
      log(`search index ${CATALOG_SEARCH_INDEX} is ${index.status || "queryable"}`);
      return;
    }
    await sleep(1000);
  }
  throw new Error(`search index ${CATALOG_SEARCH_INDEX} did not become queryable`);
}
