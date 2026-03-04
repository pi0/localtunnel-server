import { hri } from "human-readable-ids";
import Debug from "debug";
import Client from "./client.ts";
import TunnelAgent from "./tunnel-agent.ts";

interface ClientManagerOptions {
  max_tcp_sockets?: number;
}

interface NewClientInfo {
  id: string;
  port: number;
  max_conn_count: number | undefined;
}

class ClientManager {
  opt: ClientManagerOptions;
  clients: Map<string, Client>;
  stats: { tunnels: number };
  debug: Debug.Debugger;

  constructor(opt?: ClientManagerOptions) {
    this.opt = opt || {};
    this.clients = new Map();
    this.stats = { tunnels: 0 };
    this.debug = Debug("lt:ClientManager");
  }

  async newClient(id?: string): Promise<NewClientInfo> {
    // can't ask for id already in use
    if (id && this.clients.has(id)) {
      id = hri.random();
    }

    if (!id) {
      id = hri.random();
    }

    const maxSockets = this.opt.max_tcp_sockets;
    const agent = new TunnelAgent({
      clientId: id,
      maxTcpSockets: maxSockets || 10,
    });

    const client = new Client({ id, agent });

    // add to clients map immediately
    // avoiding races with other clients requesting same id
    this.clients.set(id, client);

    client.once("close", () => {
      this.removeClient(id);
    });

    try {
      const info = await agent.listen();
      ++this.stats.tunnels;
      return {
        id,
        port: info.port,
        max_conn_count: maxSockets,
      };
    } catch (err) {
      this.removeClient(id);
      throw err;
    }
  }

  removeClient(id: string) {
    this.debug("removing client: %s", id);
    const client = this.clients.get(id);
    if (!client) {
      return;
    }
    --this.stats.tunnels;
    this.clients.delete(id);
    client.close();
  }

  hasClient(id: string): boolean {
    return this.clients.has(id);
  }

  getClient(id: string): Client | undefined {
    return this.clients.get(id);
  }
}

export default ClientManager;
