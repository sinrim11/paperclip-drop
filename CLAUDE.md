# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Paperclip is an open-source orchestration platform for zero-human companies. It's a Node.js server + React UI that manages teams of AI agents (Claude Code, Codex, Cursor, OpenClaw, etc.) with org charts, budgets, goals, governance, and accountability.

## Monorepo Structure

pnpm workspaces (v9.15.4), Node.js 20+, TypeScript 5.7+.

- `server/` - Express 5 REST API + orchestration services
- `ui/` - React 19 + Vite + Tailwind 4 SPA
- `cli/` - `paperclipai` CLI (esbuild-bundled)
- `packages/db/` - Drizzle ORM schema, migrations, DB clients
- `packages/shared/` - shared types, constants, validators, API path constants
- `packages/adapters/` - agent provider adapters (claude-local, codex-local, cursor-local, openclaw-gateway, etc.)
- `packages/adapter-utils/` - shared adapter utilities
- `packages/plugins/sdk/` - stable public API for third-party plugins
- `doc/` - product specs, plans, deployment docs

## Commands

```bash
pnpm install              # Install dependencies
pnpm dev                  # Start dev (API + UI, watch mode, embedded PGlite DB)
pnpm dev:once             # Start dev without watch
pnpm dev:list             # List managed dev runners
pnpm dev:stop             # Stop managed dev runner
pnpm build                # Build all packages
pnpm typecheck            # Typecheck all packages
pnpm test                 # Vitest watch mode
pnpm test:run             # Vitest single run
pnpm test:e2e             # Playwright e2e tests
pnpm db:generate          # Generate Drizzle migration after schema change
pnpm db:migrate           # Apply pending migrations
```

Run a single test file: `pnpm vitest run path/to/test.ts`

## Dev Environment

- Leave `DATABASE_URL` unset to use embedded PGlite (auto-initialized, no Postgres setup needed)
- `pnpm dev` starts API at `http://localhost:3100` with UI served from same origin
- Reset dev DB: `rm -rf data/pglite && pnpm dev`

## Database Change Workflow

1. Edit schema in `packages/db/src/schema/*.ts`
2. Export new tables from `packages/db/src/schema/index.ts`
3. `pnpm db:generate` (compiles schema, then generates migration)
4. `pnpm -r typecheck` to validate
5. `pnpm build` to build all

Migrations output to `packages/db/src/migrations/`.

## Architecture

### Contract Synchronization

When changing schema or API behavior, update all impacted layers in order:
`packages/db` schema -> `packages/shared` types/constants -> `server` routes/services -> `ui` API clients/pages

### Core Invariants

- All entities are company-scoped; enforce company boundaries in routes and services
- Single-assignee task model with atomic issue checkout
- Approval gates for governed actions
- Budget hard-stop auto-pause behavior
- Activity logging for all mutating actions

### Server

Express 5 REST API under `/api`. Two auth paths:
- **Board (humans)**: Better-auth (email/password, OAuth)
- **Agents**: Bearer token JWT via `agent_api_keys` (hashed at rest)

Key paths: `server/src/routes/` (27 route files), `server/src/services/` (68+ service files)

### Adapters

Each adapter in `packages/adapters/` follows the multi-entrypoint pattern:
- `src/index.ts` - types/interfaces
- `src/server/` - server-side (auth, spawn, heartbeat)
- `src/ui/` - React config/status components
- `src/cli/` - CLI integration
- `src/skills/` - packaged agent prompts (optional)

### UI

React 19, Vite, Tailwind CSS 4, Radix UI, React Query for API caching. Pages in `ui/src/pages/`, components in `ui/src/components/`.

### CLI

Commander-based, esbuild bundles all workspace packages into a single file. Entry: `cli/src/index.ts`.

## Lockfile Policy

Do not commit `pnpm-lock.yaml` in pull requests. GitHub Actions owns lockfile regeneration on master.

## PR Verification Checklist

```bash
pnpm -r typecheck
pnpm test:run
pnpm build
```

## Deployment Modes

- **local_trusted** (default): no login, localhost-only, single operator
- **authenticated/private**: login required, for Tailscale/VPN/LAN
- **authenticated/public**: login required, stricter checks, explicit public URL

## Key References

- Product spec: `doc/SPEC-implementation.md` (V1 build contract)
- Long-horizon spec: `doc/SPEC.md`
- Deployment modes: `doc/DEPLOYMENT-MODES.md`
- Contributing: `CONTRIBUTING.md` (PR "thinking path" format required)
- New plans: `doc/plans/YYYY-MM-DD-slug.md`
