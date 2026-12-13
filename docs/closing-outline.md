# Closing outline

Eleven slides. Say only what the laptop showed. The four-week proof of value has no numeric gate on this page. Those thresholds are agreed with the customer up front.

## 1. Cover

**Modernize without a big bang**

A telco can move one channel at a time. Oracle CustomerProfileDB stays the system of record.

## 2. Today's setup

- Channels hit Oracle.
- A nightly batch exports a file to FTP.
- Ten to twenty legacy apps read that file.
- RAC and Data Guard can scale Oracle and fail it over. Both are real.
- The pain is cost, complexity, and how long that takes before a promo night or a new channel.

## 3. Lift-only, then two phases

1. Lift-only. The critical app moves onto Oracle 26ai, with the Oracle driver it already has. Oracle is the only database.
2. Phase 1. A read-only Operational Data Layer, fed by log-based CDC, beside that app. The lifted app does not change. The track does not gate the 26ai date.
3. Phase 2. Y-loading. Channels write to MongoDB first. An outbox keeps Oracle current. Legacy modules retire one at a time.

## 4. Lift-only

- The critical app moves. No code changes, if data access sits behind one layer the app owns.
- MyTelco and the call centre use JDBC against Oracle.
- The legacy apps still read last night's billing file from FTP.
- On the measured run her join was 132 ms while Oracle was at 96.5 percent CPU.
- When Oracle is down, the phone says it cannot reach the database.

## 5. Why lift-only is not the finish line

- Every new channel still waits on the same database.
- The nightly file is still a day old.
- RAC would absorb a promo night. It would not be ready by Friday.

## 6. Phase 1, beside the lift

| | Lift-only | Phase 1 |
|---|---|---|
| Critical app | Oracle, the app you just moved | Unchanged. Still the Oracle driver |
| New channels | Another Oracle client | Customer 360, one document, behind a feature flag |
| Change feed | Nightly file, or a custom job | Debezium, Kafka, MongoDB |
| Billing report | FTP file from last night | SQL Interface, when that app is ready |
| Other legacy apps | FTP file | Still the FTP file |
| Purchases | The lifted app's own write | Pause. There is no outbox yet |
| Voters | Oracle RAC or Data Guard | mongo1, mongo2, mongo3. mongo4 is read-only, no vote |

If the ODL slips, the 26ai go-live does not move. MyTelco reads switch over with a feature flag. The phase button on the laptop is that flag.

The SQL Interface is Enterprise Advanced, JDBC, MongoSQL SQL-92, with a schema from the SQL Schema Builder. MongoDB supports it for Tableau and Power BI. The query on the laptop was:

```sql
SELECT name, accountId, accountNo, status
FROM customer360
WHERE accountId = 'CA00000020'
```

It returned อัง นาคินทร์ in 328 ms. Most of that was starting a JVM. The age was about 5 minutes, the last CDC batch. The old BI Connector reached end of life in September 2026. This path does not use it.

## 7. Phase 2, Y-loading

- Channels write to MongoDB first.
- The outbox syncs those writes back. Oracle stays the system of record.
- Legacy modules retire one at a time.
- The legacy case tool calls `GET /api/v1/customers/{id}` with the key `odl-demo`. No key returns 401.
- The billing report can stay on the SQL Interface.
- Apps that have not moved stay on the FTP file.
- AMP is this write path only.

## 8. Demo

Watch อัง's phone.

- Lift-only: the join, the hot Oracle box, last night's file, and a phone that cannot reach Oracle when Oracle is down.
- Phase 1: the same promo on the ODL, the SQL query, the election, Thai search, and a maintenance window where reads continue and a purchase pauses.
- The peak-night card: Oracle CPU with the spike on Oracle, minus Oracle CPU with the spike on the ODL.
- Phase 2: an add-on while Oracle is down, 0 lost, a fourth read-only member.

## 9. Measured numbers

Measured on a laptop demo. Not a production benchmark.

- Her ODL read was 10 ms. The Oracle join, under the same spike, was 132 ms at 96.5 percent CPU.
- Failover among the three voters took 4.1 seconds. mongo4 cannot be elected.
- Lost stayed 0 while Oracle was down and after it returned.
- One extra node, read-only, no vote, took a share of the reads.

## 10. What you need, and what MongoDB gives

| You need | What this gives |
|---|---|
| One data-access layer in the app you move | The lift has something for phase 1 to sit beside |
| Log-based CDC | Debezium and Kafka, already a common pair |
| A document for the new channels | Customer 360 |
| SQL for a report that is ready to move | SQL Interface on Enterprise Advanced |
| A key, not a database login, for the next legacy app | `GET /api/v1/customers/{id}` |
| An odd number of voters | mongo1, mongo2, mongo3. The fourth member has no vote |
| Oracle still correct | The outbox, and RAC or Data Guard where you already use them |

## 11. Four-week proof of value

No threshold on this slide. Agree the gates with the customer before week 1.

- Weeks 1–2. CDC on the CPDB tables into `customer360` in staging.
- Week 3. Replay a promo-night read load. Measure the Oracle CPU freed, the same subtraction the peak-night card does.
- Week 4. Rehearse a maintenance window with MyTelco, the call centre, and one billing report on the SQL Interface.
- Read the laptop numbers as a shape of the work. The decision uses the numbers from those four weeks.
