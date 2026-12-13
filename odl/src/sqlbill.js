// Runs one read-only query through the MongoDB SQL Interface JDBC driver.
import { spawn } from "node:child_process";

export function jdbcUri(mongoUri, database = "telco_odl") {
  const raw = String(mongoUri || "").replace(/^jdbc:/, "");
  const match = raw.match(/^(mongodb(?:\+srv)?:\/\/[^/?]*)(\/[^?]*)?(\?.*)?$/);
  if (!match) throw new Error("MongoDB URI is missing");
  const path = match[2] && match[2] !== "/" ? match[2] : `/${database}`;
  return `jdbc:${match[1]}${path}${match[3] || ""}`;
}

export function queryBillingSql({
  uri,
  accountId = "CA00000020",
  javaBin = process.env.JAVA_BIN || "java",
  classpath = process.env.SQL_CLASSPATH || "/opt/odl/sql:/opt/odl/sql/mongodb-jdbc-4.0.3-all.jar",
} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(javaBin, [
      "-Xmx128m",
      "-Dfile.encoding=UTF-8",
      "-cp",
      classpath,
      "LegacyQuery",
      accountId,
    ], {
      env: { ...process.env, JDBC_URI: jdbcUri(uri) },
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      const line = out.trim().split("\n").filter(Boolean).pop();
      if (code !== 0 || !line) {
        reject(new Error(err.trim() || out.trim() || `SQL query exited ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(line));
      } catch (error) {
        reject(new Error(`SQL query did not return JSON: ${line}`));
      }
    });
  });
}
