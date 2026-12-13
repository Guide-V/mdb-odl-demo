# Closing outline

Use this if the room wants slides after the live demo. The in-app screen is *The path from here*. Say the same three steps. Do not add a claim the laptop did not show.

## 1. What hurt

- CustomerProfileDB on Oracle is the system of record. It works.
- RAC and Data Guard can scale it and fail it over. Both are real.
- The pain is cost, specialist time, and how long that takes before a promo night or a new channel.

## 2. What the room just saw

- อัง, on her phone, reading one Customer 360 document: plan, data, minutes, bill, lines. Thai by default.
- The call centre searched her name in Thai and opened that same document. A purchase on the phone showed up on the agent card.
- She claimed a promo while Oracle's CPU climbed, and the tap latency was on her screen.
- Killing the MongoDB primary produced an election. Her phone kept serving, with at most a brief retry.
- Killing Oracle left her balance up. She bought an add-on. It showed activating, then active after Oracle returned, with no reload. Lost stayed at 0.
- An eSIM / 5G field appeared as a tile on her phone with no app release and no `ALTER TABLE`.
- A fourth node joined live as read-only, with no vote. The voters stayed three, so it added read capacity and could not be elected. Her next tap stayed fast. Say out loud: that is not sharding.
- Beside that, for the architects: six Oracle tables and an 8-join, next to the one document her phone rendered.
- A legacy status change still shows up on the document in seconds. The legacy screen does not call MongoDB.
- A new account still commits in MongoDB and merges back to Oracle.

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

- Sharding. The fourth node is a read-only member with no vote. It adds read capacity and leaves elections to the three voters. It does not split the collection. That remains the Atlas story.
- A managed Search deployment. This laptop runs community `mongot` beside the replica set, including the Thai analyzer. Atlas still runs Search for you when you do not want to operate `mongot`.
- Numbers are the shape of the work on synthetic data, not a benchmark.
