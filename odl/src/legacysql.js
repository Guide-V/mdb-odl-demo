// Oracle statements for the write-back and the legacy profile read.
// Column lists are the ones Create Account writes. The unit test checks that
// every listed column appears in the matching MERGE.

export const ADDRESS_COLUMNS = [
  "ROW_ID", "ADDR_LINE1", "SUBDISTRICT_TH", "DISTRICT_TH", "PROVINCE_TH",
  "ZIPCODE", "COUNTRY_CD", "MODIFICATION_NUM", "CREATED", "LAST_UPD",
  "CREATED_BY", "LAST_UPD_BY",
];

export const ACCOUNT_COLUMNS = [
  "ROW_ID", "ACCOUNT_NUM", "ACCOUNT_TYPE", "PARENT_ROW_ID", "ROOT_ROW_ID",
  "FIRST_NAME", "LAST_NAME", "NAME", "NATIONAL_ID", "STATUS_CD", "CURRENCY_CD",
  "MODIFICATION_NUM", "CREATED", "LAST_UPD", "CREATED_BY", "LAST_UPD_BY",
];

export const LINK_COLUMNS = [
  "ROW_ID", "ACCOUNT_ID", "ADDRESS_ID", "ADDR_TYPE_CD", "MODIFICATION_NUM",
  "CREATED", "LAST_UPD",
];

export const ASSET_COLUMNS = [
  "ROW_ID", "SERVICE_ACCOUNT_ID", "ASSET_NUM", "MSISDN", "STATUS_CD",
  "PRODUCT_NAME", "MODIFICATION_NUM", "CREATED", "LAST_UPD",
];

function mergeSql(table, columns, key) {
  const select = columns.map((column) => `:${column.toLowerCase()} AS ${column.toLowerCase()}`).join(", ");
  const update = columns
    .filter((column) => column !== key)
    .map((column) => `t.${column.toLowerCase()} = s.${column.toLowerCase()}`)
    .join(", ");
  const insertCols = columns.map((column) => column.toLowerCase()).join(", ");
  const insertVals = columns.map((column) => `s.${column.toLowerCase()}`).join(", ");
  return `MERGE INTO ${table} t
USING (SELECT ${select} FROM dual) s
ON (t.${key.toLowerCase()} = s.${key.toLowerCase()})
WHEN MATCHED THEN UPDATE SET ${update}
WHEN NOT MATCHED THEN INSERT (${insertCols}) VALUES (${insertVals})`;
}

export const mergeAddressSql = mergeSql("CP_ADDRESS", ADDRESS_COLUMNS, "ROW_ID");
export const mergeAccountSql = mergeSql("CP_ACCOUNT", ACCOUNT_COLUMNS, "ROW_ID");
export const mergeLinkSql = mergeSql("CP_ACCNT_ADDR", LINK_COLUMNS, "ROW_ID");
export const mergeAssetSql = mergeSql("CP_ASSET_INSTANCE", ASSET_COLUMNS, "ROW_ID");

export const touchAssetSql = `UPDATE cp_asset_instance
SET modification_num = modification_num + 1,
    last_upd = SYSDATE
WHERE row_id = :row_id`;

const identity = `ca.row_id AS ca_id, ca.account_num AS ca_num, ca.name AS ca_name, ca.status_cd AS ca_status`;
const customerFilter = `WHERE ca.row_id = :row_id AND ca.account_type = 'Customer'`;
export const lookupSql = `SELECT ${identity} FROM cp_account ca ${customerFilter}`;

const lineFields = `
  ba.row_id AS ba_id, ba.account_num AS ba_num,
  bp.bill_cycle, bp.payment_method,
  sa.row_id AS sa_id, sa.account_num AS sa_num,
  ai.row_id AS asset_id, ai.msisdn, ai.status_cd AS asset_status, ai.product_name`;
const lineJoins = `FROM cp_account ca
JOIN cp_account ba ON ba.parent_row_id = ca.row_id AND ba.account_type = 'Billing'
JOIN cp_bill_profile bp ON bp.account_id = ba.row_id
JOIN cp_account sa ON sa.parent_row_id = ba.row_id AND sa.account_type = 'Service'
JOIN cp_asset_instance ai ON ai.service_account_id = sa.row_id`;

export const profileSql = `SELECT ${identity}, ${lineFields} ${lineJoins} ${customerFilter}`;
export const legacyJoinSql = `SELECT ${identity}, ca.national_id, ${lineFields},
  cad.addr_line1, cad.subdistrict_th, cad.district_th, cad.province_th, cad.zipcode
${lineJoins}
JOIN cp_accnt_addr cal ON cal.account_id = ca.row_id AND cal.addr_type_cd = 'Primary'
JOIN cp_address cad ON cad.row_id = cal.address_id
JOIN cp_zipcode z ON z.zipcode = cad.zipcode
${customerFilter}`;

export const accountTreeSql = `SELECT row_id, account_type, account_num, name, status_cd, parent_row_id
FROM cp_account
WHERE row_id = :row_id OR root_row_id = :row_id
ORDER BY account_type, row_id`;

export const addressTreeSql = `SELECT d.row_id, d.addr_line1, d.subdistrict_th, d.district_th, d.province_th, d.zipcode
FROM cp_address d
WHERE d.row_id IN (
  SELECT l.address_id
    FROM cp_accnt_addr l
    JOIN cp_account a ON a.row_id = l.account_id
   WHERE a.row_id = :row_id OR a.root_row_id = :row_id
)
ORDER BY d.row_id`;

export const linkTreeSql = `SELECT l.row_id, l.account_id, l.address_id, l.addr_type_cd
FROM cp_accnt_addr l
JOIN cp_account a ON a.row_id = l.account_id
WHERE a.row_id = :row_id OR a.root_row_id = :row_id
ORDER BY l.row_id`;

export const zipTreeSql = `SELECT DISTINCT z.zipcode, z.subdistrict_th, z.district_th, z.province_th
FROM cp_zipcode z
JOIN cp_address d ON d.zipcode = z.zipcode
WHERE d.row_id IN (
  SELECT l.address_id
    FROM cp_accnt_addr l
    JOIN cp_account a ON a.row_id = l.account_id
   WHERE a.row_id = :row_id OR a.root_row_id = :row_id
)
ORDER BY z.zipcode`;

export const billTreeSql = `SELECT bp.row_id, bp.account_id, bp.bill_cycle, bp.payment_method, bp.bill_lang
FROM cp_bill_profile bp
JOIN cp_account a ON a.row_id = bp.account_id
WHERE a.row_id = :row_id OR a.root_row_id = :row_id
ORDER BY bp.row_id`;

export const assetTreeSql = `SELECT ai.row_id, ai.service_account_id, ai.msisdn, ai.status_cd, ai.product_name
FROM cp_asset_instance ai
JOIN cp_account sa ON sa.row_id = ai.service_account_id
WHERE sa.row_id = :row_id OR sa.root_row_id = :row_id
ORDER BY ai.row_id`;

export const updateAssetSql = `UPDATE cp_asset_instance
SET status_cd = :status_cd,
    modification_num = modification_num + 1,
    last_upd = SYSDATE
WHERE row_id = :row_id`;

export function oracleConnectString(base = process.env.ORACLE_CONNECT_STRING || "oracle:1521/FREEPDB1") {
  if (String(base).startsWith("(")) return base;
  const [hostPort, service = "FREEPDB1"] = String(base).split("/");
  const [host, port = "1521"] = hostPort.split(":");
  return `(DESCRIPTION=(CONNECT_TIMEOUT=3)(TRANSPORT_CONNECT_TIMEOUT=2)(ADDRESS=(PROTOCOL=TCP)(HOST=${host})(PORT=${port}))(CONNECT_DATA=(SERVICE_NAME=${service})))`;
}

export function bindsFor(row, columns) {
  const binds = {};
  for (const column of columns) binds[column.toLowerCase()] = row[column] ?? null;
  return binds;
}
