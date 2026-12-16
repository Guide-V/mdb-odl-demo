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
- Ask how much spare capacity the CRM has during a promotion and which freshness limits apply.

## 3. Three phases

1. Lift and shift, with an ODL alongside. Every channel keeps reading Oracle. CDC fills the ODL. A switch moves one channel, and moves it back.
2. Move read paths when a channel is ready. The billing report can use the SQL Interface. The other legacy apps stay on the file.
3. Y-loading. Channels write to MongoDB first. An outbox keeps Oracle current. Legacy modules retire one at a time.

## 4. Phase 1

- The critical app moves. No code changes. Same JDBC driver.
- MyTelco and the call centre start on Oracle. Each switch is independent. Flip one back and that channel reads Oracle again.
- CDC fills `customer360`. Nothing reads it until a switch moves.
- The legacy apps still read last night's billing file from FTP.
- With the switch on Oracle and Oracle down, the phone says it cannot reach the database.
- Flip the switch to MongoDB and the reads stay up. A purchase pauses, because there is no outbox yet.

## 5. What phase 1 does not ask them to decide

- No channel has to leave Oracle for the lift to finish.
- The nightly file is still there for the apps that have not moved.
- Compare the lead time and cost of adding capacity to each design with the customer's team.
- The proof of value measures CDC's effect on Oracle against limits the customer sets.

## 6. Phase 2, when a read path is ready

| | Phase 1 | Phase 2 |
|---|---|---|
| Critical app | Oracle, the driver it already has | Unchanged |
| MyTelco and the call centre | Oracle, until that channel's switch moves | The ODL |
| CDC | Filling `customer360`. No reader yet | The read path |
| Billing report | FTP file from last night | SQL Interface, when that app is ready |
| Other legacy apps | FTP file | Still the FTP file |
| Purchases | Pause. There is no outbox yet | Still no outbox. Phase 3 writes |
| Voters | Oracle RAC or Data Guard | mongo1, mongo2, mongo3. mongo4 is read-only, no vote |

The switch is per channel. Flip it back and that channel reads Oracle again.

The SQL Interface is Enterprise Advanced, JDBC, MongoSQL SQL-92, with a schema from the SQL Schema Builder. MongoDB supports it for Tableau and Power BI. The query on the laptop was:

```sql
SELECT name, accountId, accountNo, status
FROM customer360
WHERE accountId = 'CA00000020'
```

It returned อัง นาคินทร์ in 328 ms. Most of that was starting a JVM. The age was about 5 minutes, the last CDC batch. The old BI Connector reached end of life in September 2026. This path does not use it.

## 7. Phase 3, Y-loading

- Channels write to MongoDB first.
- The outbox syncs those writes back. Oracle stays the system of record.
- Legacy modules retire one at a time.
- The legacy case tool calls `GET /api/v1/customers/{id}` with the key `odl-demo`. No key returns 401.
- The billing report can stay on the SQL Interface.
- Apps that have not moved stay on the FTP file.
- AMP is this write path only.

## 8. Demo

Watch อัง's phone.

- Phase 1: both switches on Oracle, last night's file, CDC quiet beside them.
- The maintenance window: Oracle path cannot reach the database. Flip MyTelco to MongoDB and the reads stay. A purchase pauses. Flip it back.
- CDC impact: the same load, CDC running and CDC paused. CPU, redo per minute, and the join. Running minus paused.
- Oracle CPU: the live share of the cores the container may use. 100 is all of them.
- Phase 2: the SQL query. Phase 3: an add-on while Oracle is down, reconciliation after recovery, then secondary read distribution.

## 9. Measured numbers

Measured on a laptop demo. Not a production benchmark.

- Read the CDC impact card and the capacity card from the run in the room. Oracle CPU is a share of the cores the container may use. 100 is all of them.
- Failover among the three voters is the number on the election timer. mongo4 cannot be elected.
- Read the probe recovery time separately from the election. Verify actual add-on assets after the outbox drains.
- Compare legacy p95 and digital throughput at the same offered rate. Report errors and drops, including runs where Oracle is faster.
- Explain why [Oracle Duality](https://docs.oracle.com/en/database/oracle/oracle-database/26/sqlrf/create-json-relational-duality-view.html) assembles documents on demand, while the snapshot and Customer 360 need refresh work.
- Do not quote a CPU figure from an older one-core scale.

## 10. What you need, and what MongoDB gives

| You need | What this gives |
|---|---|
| One data-access layer in the app you move | Phase 1 keeps that driver. A switch tries the ODL and comes back |
| Log-based CDC | Debezium and Kafka, already a common pair |
| A document for the new channels | Customer 360 |
| SQL for a report that is ready to move | SQL Interface on Enterprise Advanced |
| A key, not a database login, for the next legacy app | `GET /api/v1/customers/{id}` |
| An odd number of voters | mongo1, mongo2, mongo3. The fourth member has no vote |
| Oracle still correct | The outbox, and RAC or Data Guard where you already use them |

## 11. Four-week proof of value

No threshold on this slide. Agree the gates with the customer before week 1.

- Weeks 1–2. CDC on the CPDB tables into `customer360` in staging. No reads switched.
- Week 3. Measure CDC's impact on Oracle: CPU, redo, and the lifted app's join, running and paused.
- Week 4. Flip one read path, the call centre or one billing report on the SQL Interface. Rehearse a maintenance window. Flip the path back.
- Read the laptop numbers as a shape of the work. The decision uses the numbers from those four weeks.
