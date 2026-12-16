// A queue can tell us how much work remains, not whether a purchase was lost.
export function queueSummary(groups) {
  if (!groups) {
    return {
      unavailable: true, accepted: null, synced: null, retrying: null,
      pending: null, unclassified: null, lost: null,
    };
  }
  const counts = { accepted: 0, synced: 0, retrying: 0, pending: 0, unclassified: 0, lost: null };
  for (const { _id, count } of groups) {
    counts.accepted += count;
    if (_id === "DONE") counts.synced += count;
    else if (_id === "RETRYING") counts.retrying += count;
    else if (_id === "PENDING") counts.pending += count;
    else counts.unclassified += count;
  }
  return counts;
}

// Preserve the original status-only helper's API for callers using event arrays.
// Its legacy "lost" field means unclassified, not independently verified loss.
export function orderCounts(events) {
  const counts = queueSummary((events || []).map(({ status }) => ({ _id: status, count: 1 })));
  const { unclassified, ...summary } = counts;
  return { ...summary, lost: unclassified };
}

export function containerName(host) {
  const name = String(host || "").split(":")[0];
  if (name === "oracle") return "telco-odl-oracle";
  if (/^mongo[1-4]$/.test(name)) return `telco-odl-${name}`;
  return null;
}

export function primaryMember(status) {
  return (status?.members || []).find((member) => member.stateStr === "PRIMARY") || null;
}

// The fourth node adds read capacity. It does not vote and it cannot be elected,
// so the three voting members stay an odd number.
export function configWithNode(config, host) {
  const members = (config?.members || []).map((member) => ({ ...member }));
  const existing = members.find((member) => member.host === host);
  if (existing) {
    if (existing.priority === 0 && existing.votes === 0) return { ...config, members };
    existing.priority = 0;
    existing.votes = 0;
    return { ...config, version: Number(config?.version || 1) + 1, members };
  }
  const id = members.reduce((max, member) => Math.max(max, member._id), -1) + 1;
  members.push({ _id: id, host, priority: 0, votes: 0 });
  return { ...config, version: Number(config?.version || 1) + 1, members };
}

export function downMembers(status) {
  return (status?.members || []).filter((member) => member.health !== 1);
}
