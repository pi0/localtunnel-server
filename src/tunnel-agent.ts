import { Agent, type ClientRequestArgs } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import net from "node:net";
import Debug from "debug";

const DEFAULT_MAX_SOCKETS = 10;

type CreateConnectionCallback = (
  err: Error | null,
  socket?: net.Socket
) => void;

interface TunnelAgentOptions {
  clientId?: string;
  maxTcpSockets?: number;
}

// Implements an http.Agent interface to a pool of tunnel sockets
// A tunnel socket is a connection _from_ a client that will
// service http requests. This agent is usable wherever one can use an http.Agent
class TunnelAgent extends Agent {
  availableSockets: net.Socket[];
  waitingCreateConn: CreateConnectionCallback[];
  connectedSockets: number;
  maxTcpSockets: number;
  server: net.Server;
  started: boolean;
  closed: boolean;
  debug: Debug.Debugger;

  constructor(options: TunnelAgentOptions = {}) {
    super({
      keepAlive: true,
      // only allow keepalive to hold on to one socket
      // this prevents it from holding on to all the sockets so they can be used for upgrades
      maxFreeSockets: 1,
    });

    this.availableSockets = [];
    this.waitingCreateConn = [];
    this.debug = Debug(`lt:TunnelAgent[${options.clientId}]`);
    this.connectedSockets = 0;
    this.maxTcpSockets = options.maxTcpSockets || DEFAULT_MAX_SOCKETS;
    this.server = net.createServer();
    this.started = false;
    this.closed = false;
  }

  stats() {
    return {
      connectedSockets: this.connectedSockets,
    };
  }

  listen(): Promise<{ port: number }> {
    const server = this.server;
    if (this.started) {
      throw new Error("already started");
    }
    this.started = true;

    server.on("close", this._onClose.bind(this));
    server.on("connection", this._onConnection.bind(this));
    server.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "ECONNRESET" || err.code === "ETIMEDOUT") {
        return;
      }
      console.error(err);
    });

    return new Promise((resolve) => {
      server.listen(() => {
        const port = (server.address() as AddressInfo).port;
        this.debug("tcp server listening on port: %d", port);
        resolve({ port });
      });
    });
  }

  _onClose() {
    this.closed = true;
    this.debug("closed tcp socket");
    for (const conn of this.waitingCreateConn) {
      conn(new Error("closed"));
    }
    this.waitingCreateConn = [];
    this.emit("end");
  }

  _onConnection(socket: net.Socket) {
    if (this.connectedSockets >= this.maxTcpSockets) {
      this.debug("no more sockets allowed");
      socket.destroy();
      return false;
    }

    socket.once("close", (hadError: boolean) => {
      this.debug("closed socket (error: %s)", hadError);
      this.connectedSockets -= 1;
      const idx = this.availableSockets.indexOf(socket);
      if (idx >= 0) {
        this.availableSockets.splice(idx, 1);
      }

      this.debug("connected sockets: %s", this.connectedSockets);
      if (this.connectedSockets <= 0) {
        this.debug("all sockets disconnected");
        this.emit("offline");
      }
    });

    socket.once("error", (_err: Error) => {
      socket.destroy();
    });

    if (this.connectedSockets === 0) {
      this.emit("online");
    }

    this.connectedSockets += 1;
    const addr = socket.address() as AddressInfo;
    this.debug("new connection from: %s:%s", addr.address, addr.port);

    const fn = this.waitingCreateConn.shift();
    if (fn) {
      this.debug("giving socket to queued conn request");
      setTimeout(() => {
        fn(null, socket);
      }, 0);
      return;
    }

    this.availableSockets.push(socket);
  }

  // @ts-expect-error -- intentionally overriding Agent.createConnection with callback-only signature
  createConnection(
    _options: ClientRequestArgs | Record<string, unknown>,
    cb: CreateConnectionCallback
  ) {
    if (this.closed) {
      cb(new Error("closed"));
      return;
    }

    this.debug("create connection");

    const sock = this.availableSockets.shift();
    if (!sock) {
      this.waitingCreateConn.push(cb);
      this.debug("waiting connected: %s", this.connectedSockets);
      this.debug("waiting available: %s", this.availableSockets.length);
      return;
    }

    this.debug("socket given");
    cb(null, sock);
  }

  destroy() {
    this.server.close();
    super.destroy();
  }
}

export default TunnelAgent;
