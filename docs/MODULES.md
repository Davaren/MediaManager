# Module architecture

Single-repo feature modules with explicit public APIs, a shared kernel, and a thin application shell.

## Layers

| Layer | Path | Role |
|-------|------|------|
| **shared** | `src/shared/` | Types, API contract (`routes.ts`, `api.types.ts`), parsers — no feature UI |
| **kernel** | `src/kernel/` | Cross-feature runtime (media grid host, photo cache, library grid store) |
| **modules** | `src/modules/<name>/` | Vertical feature slices (UI, hooks, orchestration registration) |
| **shell** | `src/shell/` | Bootstrap, session providers, overlay host, thin `AppContent` |
| **navigation** | `src/navigation/` | Route shells; import screens only from `@modules/<name>` |
| **orchestration** | `src/orchestration/` | Global event bus; modules register subscribers via `orchestration/register.ts` |

Server mirrors modules under `server/routes/` (HTTP handlers) and `server/core/modules/` (domain logic).

## Module contract

Each module exposes a single public entry: `src/modules/<name>/index.ts`.

Required exports:

- `register<Name>Orchestration` — wires bus handlers for this feature
- `<Name>ModuleDeps` — injection surface (from `deps.ts`)
- Lazy screen export when the module owns a top-level route

Optional: `capabilities.ts` wrapping `platform/capabilities`.

### Import rules

| From | May import |
|------|------------|
| `shared/` | `shared/`, `platform/` only |
| `kernel/` | `shared/`, `platform/` |
| `modules/<X>/` | `shared/`, `kernel/`, `orchestration` publish API, `shell/session` public API — **not** `modules/<Y>/` internals |
| `shell/` | `@modules/*` public APIs, `navigation/` |
| `navigation/` | `@modules/<name>` only (no deep paths) |

Cross-feature grid/preview UI must use `@kernel/media-host`, not duplicate library or people components.

### Path aliases

- `@shared/*` → `src/shared/*`
- `@shell/*` → `src/shell/*`
- `@kernel/*` → `src/kernel/*`
- `@modules/*` → `src/modules/*`

During migration, legacy paths may re-export from new locations. Shims are removed in the final cleanup phase.

## Orchestration

Modules call `registerHandlers(patch)` from their `orchestration/register.ts` in a `useEffect` (client) or register bus subscribers during bootstrap.

Subscriber implementations live in `src/modules/<name>/orchestration/busSubscribers.ts`; `registry.ts` wires them at bootstrap.

## Server routes

HTTP handlers live in `server/routes/<domain>.ts` and are merged in `server/routes/index.ts`. The route manifest in `src/shared/routes.ts` remains the IPC/HTTP contract.

## Migration checklist (per module)

1. Create `src/modules/<name>/` with `index.ts`, `deps.ts`, `orchestration/register.ts`
2. Move UI and hooks; add re-export shims at old paths
3. Split matching handlers into `server/routes/<name>.ts`
4. Update navigation/shell to import from `@modules/<name>`
5. Move orchestration subscriber blocks into the module
6. Tighten ESLint `no-restricted-paths` for that module to **error**
7. Remove shims when all imports are updated

## ESLint enforcement

`eslint-plugin-import` `no-restricted-paths` warns on cross-module deep imports during migration. Each completed module flips to **error** for its boundary.
