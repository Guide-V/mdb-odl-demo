# Presenter script

Audience: a telco's architects, and the business analysts who feel the pain before they see a diagram.

The screen is split. **Left:** อัง's phone, the self-care app **MyTelco** (an invented brand). **Right:** Architecture. Thai is the default. Key **1** is Lift-only, **2** is Phase 1, **3** is Phase 2. **0** returns to Live, which is this laptop running phase 2.

Persona: **อัง นาคินทร์**, customer account `CA00000020`. She is already in the seed. Her main line is 5G Max, she has a Family Share line, and account 20 also has fibre. Stay with her for every act.

Time: about 15 minutes live. The short recording is the same path with the waits cut.

Open on **Architecture**. Leave **Under the hood** off. **Both** is the layout. **Her phone** and **Behind the phone** each go full screen if the room wants to lean in.

Be fair about Oracle. RAC and Data Guard exist. The claim is cost, complexity, and time to scale, never "Oracle can't".

Numbers on a laptop are a shape-of-the-work demo, not a benchmark.

Press **1** before you say anything about the lift on its own.

---

## Lift-only

**Say.** "They already decided the first move. The critical app goes to Oracle 26ai, with the Oracle driver it has today. No code change. The only ask is that data access sits behind one layer the app owns. Oracle is the only database. MyTelco and the call centre hit it directly. The 10 to 20 legacy apps do not move either. They still read last night's billing file, the one Oracle exports onto FTP."

**Point.** The legacy billing report under the diagram. Its data age says last night.

**Click.** *Peak night*. Press **Start the spike**. Leave the reads on Oracle. Come back to **Architecture**. It should still be Lift-only.

**Tap, on the phone.** Home, then **กดรับโปร**.

**Say, pointing at her milliseconds, then at the Oracle box.** "That number is the join. On the measured run it was 132 ms while Oracle was at 96.5 percent CPU. The box is hot because the spike is the same database. RAC would absorb this. It would not be ready by Friday, and every new channel would still be waiting on it. The billing report is still last night's file."

**Takeaway.** Lift-only is a real project. It does not give the new channel its own read path.

---

## Phase 1 — Lift + read-only ODL

**Press 2.**

**Say.** "This is a parallel track, not a gate on the 26ai date. CDC streams Oracle into a MongoDB replica set beside the lifted app. That app does not change. If this track slips, the go-live does not move. MyTelco reads switch over with a feature flag. This button is that flag. The billing report stops waiting for the file. It runs one read-only SQL query through the MongoDB SQL Interface, Enterprise Advanced, over JDBC:"

```sql
SELECT name, accountId, accountNo, status
FROM customer360
WHERE accountId = 'CA00000020'
```

**Say.** "That finds อัง นาคินทร์. The age on the card is the last CDC batch, not the click. On the measured run the query took 328 ms, most of that starting a JVM, and the batch was about 5 minutes old. The file is still last night. The other legacy apps stay on it. MongoDB supports this interface for Tableau and Power BI. Use it for a reporting-style app when that app is ready. The old BI Connector reached end of life in September 2026. We do not use it. The caption is the promise: no code change to the app you just moved."

**Tap.** Claim promo again. Point at the new, smaller number, then at Oracle, which is still hot if the spike is still on the 8-join.

**Say.** "Same promo. Her read moved. Oracle is still doing the legacy work. We did not ask it to draw the phone."

**Click.** **Serve this spike from the ODL** if you want the room to see Oracle's CPU fall. You can leave the spike on Oracle instead. Say which one you did.

**Click.** *When things fail*. **Kill primary**. Stay on Architecture, phase 1.

**Say, while the marker moves.** "That was the MongoDB primary. The number is the election. Her phone did not get an error page. Oracle does this too, with RAC or Data Guard. This is three containers, not a project."

**Tap.** Bill, then Home. If **กำลังเชื่อมต่อใหม่** appears, let it disappear.

**Click.** **Restore MongoDB**.

**Tap.** Search, type `แพ็กเกจ` or `อัง`. On the diagram, mongot lights for that search.

**Takeaway.** The new channels are off Oracle's read path. The migrated app is where you left it.

---

## Oracle maintenance window

Do this in phase 1, then once in Lift-only so the room sees the difference.

**Press 2** if you are not already on phase 1. **Click.** *When things fail*. **Oracle maintenance window**.

**Say.** "CustomerProfileDB is down for an upgrade, or for the cutover. Home, the bill, the balance, and her lines stay. The call centre and Thai search stay. They are reading MongoDB. She can try to buy the eSIM. The phone says purchases pause. This phase has no outbox yet. We do not pretend the order was taken. At a real cutover, CDC is re-pointed to the new 26ai. The caption says that."

**Press 1.** Leave Oracle down, or kill it again.

**Say.** "Lift-only. The app is calling Oracle. It cannot reach the database."

**Click.** **Restore Oracle** before you move on.

---

## Oracle capacity freed

**Click.** *Peak night*. If the spike is on Oracle, read the CPU. Press **Serve this spike from the ODL**. Wait for the card.

**Say.** "Oracle capacity freed is those two readings. Spike on Oracle, then spike on the ODL. The difference is what this run measured. It is not a projection."

---

## Phase 2 — Y-loading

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

1. "Lift-only is the move you already planned. One data-access layer, or the ODL has nothing to sit beside."
2. "Phase 1 puts CDC beside that app, on a track that does not move the 26ai date. New channels read MongoDB when you flip the flag. The lifted code stays put."
3. "Phase 2 lets those channels write. The outbox keeps Oracle honest until you retire one module at a time."

**Say.** "This laptop is one region. A second region is Data Guard or GoldenGate on the Oracle side, and another replica set on this side. The ODL does not skip that decision. It means you do not have to start there."

The written three steps are still on *The path from here* if someone wants them as a slide. The picture they should remember is the one on Architecture.

---

## Commands behind the beats

`make up-local` starts the stack and waits until the demo can begin. The first run downloads the JDBC driver and the SQL Schema Builder. `./scripts/demo.sh sql` is Oracle SQL*Plus. The MongoDB SQL read and the Customer 360 API are the HTTP calls above. There is no `demo.sh` subcommand for them.

```bash
curl -s "http://localhost:3000/api/legacy/billing?phase=lift"
curl -s "http://localhost:3000/api/legacy/billing?phase=1"
```

`phase=lift` is the nightly file. `phase=1` is the SQL query. The query string on the screen is the `SELECT` above.

---

## If something misbehaves

| What you see | What to do |
|---|---|
| Lift-only and her phone says it cannot reach the database | That is the point of the contrast. Press 2. Phase 1 reads MongoDB. |
| The phone says กำลังเชื่อมต่อใหม่ in phase 2 | That is the retry. Wait. Do not reload. The last screen stays up. |
| She buys in phase 1 and the banner says purchases pause | There is no outbox yet. Press 3 for the write. |
| Name search is briefly empty after Kill primary | `mongot` is reconnecting to the new primary. Wait a few seconds and search again. The analyzer is still `lucene.thai`. |
| Spike button says lite mode | The stack was started with `./scripts/demo.sh up --lite`. Phase 1 and 2 still draw. The CPU number stays hidden because the spike is not running. Restart without `--lite` for the promo night. |
| Election takes longer than a few seconds | That is the real election. Read the timer. Do not apologise for it. |
| Activating sits there after Restore Oracle | Oracle's listener is still opening. Leave the chip on screen. Lost stays 0. It flips to active with no reload. |
