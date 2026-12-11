// Talks to the local Docker engine over its socket.
// The demo UI stops and starts containers. There is no Docker CLI in the image.
import http from "node:http";

const socketPath = process.env.DOCKER_SOCKET || "/var/run/docker.sock";

export function dockerRequest(method, path, { socket = socketPath, timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: socket, path, method, timeout }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let body = null;
        if (text) {
          try { body = JSON.parse(text); } catch { body = { raw: text }; }
        }
        if (res.statusCode >= 300) {
          const error = new Error(`docker ${method} ${path} HTTP ${res.statusCode}`);
          error.status = res.statusCode;
          error.body = body;
          reject(error);
          return;
        }
        resolve(body);
      });
    });
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("docker socket timeout")));
    req.end();
  });
}

export function killContainer(name) {
  return dockerRequest("POST", `/containers/${encodeURIComponent(name)}/kill?signal=KILL`);
}

export function startContainer(name) {
  return dockerRequest("POST", `/containers/${encodeURIComponent(name)}/start`);
}
