# PrepLoop Sandbox Runner (Docker / gVisor)

Dedicated container-isolation service for executing untrusted user code outside the main backend host.

## Isolation Guarantees
- Ephemeral container per submission (`--rm`)
- No network access (`--network=none`)
- Read-only root filesystem (`--read-only`) + bounded `tmpfs` (`64m`)
- Resource limits: `256m` memory (no swap), `1` CPU, `64` PIDs
- Dropped capabilities (`--cap-drop=ALL`), `no-new-privileges`, UID/GID `65534`
- Optional **gVisor** (`SANDBOX_RUNTIME=runsc`) for user-space kernel isolation
- Bearer token auth (`SANDBOX_RUNNER_TOKEN`, verified via `timingSafeEqual`)

## Environment Variables
| Variable | Purpose | Default |
|---|---|---|
| `SANDBOX_RUNNER_TOKEN` | Required shared secret for backend requests | *(none — fails closed)* |
| `SANDBOX_RUNTIME` | Docker runtime (`runc` or `runsc` for gVisor) | `runc` |
| `MAX_CONCURRENT_JOBS` | Parallel container cap | `4` |
| `PORT` | HTTP listen port | `8200` |

## Wiring the Backend
Set on the PrepLoop backend:
```env
SANDBOX_RUNNER_URL=https://sandbox.internal.preploop.me
SANDBOX_RUNNER_TOKEN=<same strong random secret>
```

> **Production fail-closed behavior:** In `NODE_ENV=production`, non-JS/TS/SQL execution returns a configuration error unless `SANDBOX_RUNNER_URL` is set (or `ALLOW_UNSAFE_LOCAL_EXECUTION=true` is explicitly opted into for isolated environments).
