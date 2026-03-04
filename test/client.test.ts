import { describe, it, expect } from "vitest";
import http from "node:http";
import { Duplex } from "node:stream";
import net from "node:net";
import type { AddressInfo } from "node:net";
import Client from "../src/client.ts";

class DummySocket extends Duplex {
  _write(_chunk: Buffer, _encoding: string, callback: () => void) {
    callback();
  }

  _read(_size: number) {
    this.push("HTTP/1.1 304 Not Modified\r\nX-Powered-By: dummy\r\n\r\n\r\n");
    this.push(null);
  }
}

class DummyWebsocket extends Duplex {
  _write(chunk: Buffer, _encoding: string, callback: () => void) {
    const str = chunk.toString();
    if (str.indexOf("GET / HTTP/1.1") === 0) {
      const arr = [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
      ];
      this.push(arr.join("\r\n") + "\r\n\r\n");
    } else {
      this.push(str);
    }
    callback();
  }

  _read(_size: number) {
    // nothing to implement
  }
}

class DummyAgent extends http.Agent {
  createConnection(_options: unknown, cb: (err: null, socket: Duplex) => void) {
    cb(null, new DummySocket());
  }
}

describe("Client", () => {
  it("should handle request", async () => {
    const agent = new DummyAgent();
    const client = new Client({ agent: agent as any });

    const server = http.createServer((req, res) => {
      client.handleRequest(req, res);
    });

    await new Promise<void>((resolve) => server.listen(resolve));

    const address = server.address() as AddressInfo;
    const opt = {
      host: "localhost",
      port: address.port,
      path: "/",
    };

    const res = await new Promise<http.IncomingMessage>((resolve) => {
      const req = http.get(opt, (res) => {
        resolve(res);
      });
      req.end();
    });
    expect(res.headers["x-powered-by"]).toBe("dummy");
    server.close();
  });

  it("should handle upgrade", async () => {
    class DummyWebsocketAgent extends http.Agent {
      createConnection(
        _options: unknown,
        cb: (err: null, socket: Duplex) => void
      ) {
        cb(null, new DummyWebsocket());
      }
    }

    const agent = new DummyWebsocketAgent();
    const client = new Client({ agent: agent as any });

    const server = http.createServer();
    server.on("upgrade", (req, socket, _head) => {
      client.handleUpgrade(req, socket);
    });

    await new Promise<void>((resolve) => server.listen(resolve));

    const address = server.address() as AddressInfo;

    const netClient = await new Promise<net.Socket>((resolve) => {
      const newClient = net.createConnection({ port: address.port }, () => {
        resolve(newClient);
      });
    });

    const out = ["GET / HTTP/1.1", "Connection: Upgrade", "Upgrade: websocket"];
    netClient.write(out.join("\r\n") + "\r\n\r\n");

    {
      const data = await new Promise<string>((resolve) => {
        netClient.once("data", (chunk) => {
          resolve(chunk.toString());
        });
      });
      const exp = [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
      ];
      expect(data).toBe(exp.join("\r\n") + "\r\n\r\n");
    }

    {
      netClient.write("foobar");
      const data = await new Promise<string>((resolve) => {
        netClient.once("data", (chunk) => {
          resolve(chunk.toString());
        });
      });
      expect(data).toBe("foobar");
    }

    netClient.destroy();
    server.close();
  });
});
