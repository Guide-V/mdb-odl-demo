// Idempotent replica-set bootstrap. hello() needs no auth.
// replSetGetStatus needs the root user once that user exists.
const user = process.env.MONGO_USER || "admin";
const pass = process.env.MONGO_PASSWORD || "admin";
const admin = db.getSiblingDB("admin");

function initiated() {
  const hello = db.hello();
  return Boolean(hello && hello.setName);
}

if (!initiated()) {
  const result = admin.runCommand({
    replSetInitiate: {
      _id: "rs0",
      members: [
        { _id: 0, host: "mongo1:27017", priority: 2 },
        { _id: 1, host: "mongo2:27017", priority: 1 },
        { _id: 2, host: "mongo3:27017", priority: 1 },
      ],
      // A laptop demo. Four seconds is a real election, short enough to watch.
      settings: { electionTimeoutMillis: 4000, heartbeatIntervalMillis: 1000 },
    },
  });
  if (!result.ok && result.codeName !== "AlreadyInitialized") {
    printjson(result);
    quit(1);
  }
}

let primary = false;
for (let i = 0; i < 60; i += 1) {
  if (db.hello().isWritablePrimary) {
    primary = true;
    break;
  }
  sleep(1000);
}
if (!primary) {
  print("telco-odl: primary did not appear");
  quit(1);
}

let authed = false;
try {
  authed = admin.auth(user, pass);
} catch (error) {
  authed = false;
}
if (!authed) {
  admin.createUser({
    user,
    pwd: pass,
    roles: [{ role: "root", db: "admin" }],
  });
  admin.auth(user, pass);
}

let ready = false;
for (let i = 0; i < 90; i += 1) {
  const status = admin.runCommand({ replSetGetStatus: 1 });
  const up = (status.members || []).filter((member) =>
    member.health === 1 && (member.stateStr === "PRIMARY" || member.stateStr === "SECONDARY"));
  if (up.length >= 3) {
    ready = true;
    print(`telco-odl: replica set ready (${up.map((member) => member.name + "=" + member.stateStr).join(" ")})`);
    break;
  }
  sleep(1000);
}
if (!ready) {
  print("telco-odl: replica set did not reach 3 healthy members");
  quit(1);
}

const searchUser = "mongotUser";
const searchPass = process.env.MONGOT_PASSWORD || "";
if (!searchPass) {
  print("telco-odl: MONGOT_PASSWORD is empty");
  quit(1);
}
let searchUserExists = false;
try {
  searchUserExists = Boolean(admin.getUser(searchUser));
} catch (error) {
  searchUserExists = false;
}
if (!searchUserExists) {
  admin.createUser({
    user: searchUser,
    pwd: searchPass,
    roles: ["searchCoordinator"],
  });
  print("telco-odl: created mongotUser with searchCoordinator");
} else {
  print("telco-odl: mongotUser already exists");
}
