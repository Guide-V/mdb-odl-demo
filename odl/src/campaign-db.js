import oracledb from "oracledb";
import { legacyCustomer } from "./care.js";
import { fromDuality } from "./campaign.js";
import { legacyJoinSql, lookupSql, oracleConnectString, profileSql } from "./legacysql.js";

export function oraclePool() {
  return oracledb.createPool({
    user: "CPDB",
    password: process.env.CPDB_PASSWORD || "Cpdb26ai",
    connectString: oracleConnectString(),
    poolMin: 0, poolMax: 20, poolIncrement: 1, queueTimeout: 5000,
  });
}

export function pooled(pool) {
  return async (fn) => {
    const connection = await pool.getConnection();
    try {
      return await fn(connection);
    } finally {
      await connection.close();
    }
  };
}

const jsonQueries = {
  duality: `SELECT v.data FROM odl_campaign_dv v WHERE v.data."_id".string() = :row_id`,
  snapshot: `SELECT data FROM odl_campaign_snapshot WHERE account_id = :row_id`,
};

export function campaignReaders(withOracle, customer360) {
  return {
    oracle: (id, workload, source) => withOracle(async (connection) => {
      const binds = { row_id: id };
      if (source === "duality" || source === "snapshot") {
        try {
          const { rows } = await connection.execute(jsonQueries[source], binds);
          return rows.length ? fromDuality(rows[0][0]) : null;
        } catch (error) {
          if (error.errorNum !== 942) throw error;
          throw Object.assign(new Error("Run make prepare-oracle to install the optional baselines."), { status: 409 });
        }
      }
      const sql = workload === "legacy" ? legacyJoinSql : workload === "lookup" ? lookupSql : profileSql;
      const { rows } = await connection.execute(sql, binds, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      if (workload !== "lookup") return legacyCustomer(rows);
      const row = rows[0];
      return row && { accountId: row.CA_ID, accountNo: row.CA_NUM, name: row.CA_NAME, status: row.CA_STATUS };
    }),
    async mongo(id, options) {
      const cursor = customer360.find({ _id: id }, options).limit(1);
      const doc = await cursor.next();
      return { doc, node: cursor.server?.description.address ?? null };
    },
  };
}
