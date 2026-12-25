# Community Fork — Changes Over Upstream

`develop` = `upstream/main` + this patch series, rebased on top of upstream at
every sync. `release` is the last `develop` commit promoted after testing:

1. `docs: fork documentation` — this file, CLAUDE.md, README, the Ponytail skills in `.claude/skills`
2. `feat(docker): self-host build support for the builder` — Dockerfile, entrypoint, production server, deps/build fixes, WSL dev setup
3. `fix(s3): MinIO compatibility for asset upload and serving` — SigV4 signer, undici header workarounds
4. `feat(domains): self-hosted custom domains` — real DNS TXT verification, Entri without Pro plan, apex domains, `customDomains` protocol
5. `feat(publish): self-hosted publishing with SSR/SSG modes` — `SELF_HOSTED_PUBLISHER_URL`, status callback, build mode selection; the publisher itself (`apps/publisher`), shipped in the builder image
6. `feat(build-router): migrate build REST endpoints to tRPC`
7. `fix(pages): add PageTemplate schema and fix pageTemplates Map deserialization`
8. `ci: docker publish/cleanup and upstream sync workflows` — image build on PR/develop/release, manual promotion of `develop` to `release`, GHCR pruning, scheduled upstream sync (publisher rebuild trigger, fixture-stamp conflict auto-resolution, flaky CLI test retry, deterministic `bundleVersion` re-stamp script); contribution guide, PR template and a comment-only check of external PRs
9. `fix(webhook-form): make Webhook Form work in SSG sites with a single bot field` — the generated SSG site ships both forms (`app/webhook-form.tsx`, `app/resource-form.tsx`), which send their HTTP requests from the browser; the publish audit blocks forms that need a server
10. `feat(mcp): instance-served CLI for MCP clients` — builder image packs a CLI from its own commit and serves it as an npm registry (`/npm/`), so MCP writes stay compatible without tracking upstream's npm CLI; no upstream update nudge for `-fork-<sha>` versions
11. `feat: LottiePlayer component (pending upstream #5849)` — Lottie JSON player + asset thumbnails in the builder; the CLI ships the component inside generated sites (`app/lottie-player.tsx`, `community-lottie-player.ts`) since they install upstream's `sdk-components-react` from npm; drop when upstream merges webstudio-is/webstudio#5849
12. `feat(self-host): implement BACKUP_RETENTION for automatic backup cleanup` — `BACKUP_RETENTION` cleanup of old published builds after each publish
13. `fix: preview animations in the canvas without the private submodule` — canvas aliases the animation entry to the upstream npm build when the private submodule is absent
14. `fix(project): close unterminated JSDoc comment in softDeleteProject` — unclosed JSDoc swallowed `softDeleteProject`
15. `feat(self-host): accounts, invitations and plan management` — `ADMIN_EMAIL` / `ADMIN_PASSWORD`, `SIGNUP_MODE`, password accounts with SMTP invitations and resets, `/admin` for users and plans, revocable sessions; writes upstream `Product` / `TransactionLog`
16. `feat(self-host): send form emails through SMTP` — SSR sites post form emails to the builder (`/rest/form-email`) with a per-project token; previews use the same mail server
17. `feat(assets): trash for deleted assets` — trash in the Assets panel, the dashboard and `/admin`, for deleted projects too; restore with the original id, daily erasure from the database and storage after 30 days, with the published files no project claims (`ASSET_TRASH_CLEANUP=on|dry-run|off`)
18. `feat(self-host): marketplace shared between instances` — each instance has its own marketplace, projects are listed for the instance or, once the admin approves, for everyone (`MARKETPLACE_SHARING=off|instance|public`); users and the admin follow other instances (`MARKETPLACE_USER_SOURCES`), read from `/rest/marketplace` by the browser; the dashboard no longer links to upstream's templates

> **Maintainers**: new PRs are squash-merged on `develop`, then folded into the
> relevant patch (or added as a new one, updating this list) at the next
> regroup (automatic once `develop` exceeds 22 patch commits; each PR names its
> patch in a `Patch:` line). When a change is accepted upstream, drop it from the series
> and from this list. History before the 2026-07-16 squash is preserved under
> the `backup/develop-pre-squash` tag.
