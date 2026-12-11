import express from "express";
import { once } from "node:events";
import type { AddressInfo, Socket } from "node:net";

// 本地发行版仅提供回环网关，不启动设备共享、MCP 或 Agent 调度。
export default async function createLocalConnection(app: express.Express) {
  const gateway = express();
  let origin = "";
  gateway.use((req, res, next) => {
    const localSocket = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "");
    const source = req.get("origin");
    const referer = req.get("referer");
    if (!localSocket || `http://${req.get("host")}` !== origin ||
      source !== undefined && source !== origin || referer !== undefined && !referer.startsWith(`${origin}/`)) {
      return void res.sendStatus(403);
    }
    res.set("Cache-Control", "no-store");
    next();
  });
  gateway.use(app);
  const server = gateway.listen(0, "127.0.0.1");
  const sockets = new Set<Socket>();
  server.on("connection", socket => { sockets.add(socket); socket.once("close", () => sockets.delete(socket)); });
  await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  origin = `http://127.0.0.1:${port}`;
  return {
    port,
    remote: false,
    hostMode: false,
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
        for (const socket of sockets) socket.destroy();
      });
    },
  };
}
