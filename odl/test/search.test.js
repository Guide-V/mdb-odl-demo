import assert from "node:assert/strict";
import test from "node:test";
import { NAME_SEARCH_ANALYZER, NAME_SEARCH_INDEX, nameSearchIndex, nameSearchPipeline, withPersonaFirst } from "../src/search.js";

test("name search uses the Thai analyzer index and does not fall back to a regex", () => {
  const index = nameSearchIndex();
  assert.equal(index.name, NAME_SEARCH_INDEX);
  assert.equal(index.definition.mappings.fields.name.analyzer, NAME_SEARCH_ANALYZER);
  assert.equal(NAME_SEARCH_ANALYZER, "lucene.thai");
  const pipeline = nameSearchPipeline("สุภา");
  assert.equal(pipeline[0].$search.index, NAME_SEARCH_INDEX);
  assert.equal(pipeline[0].$search.text.query, "สุภา");
  assert.equal(pipeline[0].$search.text.path, "name");
  assert.equal(JSON.stringify(pipeline).includes("$regex"), false);
});

test("the demo persona stays first when her name matches", () => {
  const persona = { accountId: "CA00000020", name: "สุภา นาคินทร์" };
  const ranked = withPersonaFirst([
    { accountId: "CA00000080", name: "สุภา นาคินทร์" },
    persona,
    { accountId: "CA00000140", name: "สุภา นาคินทร์" },
  ], persona);
  assert.equal(ranked[0].accountId, "CA00000020");
  assert.equal(ranked.length, 3);
  assert.equal(withPersonaFirst([{ accountId: "CA1" }], null)[0].accountId, "CA1");
});
