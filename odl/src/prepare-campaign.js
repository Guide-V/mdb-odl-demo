// Opt-in preparation for existing demo volumes. Neither action runs inside a timed read.
import { oraclePool, pooled } from "./campaign-db.js";
import { enrichment } from "./campaign.js";
import { mongoClient } from "./mongo.js";
import { ODL_DB } from "./tables.js";

const duality = `CREATE JSON RELATIONAL DUALITY VIEW odl_campaign_dv AS
  SELECT JSON {
    '_id': ca.row_id, 'name': ca.name, 'accountNo': ca.account_num, 'status': ca.status_cd,
    'billingAccounts': [
      SELECT JSON {
        'rowId': ba.row_id, 'name': ba.name, 'accountNo': ba.account_num, 'status': ba.status_cd,
        'profiles': [
          SELECT JSON { 'rowId': bp.row_id, 'billCycle': bp.bill_cycle, 'paymentMethod': bp.payment_method }
          FROM cp_bill_profile bp WHERE bp.account_id = ba.row_id
        ],
        'serviceAccounts': [
          SELECT JSON {
            'rowId': sa.row_id, 'name': sa.name, 'accountNo': sa.account_num, 'status': sa.status_cd,
            'assets': [
              SELECT JSON { 'rowId': ai.row_id, 'msisdn': ai.msisdn, 'status': ai.status_cd,
                            'productName': ai.product_name }
              FROM cp_asset_instance ai WHERE ai.service_account_id = sa.row_id
            ]
          } FROM cp_account sa WHERE sa.parent_row_id = ba.row_id
        ]
      } FROM cp_account ba WHERE ba.parent_row_id = ca.row_id
    ]
  } FROM cp_account ca WHERE ca.account_type = 'Customer' WITH CHECK OPTION`;

async function prepareOracle(connection) {
  const { rows } = await connection.execute(`SELECT object_name FROM user_objects
    WHERE object_name IN ('ODL_CAMPAIGN_DV', 'ODL_CAMPAIGN_SNAPSHOT')`);
  const installed = new Set(rows.flat());
  if (!installed.has("ODL_CAMPAIGN_DV")) await connection.execute(duality);
  if (!installed.has("ODL_CAMPAIGN_SNAPSHOT")) {
    await connection.execute(`CREATE TABLE odl_campaign_snapshot (
      account_id VARCHAR2(15) PRIMARY KEY, data JSON NOT NULL, captured_at TIMESTAMP NOT NULL)`);
  }
  const result = await connection.execute(`MERGE INTO odl_campaign_snapshot t
    USING (SELECT v.data."_id".string() AS account_id, v.data AS payload FROM odl_campaign_dv v) s
    ON (t.account_id = s.account_id)
    WHEN MATCHED THEN UPDATE SET t.data = s.payload, t.captured_at = SYSTIMESTAMP
    WHEN NOT MATCHED THEN INSERT (account_id, data, captured_at)
      VALUES (s.account_id, s.payload, SYSTIMESTAMP)`);
  await connection.commit();
  console.log(`Oracle Duality installed; refreshed ${result.rowsAffected} JSON snapshots. Re-run after source changes.`);
}

async function prepareMongo(collection) {
  const ids = collection.find({ _id: /^CA[0-9]{8}$/ }, { projection: { _id: 1 } });
  let batch = [], modified = 0;
  for await (const { _id } of ids) {
    batch.push({ updateOne: { filter: { _id }, update: { $set: { campaign: enrichment(_id) } } } });
    if (batch.length === 500) {
      modified += (await collection.bulkWrite(batch)).modifiedCount;
      batch = [];
    }
  }
  if (batch.length) modified += (await collection.bulkWrite(batch)).modifiedCount;
  console.log(`Updated billing and loyalty fixtures on ${modified} customer documents.`);
}

if (process.argv[2] === "oracle") {
  const pool = await oraclePool();
  try { await pooled(pool)(prepareOracle); } finally { await pool.close(0); }
} else if (process.argv[2] === "mongo") {
  const client = mongoClient(process.env.MONGODB_URI);
  try { await prepareMongo(client.db(ODL_DB).collection("customer360")); } finally { await client.close(); }
} else {
  throw new Error("Choose oracle or mongo.");
}
