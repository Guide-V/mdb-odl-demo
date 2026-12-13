# Closing outline

Eleven slides. Say only what the laptop showed. Timeline and owners for a pilot are still to be decided.

## 1. Cover

**Modernize without a big bang**

A telco can move one channel at a time. Oracle CustomerProfileDB stays the system of record.

## 2. Today's setup

- Channels hit Oracle.
- A nightly batch exports a file to FTP.
- Ten to twenty legacy apps read that file.
- RAC and Data Guard can scale Oracle and fail it over. Both are real.
- The pain is cost, complexity, and how long that takes before a promo night or a new channel.

## 3. Three phases

1. Lift and shift the critical app onto Oracle 26ai, with the Oracle driver it already has.
2. A read-only Operational Data Layer, fed by log-based CDC. The migrated app does not change.
3. Y-loading. Channels write to MongoDB first. An outbox keeps Oracle current.

## 4. Phase 1

- The critical app moves. No code changes, if data access sits behind one layer the app owns.
- MyTelco and the call centre use JDBC against Oracle.
- The legacy apps still read last night's billing file from FTP.
- On the measured run her join was 132 ms while Oracle was at 96.5 percent CPU.

## 5. Why phase 1 is not the finish line

- Every new channel still waits on the same database.
- The nightly file is still a day old.
- RAC would absorb a promo night. It would not be ready by Friday.

## 6. Today and phase 2

| | Today | Phase 2 |
|---|---|---|
| Critical app | Oracle, or the app you just moved | Unchanged. Still the Oracle driver |
| New channels | Another Oracle client | Customer 360, one document |
| Change feed | Nightly file, or a custom job | Debezium, Kafka, MongoDB |
| Billing report | FTP file from last night | SQL Interface, when that app is ready |
| Other legacy apps | FTP file | Still the FTP file |
| Voters | Oracle RAC or Data Guard | mongo1, mongo2, mongo3. mongo4 is read-only, no vote |

The SQL Interface is Enterprise Advanced, JDBC, MongoSQL SQL-92, with a schema from the SQL Schema Builder. MongoDB supports it for Tableau and Power BI. The query on the laptop was:

```sql
SELECT name, accountId, accountNo, status
FROM customer360
WHERE accountId = 'CA00000020'
```

It returned อัง นาคินทร์ in 328 ms. Most of that was starting a JVM. The age was about 5 minutes, the last CDC batch. The old BI Connector reached end of life in September 2026. This path does not use it.

## 7. Y-loading

- Channels write to MongoDB first.
- The outbox syncs those writes back. Oracle stays the system of record.
- The legacy case tool calls `GET /api/v1/customers/{id}` with the key `odl-demo`. No key returns 401.
- The billing report can stay on the SQL Interface.
- Apps that have not moved stay on the FTP file.

## 8. Demo

Watch อัง's phone.

- Phase 1: the join, the hot Oracle box, last night's file.
- Phase 2: the same promo on the ODL, the SQL query, the election, Thai search.
- Phase 3: an add-on while Oracle is down, 0 lost, a fourth read-only member.

## 9. Measured numbers

Measured on a laptop demo. Not a production benchmark.

- Her ODL read was 10 ms. The Oracle join, under the same spike, was 132 ms at 96.5 percent CPU.
- Failover among the three voters took 4.1 seconds. mongo4 cannot be elected.
- Lost stayed 0 while Oracle was down and after it returned.
- One extra node, read-only, no vote, took a share of the reads.

## 10. What you need, and what MongoDB gives

| You need | What this gives |
|---|---|
| One data-access layer in the app you move | Phase 1 has something to attach to |
| Log-based CDC | Debezium and Kafka, already a common pair |
| A document for the new channels | Customer 360 |
| SQL for a report that is ready to move | SQL Interface on Enterprise Advanced |
| A key, not a database login, for the next legacy app | `GET /api/v1/customers/{id}` |
| An odd number of voters | mongo1, mongo2, mongo3. The fourth member has no vote |
| Oracle still correct | The outbox, and RAC or Data Guard where you already use them |

## 11. Pilot

Timeline and owners are still to be decided.

- One reporting-style app, off the FTP file, onto the SQL Interface.
- One write, through the outbox, with Oracle still the system of record.
- Read the laptop numbers as a shape of the work. Take production numbers from the pilot.
