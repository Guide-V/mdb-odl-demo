# Presenter script

Audience: a telco's architects, and the business analysts who feel the pain before they see a diagram.

The screen is split. **Left:** อัง's phone, the self-care app **MyTelco** (an invented brand). **Right:** Architecture. Thai is the default. Keys **1**, **2**, and **3** are the three phases. **0** returns to Live, which is this laptop running phase 3.

Persona: **อัง นาคินทร์**, customer account `CA00000020`. She is already in the seed. Her main line is 5G Max, she has a Family Share line, and account 20 also has fibre. Stay with her for every act.

Time: about 15 minutes live. The short recording is the same path with the waits cut.

Open on **Architecture**. Leave **Under the hood** off. **Both** is the layout. **Her phone** and **Behind the phone** each go full screen if the room wants to lean in.

Be fair about Oracle. RAC and Data Guard exist. The claim is cost, complexity, and time to scale, never "Oracle can't".

Numbers on a laptop are a shape-of-the-work demo, not a benchmark.

Press **1** for phase 1. The switches under the phase buttons start on Oracle.

---

## Phase 1 — Lift and shift, ODL alongside

**Say.** "They already decided the first move. The critical app goes to Oracle 26ai, with the driver it has today. No code change. The lifted app and every channel keep reading Oracle. CDC fills an operational data layer beside that, and nothing reads it until you flip a channel. MyTelco has a switch. The call centre has its own. Each one starts on Oracle. Flip one, and flip it back. The other stays. The 10 to 20 legacy apps still read last night's billing file."

**Point.** Both switches, on Oracle. Then the legacy billing report. Its data age says last night.

**Click.** *Peak night*. Press **Start the spike**. Leave the reads on Oracle. Come back to **Architecture**. It should still be phase 1, switches still on Oracle.

**Tap, on the phone.** Home, then **กดรับโปร**.

**Say, pointing at her milliseconds, then at the Oracle box.** "That number is the join, on the JDBC driver they already have. The CPU on the box is a share of the cores this container may use. 100 would be all of them. RAC would absorb a night like this. It would not be ready by Friday. The billing report is still last night's file."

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

**Click.** *Peak night*. Leave the spike on Oracle, so the load is the same for both windows. Press **Measure CDC running and paused**.

**Say.** "Same load. CDC running, then CDC paused. Oracle CPU, redo per minute, and the join. The difference is running minus paused. The proof of value has to set this next to the limits you choose. This card does not project."

**Oracle capacity freed** is the other card. It is the spike on Oracle minus the spike on the ODL, on the same 0 to 100 scale. Say which card you are pointing at.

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

**Tap.** Claim promo again. Point at the new, smaller number, then at Oracle, which is still hot if the spike is still on the 8-join.

**Say.** "Same promo. Her read moved. Oracle is still doing the legacy work. We did not ask it to draw the phone."

**Click.** **Serve this spike from the ODL** if you want the room to see Oracle's CPU fall. You can leave the spike on Oracle instead. Say which one you did.

**Click.** *When things fail*. **Kill primary**. Stay on Architecture, phase 2.

**Say, while the marker moves.** "That was the MongoDB primary. The number is the election. Her phone did not get an error page. Oracle does this too, with RAC or Data Guard. This is three containers, not a project."

**Tap.** Bill, then Home. If **กำลังเชื่อมต่อใหม่** appears, let it disappear.

**Click.** **Restore MongoDB**.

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

**Say.** "CustomerProfileDB is down. The write-back line is dashed. The waiting count is the outbox. Lost stays at zero."

**Tap.** Home. The balance is still there. Add-ons. Buy **อีซิม 5G**.

**Say.** "Activating means RETRYING. The order is committed with her document. Oracle will be told when it comes back."

**Click.** **Restore Oracle**. Stay on Architecture. The count drains. The line goes solid. 0 lost does not move. Her chip flips to active with no reload.

**Click.** *Peak night*. If the spike is not already on the ODL, press **Serve this spike from the ODL**. Press **Add a node**.

**Say.** "A fourth member joins as read-only, with no vote. The voters stay mongo1, mongo2, and mongo3, an odd number, so this node cannot become primary. It adds read capacity. It does not change the election, and it is not sharding."

**Tap.** Claim promo again. She is still fast.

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
| Spike button says lite mode | The stack was started with `./scripts/demo.sh up --lite`. Phase 1 and 2 still draw. The CPU number stays hidden because the spike is not running. Restart without `--lite` for the promo night. |
| Election takes longer than a few seconds | That is the real election. Read the timer. Do not apologise for it. |
| Activating sits there after Restore Oracle | Oracle's listener is still opening. Leave the chip on screen. Lost stays 0. It flips to active with no reload. |
