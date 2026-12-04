// Oracle statements for the write-back and the legacy 8-join read.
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

export const legacyJoinSql = `SELECT
  ca.row_id AS ca_id, ca.account_num AS ca_num, ca.name AS ca_name, ca.national_id,
  ba.row_id AS ba_id, ba.account_num AS ba_num,
  bp.bill_cycle, bp.payment_method,
  sa.row_id AS sa_id, sa.account_num AS sa_num,
  ai.row_id AS asset_id, ai.msisdn, ai.status_cd AS asset_status, ai.product_name,
  cad.addr_line1, cad.subdistrict_th, cad.district_th, cad.province_th, cad.zipcode
FROM cp_account ca
JOIN cp_account ba ON ba.parent_row_id = ca.row_id AND ba.account_type = 'Billing'
JOIN cp_bill_profile bp ON bp.account_id = ba.row_id
JOIN cp_account sa ON sa.parent_row_id = ba.row_id AND sa.account_type = 'Service'
JOIN cp_asset_instance ai ON ai.service_account_id = sa.row_id
JOIN cp_accnt_addr cal ON cal.account_id = ca.row_id AND cal.addr_type_cd = 'Primary'
JOIN cp_address cad ON cad.row_id = cal.address_id
JOIN cp_zipcode z ON z.zipcode = cad.zipcode
WHERE ca.row_id = :row_id AND ca.account_type = 'Customer'`;

export const updateAssetSql = `UPDATE cp_asset_instance
SET status_cd = :status_cd,
    modification_num = modification_num + 1,
    last_upd = SYSDATE
WHERE row_id = :row_id`;

export function bindsFor(row, columns) {
  const binds = {};
  for (const column of columns) binds[column.toLowerCase()] = row[column] ?? null;
  return binds;
}
