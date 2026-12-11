// Accepted orders are outbox documents. Lost is whatever is neither
// synced, waiting, nor queued. The drills exist to keep that at zero.

export function orderCounts(events) {
  let synced = 0;
  let retrying = 0;
  let pending = 0;
  for (const event of events || []) {
    if (event.status === "DONE") synced += 1;
    else if (event.status === "RETRYING") retrying += 1;
    else if (event.status === "PENDING") pending += 1;
  }
  const accepted = (events || []).length;
  return {
    accepted,
    synced,
    retrying,
    pending,
    lost: accepted - synced - retrying - pending,
  };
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

export function downMembers(status) {
  return (status?.members || []).filter((member) => member.health !== 1);
}
