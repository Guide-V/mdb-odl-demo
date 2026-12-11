# Presenter script

Audience: a telco's architects, and the business analysts who feel the pain before they see a diagram.

Persona: **สุภา นาคินทร์**, customer account `CA00000020`. She is already in the seed. She has a billing account and two mobile lines. Use her for every act so the room follows one person, not a tour of screens.

Time: about 15 minutes live. The short recording is the same path with the waits cut.

Leave **Under the hood** off. Turn it on only when an architect asks how. The ribbons on every screen are the sentence to land before you click anything else.

Be fair about Oracle. RAC and Data Guard exist. The claim is cost, complexity, and time to scale, never "Oracle can't".

Numbers on a laptop are a shape-of-the-work demo, not a benchmark.

---

## Act 1 — Pain

**Say.** "CustomerProfileDB runs the CRM. It works. When a promo night is coming, or a region needs another copy, the answer today is RAC or Data Guard. Both are real. Both are a project: licences, the people who know them, and a change window. สุภา does not care about any of that. She cares that the agent can see her lines."

**Click.** *What the agent sees*. The search box already says `สุภา`. Press Search, then open **สุภา นาคินทร์**.

**Say, pointing at the ribbon.** "Why an ODL: the agent asked for one customer. Why MongoDB: the screen already wants one document."

**Say, pointing left then right.** "On the left are the six CustomerProfileDB tables that hold สุภา, and under them the join the legacy screen runs to make one answer. The grey cells are the same name and the same address, repeated once per line. On the right, that is สุภา. One document. The agent can talk."

**Click.** **Add eSIM / 5G add-on**.

**Say.** "That field was not in the model this morning. It is on her document now. Oracle did not get an ALTER TABLE. Nothing restarted. The tables on the left are the same shape they were a second ago."

**If an architect leans in.** Turn on *Under the hood*. Name LogMiner, Kafka, `telco_raw`, and the projector. Then turn it off again.

---

## Act 2 — Proof

### The legacy estate keeps moving

**Click.** *Changes everywhere in seconds*. สุภา's mobile is already filled in.

**Say.** "This is the old screen. It writes to Oracle. It does not know MongoDB exists."

**Click.** Set one line to *Suspend - Debt*. Press **Update in Oracle**.

**Say, while the counter runs.** "That number is the time until every channel agrees with the legacy screen. On this laptop it is a few seconds. It is a stream, not a file that arrives at 2am."

Set the line back to *Active* if you want the desk tidy. You do not have to.

### A new channel takes an order

**Click.** *Open a new line in one step*. Press **New national ID**, then **Create account**.

**Say.** "The shop gets an account number in the response. That is the commit. Oracle is not in that wait."

**Say, as the timeline turns green.** "Committed in MongoDB. Written back to CustomerProfileDB. Captured again by CDC, so the document and the tables describe the same person. One transaction covered the document and the outbox. A crash in the middle does not leave an order that only one side knows about."

Optional, if the room knows the legacy errors: *Invalid ID* (`422 EB0048`), submit the same ID again (`422 EB0698`), zip `99999` (`EX0023`), activity *New* (`400 EX5007`).

### Peak night

**Click.** *Peak night*. Press **Start the spike** and leave the reads on Oracle.

**Say.** "It is 8pm. The promo is live. Every app refresh is สุภา's screen, thousands of times. Watch Oracle's CPU and the time each lookup takes."

**Click.** **Serve this spike from the ODL**.

**Say.** "Same question. The reads moved. Oracle's CPU drops, because we stopped asking it. The answers did not stop. RAC would also absorb this. It would not be ready by Friday."

### When something breaks

**Click.** *When things fail*. Leave the spike running.

**Say, pointing at the counter.** "Accepted, synced, lost. Lost is the number we are here to defend. It starts at zero."

**Click.** **Kill primary**.

**Say, while the timer runs.** "That container was the MongoDB primary. The timer is the election, measured from the moment it stopped until a new primary is serving. The app is still answering สุภา. Oracle does this too, with RAC or Data Guard. This is the same idea, stood up as three containers on a laptop."

**Click.** **Restore MongoDB** when the room has seen the new primary. You can keep talking while the node rejoins.

**Click.** **Kill Oracle**.

**Say.** "CustomerProfileDB is down. Ask for สุภา again: the agent still has her. Now open a new line."

**Click.** *Open a new line in one step*, create one account, then come back.

**Say.** "Accepted went up. Synced did not. The order is RETRYING, not gone. Lost is still zero."

**Click.** **Restore Oracle**. Wait until the outbox drains.

**Say.** "Synced caught up. Lost is still zero. The order was never only in memory."

---

## Act 3 — Path

**Click.** *Peak night* again if the spike is still on the ODL. Press **Add a node**.

**Say.** "A fourth MongoDB node joins the set while the spike is running. Reads that were pinned to one secondary spread out, and throughput climbs. Say this plainly: that is a replica set getting wider. It is not sharding. Sharding, splitting a country's customers across machines, is the Atlas conversation. We are not pretending a laptop did that."

**Click.** *The path from here*.

**Say.** "Three steps, in this order."

1. "Read offload. What you just watched. The legacy screens stay. The busy reads move."
2. "Writes through the ODL. New channels commit to MongoDB. The outbox keeps CustomerProfileDB honest until you are ready to stop writing a given module."
3. "Retire a legacy module only after the ODL has owned it in production. One endpoint at a time. Create Account is the first."

**Say, on the multi-region note.** "This laptop is one region. A second region is a real decision on both sides: Data Guard or GoldenGate for Oracle, and a second replica set or Atlas global clusters for MongoDB. The ODL does not skip that conversation. It gives you a path that does not start with a dual-site Oracle project."

Turn *Under the hood* on for the last minute if the architects stayed. Leave the ribbons as the last thing the analysts see.

---

## If something misbehaves

| What you see | What to do |
|---|---|
| Name search says regex fallback | The Thai full-text index is still building, or this run is on the community replica set, which has no Atlas Search. สุภา still comes back. Say so. |
| Spike button says lite mode | The stack was started with `./scripts/demo.sh up --lite`. That skips the load generator so a 16 GB laptop can run the story without the promo-night processes. Restart without `--lite` for Act 2's peak night. |
| Election takes longer than a few seconds | That is the real election. Read the timer. Do not apologise for it. |
| Oracle restore sits on RETRYING | Oracle's listener is still opening. Leave the counter on screen. Lost stays 0. |
