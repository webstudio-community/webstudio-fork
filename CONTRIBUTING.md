# Contributing

This fork makes Webstudio easy to self-host. Changes that are useful to every
Webstudio user belong in [upstream](https://github.com/webstudio-is/webstudio).

## Before you code

Issues live in
[webstudio-self-host](https://github.com/webstudio-community/webstudio-self-host/issues).
Open one or comment on an existing one before a feature or a large change, so
that we agree on the approach first. Typos and fixes of a few lines don't need
an issue.

## Set up

You need Node 22, pnpm and Docker. Fork the repository, then branch from
`develop`: `main` only mirrors upstream.

```bash
pnpm install
pnpm --filter='@webstudio-is/builder' test -- run <file>   # one test file
pnpm lint
pnpm -r typecheck
```

To run the builder, see "Local backend" in [CLAUDE.md](./CLAUDE.md), which also
lists the code conventions and known pitfalls.

## Open the pull request

- Target `develop`.
- Title: `type(scope): summary`, for example `fix(publish): keep the last site online`.
- Fill in the template and link the issue.
- Keep one topic per PR, with tests next to the source.
- Keep the difference with upstream small: we rebase on it every week.

## What happens next

- CI runs on its own. Your first PR waits for a maintainer to start it.
- A comment lists anything missing from the description. It never blocks the PR.
- PRs from external forks build the Docker image without publishing it. A
  maintainer can publish a test image if one is needed.
- PRs are squash-merged into `develop`, which publishes the `develop` image. Once
  tested, `develop` is promoted to `release`, which publishes the `latest` image.

`packages/sdk-components-animation` is proprietary: please don't change it.
