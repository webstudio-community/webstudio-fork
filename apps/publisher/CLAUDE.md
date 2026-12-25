# CLAUDE.md — publisher

Node.js service (ESM, no build step, no npm dependencies): the whole service is
`server.mjs`. API and environment variables: see README.

## Images

- The builder image runs it with the `publisher` command
  (`apps/builder/docker-entrypoint.sh`), which drops the builder's `NODE_ENV` and
  `PORT`: with `NODE_ENV=production`, npm skips the sites' devDependencies.
- `Dockerfile` builds the former `webstudio-publisher` image. System packages
  must match the builder's `runner` stage.

## Publish targets: `renderMode` × `host`

| target                        | pipeline                                                             |
| ----------------------------- | -------------------------------------------------------------------- |
| `ssg:local`                   | `publishBuild`: vike prerender → `/var/publish/<host>/`, atomic swap |
| `ssr:local`                   | `publishBuildSsr`: one container per domain, blue/green switch       |
| `ssg:cloudflare`              | `publishBuildCloudflare`: `wrangler pages deploy`                    |
| `ssg:ssh`                     | `publishBuildSsh`: rsync to a remote server                          |
| `ssr:coolify` / `ssg:coolify` | image → `REGISTRY_URL` → Coolify deploy webhook                      |

- Request → pipeline mapping: `RENDER_HOSTS`, `normalizeTarget`, `availableTargets`.
- `/var/work/<domain>/state.json` stores the previous mode (`ssg`, `docker`,
  `cloudflare`, `ssh`, `coolify`) so the next publish can tear it down once the new
  version is live, and
  `restoreTargets()` restarts containers and Cloudflare staging routes on boot.
- Jobs run one at a time per domain (`domainQueues`), capped globally by
  `MAX_CONCURRENT_PUBLISHES`.
- The proxy (`PROXY_PORT`) serves every site: SSR → `<container>:3000`,
  Cloudflare staging → `<project>.pages.dev`, SSG → `/var/publish/<host>/`.

## Pitfalls

- **CLI**: run via `WEBSTUDIO_CLI` (npx from the builder's `/npm/` registry,
  `@webstudio-community/cli`). The upstream `webstudio` npm CLI is rejected by
  the fork's API. Never go back to `npm install -g webstudio`.
- **Generated sites install `@webstudio-is/*` from npm upstream**: a fork fix on
  those packages never reaches them. Patch inside the build (`patch-navlink.cjs`)
  or through the CLI template.
- The SSG template pins vike: never override it here, text pages need that version.
- `PINNED_ROLLUP` works around rollup 4.68.6 on musl; drop once fixed.
- `patchDataFilesForPrerender`: `pageContext.headers` is empty at prerender.
- Cloudflare: wrangler comes from the template's `node_modules`, the project is
  created explicitly (wrangler 4), and it is never deleted by the publisher.
- Coolify: no Coolify credentials, no polling; `isSafeWebhookUrl` blocks SSRF.
- Every logged command goes through `redactSecrets()`.

## CI

`publisher.yml`: `node --check`, `node --test` (`server.test.mjs`, with stub
`docker`, `npx` and `npm`), a real start + `GET /health`, hadolint.
`docker-publish.yml` also starts it from the builder image. A new required
environment variable needs a value in both health checks.
