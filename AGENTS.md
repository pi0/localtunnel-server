# localtunnel-server

Reverse proxy server that exposes localhost to the world via subdomain-based tunneling.

## Architecture

```
External Request → Server (hostname routing) → ClientManager → Client → TunnelAgent (socket pool) → Remote Client
```

**Core modules** (`src/`):

- `server.ts` — Koa HTTP server with custom `request`/`upgrade` handlers. Routes by subdomain extracted via `tldjs`.
- `client.ts` — Wraps a `TunnelAgent`, handles HTTP request proxying and WebSocket upgrade proxying. Has 1s grace period for reconnection.
- `client-manager.ts` — `Map<string, Client>` lifecycle management. Creates/removes tunnel clients.
- `tunnel-agent.ts` — Extends `http.Agent` with a TCP server socket pool. Clients connect via TCP, sockets are handed out via `createConnection()`.
- `cli.ts` — CLI entry point using `node:util` `parseArgs`.

## Development

```bash
pnpm install
pnpm build        # tsc → dist/
pnpm test         # vitest
pnpm dev          # node --watch with .env
```

## Stack

- **Runtime**: Node.js ≥20, native ESM (`"type": "module"`)
- **Language**: TypeScript (strict, `NodeNext` module resolution)
- **Framework**: Koa + `@koa/router`
- **Testing**: Vitest (tests in `test/`)
- **Package manager**: pnpm
- **CI**: GitHub Actions (Node 20/22 matrix)

## Key patterns

- `TunnelAgent` overrides `http.Agent.createConnection` with `@ts-expect-error` due to intentional callback-only signature mismatch.
- `Client.handleUpgrade` uses `.pipe()` for bidirectional socket forwarding (not `stream.pipeline`, which is too aggressive with cleanup for long-lived connections).
- `ClientManager` uses proper `Map` methods (`.get()`, `.set()`, `.has()`, `.delete()`).
- Tests with timing (grace periods) use real timers with 1500ms waits and 10s test timeout.
