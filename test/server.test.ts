import { describe, it, expect } from "vitest";
import { WebSocketServer, WebSocket } from "ws";
import net from "node:net";
import type { AddressInfo } from "node:net";
import createServer from "../src/server.ts";

function listen(server: import("node:http").Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(() => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

describe("Server", () => {
  it("server starts and stops", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(resolve));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("should redirect root requests to landing page", async () => {
    const server = createServer();
    const port = await listen(server);

    const res = await fetch(`http://localhost:${port}/`, {
      redirect: "manual",
    });
    expect(res.headers.get("location")).toBe(
      "https://localtunnel.github.io/www/"
    );
    server.close();
  });

  it("should support custom base domains", async () => {
    const server = createServer({ domain: "domain.example.com" });
    const port = await listen(server);

    const res = await fetch(`http://localhost:${port}/`, {
      redirect: "manual",
    });
    expect(res.headers.get("location")).toBe(
      "https://localtunnel.github.io/www/"
    );
    server.close();
  });

  it("reject long domain name requests", async () => {
    const server = createServer();
    const port = await listen(server);

    const res = await fetch(
      `http://localhost:${port}/thisdomainisoutsidethesizeofwhatweallowwhichissixtythreecharacters`
    );
    const body = (await res.json()) as { message: string };
    expect(body.message).toBe(
      "Invalid subdomain. Subdomains must be lowercase and between 4 and 63 alphanumeric characters."
    );
    server.close();
  });

  it("should upgrade websocket requests", async () => {
    const hostname = "websocket-test";
    const server = createServer({ domain: "example.com" });
    const port = await listen(server);

    const res = await fetch(`http://localhost:${port}/websocket-test`);
    const body = (await res.json()) as { port: number };
    const localTunnelPort = body.port;

    const wss = await new Promise<WebSocketServer>((resolve) => {
      const wsServer = new WebSocketServer({ port: 0 }, () => {
        resolve(wsServer);
      });
    });

    const websocketServerPort = (wss.address() as AddressInfo).port;

    const ltSocket = net.createConnection({ port: localTunnelPort });
    const wsSocket = net.createConnection({ port: websocketServerPort });

    // wait for both sockets to connect before piping
    await Promise.all([
      new Promise<void>((resolve) => ltSocket.once("connect", resolve)),
      new Promise<void>((resolve) => wsSocket.once("connect", resolve)),
    ]);

    ltSocket.pipe(wsSocket).pipe(ltSocket);

    wss.once("connection", (ws) => {
      ws.once("message", (message) => {
        ws.send(message);
      });
    });

    const ws = new WebSocket("http://localhost:" + port, {
      headers: {
        host: hostname + ".example.com",
      },
    });

    ws.on("open", () => {
      ws.send("something");
    });

    await new Promise<void>((resolve) => {
      ws.once("message", (msg) => {
        expect(msg.toString()).toBe("something");
        resolve();
      });
    });

    ws.close();
    ltSocket.destroy();
    wsSocket.destroy();
    wss.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("should support the /api/tunnels/:id/status endpoint", async () => {
    const server = createServer();
    const port = await listen(server);

    // no such tunnel yet
    const res1 = await fetch(
      `http://localhost:${port}/api/tunnels/foobar-test/status`
    );
    expect(res1.status).toBe(404);

    // request a new client called foobar-test
    await fetch(`http://localhost:${port}/foobar-test`);

    const res2 = await fetch(
      `http://localhost:${port}/api/tunnels/foobar-test/status`
    );
    expect(res2.status).toBe(200);
    const body = await res2.json();
    expect(body).toEqual({ connected_sockets: 0 });

    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});
