// The nightly file the legacy apps still read. The timestamp in the file is
// the data age they show. The bytes themselves come from the Oracle join.

function cell(value) {
  const text = value == null ? "" : String(value);
  if (/[",\n]/.test(text)) return `"${text.replaceAll("\"", "\"\"")}"`;
  return text;
}

export function billingCsv(row, exportedAt) {
  const stamp = new Date(exportedAt).toISOString();
  const header = "exported_at,account_id,name,account_no,msisdn,product,status";
  const line = [
    stamp,
    row.accountId || "",
    row.name || "",
    row.accountNo || "",
    row.msisdn || "",
    row.product || "",
    row.status || "",
  ].map(cell).join(",");
  return `${header}\n${line}\n`;
}

function splitCsv(line) {
  const cells = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted && char === "\"" && line[i + 1] === "\"") {
      current += "\"";
      i += 1;
    } else if (char === "\"") {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

export function parseBillingCsv(text) {
  const lines = String(text || "").trim().split(/\n/).filter(Boolean);
  if (lines.length < 2) return null;
  const headers = splitCsv(lines[0]);
  const values = splitCsv(lines[1]);
  const record = {};
  headers.forEach((header, index) => {
    record[header] = values[index] || "";
  });
  const exportedAt = Date.parse(record.exported_at);
  return {
    exportedAt: Number.isFinite(exportedAt) ? new Date(exportedAt).toISOString() : null,
    accountId: record.account_id || null,
    name: record.name || null,
    accountNo: record.account_no || null,
    msisdn: record.msisdn || null,
    product: record.product || null,
    status: record.status || null,
  };
}

export function ageMs(exportedAt, now = Date.now()) {
  const stamp = Date.parse(exportedAt);
  if (!Number.isFinite(stamp)) return null;
  return Math.max(0, now - stamp);
}

// A file produced overnight is what the legacy report calls "last night".
export function ageLabel(ms) {
  if (!Number.isFinite(ms)) return "unknown";
  if (ms >= 8 * 60 * 60 * 1000 && ms < 36 * 60 * 60 * 1000) return "last night";
  if (ms < 60 * 1000) return `${Math.max(0, Math.round(ms / 1000))}s`;
  if (ms < 60 * 60 * 1000) return `${Math.round(ms / 60000)}m`;
  return `${Math.round(ms / 3600000)}h`;
}

export function lastNight(now = new Date()) {
  return new Date(now.getTime() - 14 * 60 * 60 * 1000);
}
