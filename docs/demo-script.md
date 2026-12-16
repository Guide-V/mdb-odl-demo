# Presenter script

Audience: a telco's architects, and the business analysts who feel the pain before they see a diagram.

The screen is split. **Left:** อัง's phone, the self-care app **MyTelco** (an invented brand). **Right:** Architecture. Thai is the default. Keys **1**, **2**, and **3** are the three phases. **0** returns to Live, which is this laptop running phase 3.

Persona: **อัง นาคินทร์**, customer account `CA00000020`. She is already in the seed. Her main line is 5G Max, she has a Family Share line, and account 20 also has fibre. Stay with her for every act.

Time: about 15 minutes. Spend the first five on the campaign, five on document shape and read distribution, then five on recovery. Skip the optional CDC overhead measurement if time is tight.

Before the meeting, run `make prepare-campaign` and `make prepare-oracle` on the local synthetic stack. The latter creates the optional Oracle comparison objects. Refresh the snapshot after source changes. Check `PREFLIGHT_ONLY=1 SOURCES=oracle,duality,snapshot,mongo,secondary make benchmark`. Start with three MongoDB members if you plan a before/after demonstration. Do not remove a member from an existing environment just for the presentation.

Open on **Architecture**. Leave **Under the hood** off. **Both** is the layout. **Her phone** and **Behind the phone** each go full screen if the room wants to lean in.

Do not claim a cost or deployment-time advantage without the customer's numbers. This laptop has no RAC or Data Guard.

Numbers on a laptop are a shape-of-the-work demo, not a benchmark.

Press **1** for phase 1. The switches under the phase buttons start on Oracle.

---

## Phase 1 — Lift and shift, ODL alongside

**Say.** "It's 8 PM. We're sending a 5G offer to our customers. They open the app to check their lines. What happens to the agent already on the phone with a customer? The core app stays on Oracle. We can move each digital channel separately."

### Run the campaign

On **Capacity**, run **Profile and all lines**, **Indexed SQL** versus **Primary**. Check that the responses match. Each path gets the same trace while a separate stream of Oracle joins continues. Check errors, drops and throughput before reading either p95. Repeat at a different rate or in reverse order. Export CSV.

**Say.** "The number I care about is legacy p95. Can we keep serving the app without slowing the CRM?" If there's no measurable difference, say so. The laptop may have enough spare capacity for both.

Try **Account lookup** as the simple control. Then compare **JSON Duality** and **Stored JSON snapshot**. Duality exposes current relational data as a document. A stored copy trades refresh work and freshness for less work at read time. Show the matched response for อัง. For **Profile + billing + loyalty**, explain that both feeds are synthetic fixtures. MongoDB stores them with the account; Oracle paths combine them in application code. There are no simulated network delays.

Return to Architecture, phase 1.

**Point.** Both switches, on Oracle. Then the legacy billing report. Its data age says last night.

**Tap, on the phone.** Home, then **กดรับโปร**.

**Say.** "Both promo paths now do a small indexed lookup. The phone measures the round trip. The demo uses node-oracledb, while the lifted application in the drawing keeps JDBC. Container CPU is not a measure of how close Oracle Free is to its edition limit."

**Takeaway.** The lift does not depend on anyone reading MongoDB. The ODL is being filled. The switch is how a channel tries it, and how they undo that.

---

## Oracle maintenance window

Stay on phase 1. Both switches on Oracle.

**Click.** *When things fail*. **Oracle maintenance window**.

**Say.** "CustomerProfileDB is down for an upgrade, or for the cutover. MyTelco is still pointed at Oracle, so it says it cannot reach the database."

**Flip MyTelco to MongoDB.** Tap Home, the bill, the lines. Search `แพ็กเกจ` or `อัง`.

**Say.** "That channel is now on MongoDB. Home, the bill, the balance, and the lines stay. Thai search stays. The call centre stays if you flip that switch too. She can try to buy the eSIM. The phone says purchases pause. This phase has no outbox yet. Flip MyTelco back to Oracle and the phone cannot reach the database again. At a real cutover, CDC is re-pointed to the new 26ai. The caption says that."

**Click.** **Restore Oracle**. Flip any channel you moved back to Oracle before you leave phase 1.

---

## CDC impact on Oracle

**Click.** *Capacity*. Press **Measure CDC running and paused**.

**Say.** "CDC running, then CDC paused. Oracle CPU, redo per minute, and the join. The difference is running minus paused. CPU is a share of the cores this container may use, from 0 to 100. The proof of value has to set this next to the limits you choose. This card does not project."

**Oracle CPU** is the other card. It is the live share on the same 0 to 100 scale. Say which card you are pointing at.

---

## Phase 2 — Move read paths when ready

**Press 2.**

**Say.** "When a channel is ready, its reads move. The lifted app does not change. The billing report stops waiting for the file. It runs one read-only SQL query through the MongoDB SQL Interface, Enterprise Advanced, over JDBC:"

```sql
SELECT name, accountId, accountNo, status
FROM customer360
WHERE accountId = 'CA00000020'
```

**Say.** "That finds อัง นาคินทร์. The age on the card is the last CDC batch, not the click. On the measured run the query took 328 ms, most of that starting a JVM, and the batch was about 5 minutes old. The file is still last night. The other legacy apps stay on it. MongoDB supports this interface for Tableau and Power BI. Use it for a reporting-style app when that app is ready. The old BI Connector reached end of life in September 2026. We do not use it. The caption is the promise: no code change to the app you just moved."

**Tap.** Claim promo again. Point at her milliseconds, then at Oracle. The CPU under the box is the live share of the cores this container may use.

**Say.** "Same promo. Her read moved. Oracle is still the system of record. We did not ask it to draw the phone."

**Click.** *When things fail*. **Kill primary**. Stay on Architecture, phase 2.

**Say, while the marker moves.** "That was the MongoDB primary. Read the election time and the first successful primary read separately. Count the failed probes. A phone displaying its last screen doesn't tell us whether a new read succeeded."

**Tap.** Bill, then Home. If **กำลังเชื่อมต่อใหม่** appears, let it disappear.

**Click.** **Restore MongoDB**.

Once the member rejoins, click **Pause and resume CDC**. Watch the source state and the version of the first line. Read the phone while the source pauses. Wait for the version to catch up before proceeding. The marker time includes the pause and polling interval, not just replication.

**Tap.** Search, type `แพ็กเกจ` or `อัง`. On the diagram, mongot lights for that search.

**Takeaway.** The new channels are off Oracle's read path. The migrated app is where you left it.

---

## Phase 3 — Y-loading

**Press 3.** The outbox line draws in. Live is the same picture: it is what this laptop is running.

**Say.** "Now the channels write to MongoDB as well. The outbox syncs those writes back. Oracle stays the system of record. That is Y-loading, not a cut-over. The legacy case tool calls the versioned API:"

```bash
curl -s -H "x-api-key: odl-demo" \
  http://localhost:3000/api/v1/customers/CA00000020
```

**Say.** "The same call with no key returns 401. The case tool does not open a database account. The billing report can stay on the SQL Interface. Apps that have not moved stay on the FTP file."

**Click.** **Kill Oracle**.

**Say.** "CustomerProfileDB is down. The waiting count is the outbox. We cannot verify new assets in Oracle yet."

**Tap.** Home. The balance is still there. Add-ons. Buy **อีซิม 5G**.

**Say.** "Activating means RETRYING. The order is committed with her document. Oracle will be told when it comes back."

**Click.** **Restore Oracle**. When the queue drains, press **Reconcile purchases**. Compare customer orders, events and actual Oracle add-ons. Top-ups are not independently verifiable. Treat missing assets or mismatches as a failed check.

**Click.** *Capacity*. Choose indexed SQL and **Secondary reads**, then run the comparison. Press **Add a node** if mongo4 is absent.

**Say.** "A fourth member joins as read-only, with no vote. The voters stay mongo1, mongo2, and mongo3, an odd number, so this node cannot become primary. It adds read capacity. It does not change the election, and it is not sharding."

**Repeat** the same campaign. Read the node counts and optime gaps. Do not promise a throughput gain. Use the separate sharding lab for write distribution.

**Press.** **Add eSIM / 5G add-on** on *What the agent sees* if you want the extra tile. It appears on her phone with no app release and no ALTER TABLE. Come back to Architecture.

---

## Close, still on Architecture

**Press 3** if you moved away. **Say.**

1. "Phase 1 is the lift, with CDC filling an ODL that nobody reads until a channel is flipped. Flip it back the same way."
2. "Phase 2 moves a read path when that channel is ready. The billing report can use the SQL Interface. The other legacy apps stay on the file."
3. "Phase 3 lets those channels write. The outbox keeps Oracle honest until you retire one module at a time."

**Say.** "This laptop is one region. A second region is Data Guard or GoldenGate on the Oracle side, and another replica set on this side. The ODL does not skip that decision. It means you do not have to start there."

The written three steps are still on *The path from here* if someone wants them as a slide. The picture they should remember is the one on Architecture.

---

## Commands behind the beats

`make up-local` starts the stack and waits until the demo can begin. The first run downloads the JDBC driver and the SQL Schema Builder. `./scripts/demo.sh sql` is Oracle SQL*Plus. The MongoDB SQL read and the Customer 360 API are the HTTP calls above. There is no `demo.sh` subcommand for them.

```bash
curl -s "http://localhost:3000/api/legacy/billing?phase=1"
curl -s "http://localhost:3000/api/legacy/billing?phase=2"
```

`phase=1` is the nightly file. `phase=2` is the SQL query. The query string on the screen is the `SELECT` above.

---

## If something misbehaves

| What you see | What to do |
|---|---|
| Phase 1, switch on Oracle, and her phone says it cannot reach the database | Oracle is down and that channel still reads Oracle. Flip the switch to MongoDB. |
| The phone says กำลังเชื่อมต่อใหม่ in phase 2 or 3 | That is the retry. Wait. Do not reload. The last screen stays up. |
| She buys in phase 1 and the banner says purchases pause | There is no outbox yet. Press 3 for the write. |
| Name search is briefly empty after Kill primary | `mongot` is reconnecting to the new primary. Wait a few seconds and search again. The analyzer is still `lucene.thai`. |
| Election takes longer than a few seconds | That is the real election. Read the timer. Do not apologise for it. |
| Activating sits there after Restore Oracle | Check Oracle connectivity, retries and reconciliation. Do not report success until the asset is verified. |
