// Customer 360 name search. The index is built by community mongot.
// lucene.thai is the same analyzer the Atlas Local demo used.

export const NAME_SEARCH_INDEX = "customer360_name_th";
export const NAME_SEARCH_ANALYZER = "lucene.thai";

export function nameSearchIndex(analyzer = NAME_SEARCH_ANALYZER) {
  return {
    name: NAME_SEARCH_INDEX,
    definition: {
      mappings: {
        dynamic: false,
        fields: {
          name: { type: "string", analyzer },
        },
      },
    },
  };
}

export function nameSearchPipeline(query) {
  return [
    {
      $search: {
        index: NAME_SEARCH_INDEX,
        text: { query, path: "name" },
      },
    },
    { $limit: 8 },
  ];
}

// The seed repeats Thai names. The demo follows one สุภา, so when the query
// is part of her name she is the first row the agent sees.
export function withPersonaFirst(customers, persona, limit = 8) {
  if (!persona?.accountId) return (customers || []).slice(0, limit);
  const others = (customers || []).filter((customer) => customer.accountId !== persona.accountId);
  return [persona, ...others].slice(0, limit);
}
