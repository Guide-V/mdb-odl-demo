# Closing outline

Use this if the room wants slides after the live demo. The in-app screen is *The path from here*. Say the same three steps. Do not add a claim the laptop did not show.

## 1. What hurt

- CustomerProfileDB on Oracle is the system of record. It works.
- RAC and Data Guard can scale it and fail it over. Both are real.
- The pain is cost, specialist time, and how long that takes before a promo night or a new channel.

## 2. What the room just saw

- สุภา, one customer, six Oracle tables and an 8-join, beside one Customer 360 document.
- An eSIM / 5G field appeared on the document with no `ALTER TABLE` and no restart.
- A legacy status change showed up on the document in seconds. The legacy screen did not call MongoDB.
- A new account committed in MongoDB and was merged back to Oracle.
- Promo-night reads moved off Oracle. Oracle's CPU fell. The answers did not stop.
- Killing the MongoDB primary produced an election. The app kept serving.
- Killing Oracle left Customer 360 up. New orders stayed `RETRYING` and then drained. Lost stayed at 0.
- A fourth node joined live and reads spread across secondaries. Say out loud: that is not sharding.

## 3. The path

1. **Read offload.** Legacy screens stay. Busy reads move to the ODL.
2. **Writes through the ODL.** New channels commit to MongoDB. The outbox keeps Oracle honest.
3. **Retire one module at a time.** Create Account first. The next endpoint waits until this one has run in production.

## 4. A second region, said honestly

- This laptop is one region.
- Oracle's answer for a second site is Data Guard or GoldenGate.
- MongoDB's answer is another replica set, or Atlas global clusters when the data itself must be partitioned.
- The ODL does not replace that decision. It means the programme does not have to start with it.

## 5. What this laptop gave up

- Sharding. The fourth node spreads reads across a replica set. It does not split the collection. That remains the Atlas story.
- A managed Search deployment. This laptop runs community `mongot` beside the replica set, including the Thai analyzer. Atlas still runs Search for you when you do not want to operate `mongot`.
- Numbers are the shape of the work on synthetic data, not a benchmark.
