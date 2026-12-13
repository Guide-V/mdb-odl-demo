// A small FTP server for the nightly billing file. The legacy report retrieves
// the same bytes the batch job stored. No third-party FTP library.
import net from "node:net";

export function createFileStore() {
  const files = new Map();
  return {
    save(name, body, storedAt = new Date()) {
      files.set(name, {
        name,
        body: Buffer.isBuffer(body) ? body : Buffer.from(String(body)),
        storedAt: new Date(storedAt),
      });
    },
    read(name) {
      return files.get(name) || null;
    },
  };
}

function reply(socket, line) {
  socket.write(`${line}\r\n`);
}

export function startFtp(store, { host = "127.0.0.1", port = 0, user = "odl", password = "odl-demo" } = {}) {
  const server = net.createServer((socket) => {
    let authed = false;
    let named = false;
    let dataServer = null;
    const say = (line) => reply(socket, line);
    const closeData = () => {
      if (dataServer) dataServer.close();
      dataServer = null;
    };
    say("220 billing export");
    socket.on("data", (buf) => {
      const lines = buf.toString().split(/\r?\n/).filter(Boolean);
      for (const line of lines) handle(line);
    });
    socket.on("error", () => {});
    socket.on("close", closeData);

    function handle(line) {
      const space = line.indexOf(" ");
      const verb = (space === -1 ? line : line.slice(0, space)).toUpperCase();
      const arg = space === -1 ? "" : line.slice(space + 1);
      if (verb === "USER") {
        named = arg === user;
        say("331 password required");
        return;
      }
      if (verb === "PASS") {
        authed = named && arg === password;
        say(authed ? "230 logged in" : "530 login rejected");
        return;
      }
      if (!authed) {
        say("530 login required");
        return;
      }
      if (verb === "TYPE" || verb === "SYST" || verb === "NOOP" || verb === "PWD") {
        say(verb === "PWD" ? "257 \"/\"" : "200 ok");
        return;
      }
      if (verb === "PASV") {
        closeData();
        dataServer = net.createServer();
        dataServer.pending = null;
        dataServer.on("connection", (data) => {
          dataServer.pending = data;
        });
        dataServer.listen(0, host, () => {
          const dataPort = dataServer.address().port;
          const parts = host.split(".").concat([Math.floor(dataPort / 256), dataPort % 256]);
          say(`227 Entering Passive Mode (${parts.join(",")})`);
        });
        return;
      }
      if (verb === "STOR" || verb === "RETR") {
        if (!dataServer) {
          say("425 use PASV first");
          return;
        }
        const file = verb === "RETR" ? store.read(arg) : null;
        if (verb === "RETR" && !file) {
          say("550 missing");
          return;
        }
        say("150 opening data connection");
        const use = (data) => {
          if (verb === "STOR") {
            const chunks = [];
            data.on("data", (chunk) => chunks.push(chunk));
            data.on("end", () => {
              store.save(arg, Buffer.concat(chunks));
              say("226 stored");
            });
            return;
          }
          data.end(file.body);
          data.on("close", () => say("226 sent"));
        };
        if (dataServer.pending) use(dataServer.pending);
        else dataServer.once("connection", use);
        return;
      }
      if (verb === "QUIT") {
        say("221 goodbye");
        socket.end();
        return;
      }
      say(`502 ${verb}`);
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      resolve({
        host,
        port: server.address().port,
        user,
        password,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function command(socket) {
  let buffer = "";
  const lines = [];
  const waiters = [];
  const push = (line) => {
    const waiter = waiters.shift();
    if (waiter) waiter(line);
    else lines.push(line);
  };
  socket.on("data", (chunk) => {
    buffer += chunk.toString();
    let end = buffer.indexOf("\r\n");
    while (end !== -1) {
      push(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      end = buffer.indexOf("\r\n");
    }
  });
  return {
    next() {
      if (lines.length) return Promise.resolve(lines.shift());
      return new Promise((resolve) => waiters.push(resolve));
    },
    send(line) {
      socket.write(`${line}\r\n`);
      return this.next();
    },
  };
}

async function passive(ctrl, host) {
  const reply = await ctrl.send("PASV");
  const match = reply.match(/\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/);
  if (!match) throw new Error(reply);
  const port = Number(match[5]) * 256 + Number(match[6]);
  const data = net.connect({ host, port });
  await new Promise((resolve, reject) => {
    data.once("connect", resolve);
    data.once("error", reject);
  });
  return data;
}

async function finish(ctrl, first) {
  let reply = first;
  if (reply.startsWith("150")) reply = await ctrl.next();
  return reply;
}

export async function ftpPut({ host, port, user, password }, name, body) {
  const session = net.connect({ host, port });
  session.setEncoding("utf8");
  const ctrl = command(session);
  await ctrl.next();
  await ctrl.send(`USER ${user}`);
  const logged = await ctrl.send(`PASS ${password}`);
  if (!logged.startsWith("230")) throw new Error(logged);
  const data = await passive(ctrl, host);
  const opening = ctrl.send(`STOR ${name}`);
  await new Promise((resolve) => data.end(Buffer.from(body), resolve));
  const done = await finish(ctrl, await opening);
  session.end();
  if (!done.startsWith("226")) throw new Error(done);
}

export async function ftpGet({ host, port, user, password }, name) {
  const session = net.connect({ host, port });
  const ctrl = command(session);
  await ctrl.next();
  await ctrl.send(`USER ${user}`);
  const logged = await ctrl.send(`PASS ${password}`);
  if (!logged.startsWith("230")) throw new Error(logged);
  const data = await passive(ctrl, host);
  const chunks = [];
  const received = new Promise((resolve, reject) => {
    data.on("data", (chunk) => chunks.push(chunk));
    data.on("end", resolve);
    data.on("error", reject);
  });
  const done = await finish(ctrl, await ctrl.send(`RETR ${name}`));
  await received;
  session.end();
  if (!done.startsWith("226")) throw new Error(done);
  return Buffer.concat(chunks).toString();
}
