# CLAUDE.md

`@shiftbloom-studio/symphony-state` is an npm library that orchestrates several state sources
(server caches, UI state, URL params, browser storage) through a Conductor with atomic
transactions, derived sections and reconciliation. Demo and docs site: https://state.shiftbloom.studio

## Stack

TypeScript library built with tsup (ESM + CJS, many subpath exports), Jest 30 + ts-jest +
Testing Library, ESLint 10 (zero warnings), Prettier, Changesets for releases. React, zustand,
redux and `@tanstack/query-core` are peer dependencies (the last three optional). `engines.node`
is `>=24`; CI runs Node 24 and 26. `demo/` is a Next.js 16 static export on Cloudflare Workers.

## Layout

- `src/core/` conductor, orchestrator (multi-source precedence), scheduler, section helpers, types.
- `src/adapters/` atom, external store, url, zustand, redux, query (each its own entry point).
- `src/react/` provider, hooks, `createSymphony`, `SymphonyScript`; `src/devtools/` panel.
- `src/index.ts` core public API. Other entry points are mapped in `package.json` `exports` and
  built by `tsup.config.ts`.
- `tests/` Jest tests (core, adapter, react). `docs/` recipes (`recipe-*.md`). `demo/` demo app.

## Commands

```bash
npm ci
npm test            # jest (npm run test:ci in CI)
npm run lint        # eslint, --max-warnings=0
npm run typecheck   # tsc --noEmit
npm run build       # tsup into dist/
npm run changeset   # add a changeset for user-facing changes
cd demo && npm ci && npm run dev    # demo on port 3030 (builds the lib if dist/ is missing)
cd demo && npm run build            # static export to demo/out; npm run preview serves via wrangler
```

CI (`.github/workflows/ci.yml`) runs install, lint, typecheck, tests and build. Releases go
through Changesets and `release.yml` (npm publish with provenance). The demo is deployed by
Cloudflare Workers Builds with root directory `demo` (`npx wrangler deploy`).

## Conventions

- Conventional Commits, squash merge, English (German is fine in discussions). Node 26 locally.
- User-facing changes need a changeset. New adapters or entry points need a `package.json`
  `exports` entry and a tsup entry.
- Recipes go in `docs/recipe-*.md`, linked from the README.
- Contribution flow: comment on an issue and wait for assignment before building. People must
  stand behind every submitted line (see CONTRIBUTING.md).

## Gotchas

- Core must stay SSR-safe: no unguarded `window`/`document` use.
- Updates are staged and committed atomically in dependency order inside `conductor.transaction`.
- Orchestrated adapter precedence is `priority` then `updatedAt`, with `staleAfterMs` protection.
- `demo/` consumes the library via `file:..` (`demo/scripts/link-lib.mjs`); build the root first.
- Imprint/privacy pages in the demo read `OPERATOR_*` build variables (`demo/.env.example`);
  never commit real values.
