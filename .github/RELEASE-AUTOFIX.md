# Release preflight and safe auto-repair

Thally's release contract is derived from the current npm workspace graph. The
local pre-commit hook runs the same style of workspace discovery before a
commit is created.

## One-time setup

After cloning the repository and installing dependencies, run:

```sh
npm run setup:hooks
```

The hook uses `upstream/main` when that ref exists, otherwise `origin/main`.
Fetch the base branch before committing if the hook says the ref cannot be
resolved. You can override it for a commit with `THALLY_RELEASE_BASE`.

## What it repairs

When files under a publishable `packages/<workspace>` directory change, the
preflight:

- discovers the changed workspace from Git, not a hard-coded package list;
- discovers transitive publishable dependants from their dependency manifests;
- applies a patch version only where the package version has not already been
  advanced;
- preserves an intentional higher version;
- repins internal runtime dependencies to exact workspace versions;
- synchronizes public and private workspace version/dependency records in the
  root `package-lock.json`; and
- stages only the manifest and lockfile files that the repair actually changed.

The repair is deterministic and bounded. It does not rewrite package source,
guess major/minor release intent, remove or rename published packages, or
change release policy. Those cases remain explicit human decisions.

## Manual use

Run the repair without committing:

```sh
node .github/scripts/auto-bump-changed-packages.mjs --base upstream/main
```

Then inspect the manifest and lockfile diff before committing.

## CI remains authoritative

GitHub Actions still runs the release contract and all applicable tests. The
local hook prevents the known class of package-version/lockfile failures from
being pushed accidentally; it cannot guarantee that unrelated tests, builds,
external services, or platform-specific jobs will pass.

Fork pull-request workflows may require maintainer approval. The hook does not
attempt to bypass GitHub's approval or repository permission controls.
