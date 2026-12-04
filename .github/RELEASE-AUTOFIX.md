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
- synchronizes public and private workspace version/dependency records;
- regenerates the complete root `package-lock.json` with the repository's npm
  version, including missing transitive package resolutions; and
- stages only the package manifests and lockfile files that the repair changed.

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

GitHub Actions still runs the release contract and all applicable tests. On the
consolidation branch, the push-triggered repair workflow also applies deterministic
version/dependency repairs, regenerates the lockfile, and requires `npm ci` to
succeed before it commits the repair. This does not attempt to repair arbitrary
application test failures, build failures, external services, or platform-specific
failures; those remain visible CI failures for human investigation.

Fork pull-request workflows may require maintainer approval. The hook does not
attempt to bypass GitHub's approval or repository permission controls.
