import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;

// One read-only SQL-92 query through the MongoDB JDBC driver.
// The process prints a single JSON object and exits.
public class LegacyQuery {
  public static void main(String[] args) throws Exception {
    Class.forName("com.mongodb.jdbc.MongoDriver");
    String url = System.getenv("JDBC_URI");
    String accountId = args.length > 0 ? args[0] : "CA00000020";
    long started = System.nanoTime();
    String sql = "SELECT name, accountId, accountNo, status FROM customer360 WHERE accountId = '"
      + accountId.replace("'", "") + "'";
    try (Connection connection = DriverManager.getConnection(url);
         Statement statement = connection.createStatement();
         ResultSet rows = statement.executeQuery(sql)) {
      long ms = (System.nanoTime() - started) / 1_000_000L;
      if (!rows.next()) {
        System.out.write("{\"found\":false}\n".getBytes(StandardCharsets.UTF_8));
        return;
      }
      String json = "{\"found\":true"
        + ",\"name\":" + quote(rows.getString("name"))
        + ",\"accountId\":" + quote(rows.getString("accountId"))
        + ",\"accountNo\":" + quote(rows.getString("accountNo"))
        + ",\"status\":" + quote(rows.getString("status"))
        + ",\"ms\":" + ms
        + "}\n";
      System.out.write(json.getBytes(StandardCharsets.UTF_8));
    }
  }

  static String quote(String value) {
    if (value == null) return "null";
    String escaped = value.replace("\\", "\\\\").replace("\"", "\\\"");
    return "\"" + escaped + "\"";
  }
}
