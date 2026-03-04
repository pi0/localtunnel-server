import { parseArgs } from "node:util";
import Debug from "debug";
import createServer from "./server.ts";

if (!process.env.DEBUG) {
  Debug.enable("*");
}

const debug = Debug("localtunnel");

const { values } = parseArgs({
  options: {
    secure: { type: "boolean", default: false },
    port: { type: "string", default: "80" },
    address: { type: "string", default: "0.0.0.0" },
    domain: { type: "string" },
    "max-sockets": { type: "string", default: "10" },
    help: { type: "boolean", default: false },
  },
});

if (values.help) {
  console.log(`Usage: localtunnel-server [options]

Options:
  --port        listen on this port for outside requests (default: 80)
  --address     IP address to bind to (default: 0.0.0.0)
  --secure      use this flag to indicate proxy over https
  --domain      specify the base domain name
  --max-sockets maximum number of tcp sockets per client (default: 10)
  --help        show this help message`);
  process.exit(0);
}

const server = createServer({
  max_tcp_sockets: Number(values["max-sockets"]),
  secure: values.secure,
  domain: values.domain,
});

const port = Number(values.port);
const address = values.address;

server.listen(port, address, () => {
  debug("server listening on port: %d", port);
});

process.on("SIGINT", () => {
  process.exit();
});

process.on("SIGTERM", () => {
  process.exit();
});

process.on("uncaughtException", (err) => {
  console.error(err);
});

process.on("unhandledRejection", (reason) => {
  console.error(reason);
});
