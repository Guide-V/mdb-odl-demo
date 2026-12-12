# Presenter script

Audience: a telco's architects, and the business analysts who feel the pain before they see a diagram.

The screen is split. **Left:** อัง's phone, the self-care app **MyTelco** (an invented brand). **Right:** "What's happening behind her phone", the machinery. Thai is the default. The EN toggle is on the phone, for the room.

Persona: **อัง นาคินทร์**, customer account `CA00000020`. She is already in the seed. Her main line is 5G Max, she has a Family Share line, and account 20 also has fibre. Stay with her for every act.

Time: about 15 minutes live. The short recording is the same path with the waits cut.

Leave **Under the hood** off. Turn it on only when an architect asks how. **Both** is the layout. **Her phone** and **Behind the phone** each go full screen if the room wants to lean in.

From Act 3 on, the right half should be **Architecture**, not the dashboard tabs. The drawing is the same live state as those tabs. Switch back to a tab only when you need a button that lives there (the spike, kill, restore, add a node, the eSIM field). Then return to Architecture so the room watches the picture move.

Be fair about Oracle. RAC and Data Guard exist. The claim is cost, complexity, and time to scale, never "Oracle can't".

Numbers on a laptop are a shape-of-the-work demo, not a benchmark.

---

## Act 1 — Her morning

**Say.** "This is อัง. She is not in a workshop. She is checking her phone before work. The app is called MyTelco. We made the name up. What she can see is her plan, what is left of her data and her minutes, the bill, and her lines."

**Tap, on the phone.** Home is already open. Point at the plan, the data and voice meters, the bill amount, and her lines.

**Say.** "Every one of those reads is her Customer 360 document. One read. The app did not join six tables to draw this."

**Tap.** Bill. Then Top up, and point at the balance. Then Search, type `แพ็กเกจ`, and show the plans that come back.

**Say.** "Find a plan or add-on is Thai search, `lucene.thai`, on a small catalog that lives next to her document. No extra service. On Architecture, mongot lights for that search and goes quiet again."

**Tap.** The EN toggle, one screen, then back to TH. Business people in the room should hear their own language. Architects can follow the English labels.

**Takeaway.** A new channel can be a real customer experience on day one, because the document is already the shape of the screen.

**If an architect leans in.** On the right, open *What the agent sees*. Left of that panel: the six CustomerProfileDB tables and the 8-join. Right of it: the one document the phone just rendered. Grey cells are the same name and address, repeated once per line. Then come back to the split.

---

## Act 2 — The agent has the same person

**Click, on the right.** *Call centre*. The box already says `อัง`. Press Search. Open her.

**Say.** "The agent did not get a different database. Thai search, then the same Customer 360 document the phone is holding. Watch the phone while I stay on this card."

**Tap, on the phone.** Add-ons. Do not buy yet.

**Say.** "When she does buy, this card moves with her. One document, two jobs."

**Takeaway.** The call centre and the app stop being two integration projects.

---

## Act 3 — Promo night

**Click, on the right.** *Peak night*. Press **Start the spike**. Leave the reads on Oracle. Then open **Architecture** and leave it up.

**Say.** "It is 8pm. The promo is live. Every refresh in the country is อัง's screen, thousands of times, and tonight those reads are still on the 8-join. Watch Oracle's CPU."

**Tap, on the phone.** Home, then **กดรับโปร** / Claim promo.

**Say, pointing at the milliseconds on her banner, then at the Oracle box.** "She got an answer. That number on her phone is the same one on the diagram. The promo was a read of her document. Oracle's box is hot because the spike is still the 8-join. RAC would absorb a night like this. It would not be ready by Friday."

**Click.** **Serve this spike from the ODL**.

**Say.** "Same question. The reads moved. Her phone does not change. Oracle's CPU drops because we stopped asking it."

**Takeaway.** The promo is a customer moment. The saving is headroom on the estate you already run, without a RAC project before the campaign.

---

## Act 4 — The primary disappears

**Click, on the right.** *When things fail*. Leave the spike running if it is still up. Point at Accepted, Synced, Lost. Lost starts at zero. Open **Architecture** again before you kill anything.

**Click.** **Kill primary**. The primary marker on the diagram moves, and the election time is the same timer as this panel.

**Say, while the timer runs.** "That container was the MongoDB primary. The timer is the election. Look at her phone, not at the timer."

**Tap, on the phone.** Bill, then Home. If a thin line says **กำลังเชื่อมต่อใหม่**, let the room see it, then see it go. There is no error page.

**Say.** "She kept her balance and her lines. At most a brief retry. Oracle does this too, with RAC or Data Guard. This is the same idea, three containers on a laptop, instead of a project."

**Click.** **Restore MongoDB** when the room has seen the new primary. You can keep talking while the node rejoins.

**Takeaway.** The customer experience survives the election. The timer is for the architects. The phone is for everyone else.

---

## Act 5 — Oracle has a bad night

**Click.** **Kill Oracle**. On the diagram the write-back line goes dashed and the waiting count climbs. The badge stays at 0 lost.

**Say.** "CustomerProfileDB is down. This is the system of record. Watch her phone."

**Tap.** Home. The plan, the meters, and the balance are still there. Open Top up if you want the balance large.

**Tap.** Add-ons. Buy **อีซิม 5G**.

**Say.** "She bought it. The chip says activating. That is the outbox, `RETRYING`, not a spinner we invented. The order is committed with her document. Oracle will be told when it comes back. Lost is still zero."

**Click.** *Call centre*, if you are not already there. Her card shows the same add-on, activating. Then back is optional. The phone keeps polling. Do not reload it.

**Click.** **Restore Oracle**. Stay on **Architecture**. The waiting count drains. The line goes solid. 0 lost does not move.

**Say, when the chip flips to active.** "No page reload. Synced caught up. Lost is still zero. The order was never only in memory."

**Takeaway.** A channel can take money and change a product while the legacy estate is down, and the estate still becomes consistent afterwards. The customer saw "activating", not an error.

---

## Act 6 — A tile with no release

**Click, on the right.** *What the agent sees*. อัง should already be open. Press **Add eSIM / 5G add-on**.

**Say.** "That field was not in the model this morning. I did not ship an app release, and Oracle did not get an ALTER TABLE."

**Tap, on the phone.** Home or Add-ons. A new tile appears on its own.

**Say.** "The app renders the field if it is on her document. The tables on the right are the same shape they were a second ago."

**Takeaway.** A product experiment does not wait on a schema migration or an app-store release.

---

## Act 7 — Another node, the app stays fast

**Click.** *Peak night*. The spike should be on the ODL. Press **Add a node**. Open **Architecture**: the new member appears in the set, with its state, and reads can land on it.

**Say.** "A fourth MongoDB node joins while the spike is running. Reads that were pinned to one secondary spread out. Say this plainly: that is a replica set getting wider. It is not sharding. Sharding is the Atlas conversation. We are not pretending a laptop did that."

**Tap, on the phone.** Claim promo again. Point at the new latency.

**Say.** "She is still fast. Adding a node was for the spike, not a maintenance window she had to notice."

**Takeaway.** Scale-out of reads is a membership change. Her screen does not get a release, and Oracle does not get a RAC change request.

---

## Act 8 — The path from here

**Click.** *The path from here*.

**Say.** "Three steps, in this order. You just watched all three, from her side of the glass."

1. "Read offload. The legacy screens stay. The busy reads, the ones that drew her phone tonight, move."
2. "Writes through the ODL. She bought an add-on. The outbox keeps CustomerProfileDB honest until you are ready to stop writing a given module."
3. "Retire a legacy module only after the ODL has owned it in production. One endpoint at a time. Create Account is the first."

**Say, on the multi-region note.** "This laptop is one region. A second region is a real decision on both sides: Data Guard or GoldenGate for Oracle, and a second replica set or Atlas global clusters for MongoDB. The ODL does not skip that conversation. It gives you a path that does not start with a dual-site Oracle project."

Turn *Under the hood* on for the last minute if the architects stayed. Leave the phone as the last thing the analysts see. **Her phone** goes full screen for that.

---

## If something misbehaves

| What you see | What to do |
|---|---|
| The phone says กำลังเชื่อมต่อใหม่ | That is the retry. Wait. Do not reload. The last screen stays up. |
| Name search is briefly empty after Kill primary | `mongot` is reconnecting to the new primary. Wait a few seconds and search again. The analyzer is still `lucene.thai`. |
| Plan search is empty for a few seconds after startup | The catalog index is still building. It is the same `lucene.thai` analyzer. |
| Spike button says lite mode | The stack was started with `./scripts/demo.sh up --lite`. That skips the load generator so a 16 GB laptop can run the story without the promo-night processes. Restart without `--lite` for the promo night. Her phone still works in lite mode. |
| Election takes longer than a few seconds | That is the real election. Read the timer. Do not apologise for it. |
| Activating sits there after Restore Oracle | Oracle's listener is still opening. Leave the chip on screen. Lost stays 0. It flips to active with no reload. |
