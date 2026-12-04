/**
 * Safely prepare package releases for any changed publishable workspace.
 *
 * Unlike bump-release-packages.mjs (which handles the scaffold release chain),
 * this discovers changed workspaces and their publishable dependants from the
 * current npm workspace graph. It only applies deterministic patch bumps.
 * Removed/renamed packages and invalid version histories are left for review.
 */

import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies']
const VERSION_RE = /^(\\d+)\\.(\\d+)\\.(\\d+)$/

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
  if (result.status !== 0) throw new Error(result.stderr.trim() || `git ${args.join(' ')} failed`)
  return result.stdout
}

function parseVersion(value, name) {
  const match = VERSION_RE.exec(value ?? '')
  if (!match) throw new Error(`${name} must use a stable semantic version; received ${value}.`)
  return match.slice(1).map(Number)
}

function compareVersions(left, right, name) {
  const a = parseVersion(left, name)
  const b = parseVersion(right, name)
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1
  }
  return 0
}

function patch(version, name) {
  const parts = parseVersion(version, name)
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`
}

function readCurrentPackages(root) {
  return readdirSync(resolve(root, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => {
      const workspace = `packages/${entry.name}`
      const path = resolve(root, workspace, 'package.json')
      return { workspace, path, manifest: JSON.parse(readFileSync(path, 'utf8')) }
    })
}

function readPreviousPackages(root, baseSha) {
  const paths = git(root, ['ls-tree', '-r', '--name-only', baseSha, '--', 'packages/'])
    .split('\\n')
    .filter((path) => /^packages\\/[^/]+\\/package\\.json$/.test(path))
  return paths.map((path) => ({
    workspace: path.slice(0, -'/package.json'.length),
    manifest: JSON.parse(git(root, ['show', `${baseSha}:${path}`])),
  }))
}

export function planAutomaticReleaseBumps({ currentPackages, previousPackages, changedPaths }) {
  const current = new Map(currentPackages.map((item) => [item.workspace, item]))
  const previous = new Map(previousPackages.map((item) => [item.workspace, item.manifest]))
  const byName = new Map()

  for (const item of currentPackages) {
    const { name, version, private: isPrivate } = item.manifest
    if (!name || byName.has(name)) throw new Error(`${item.workspace} has a missing or duplicate package name.`)
    if (isPrivate !== true) parseVersion(version, name)
    byName.set(name, item)
  }

  const changed = new Set()
  for (const path of changedPaths) {
    const match = /^(packages\\/[^/]+)\\//.exec(path)
    if (match) changed.add(match[1])
  }

  for (const workspace of previous.keys()) {
    if (!current.has(workspace) && previous.get(workspace)?.private !== true) {
      throw new Error(`Removed publishable workspace ${workspace} needs a separate sunset plan.`)
    }
  }

  const selected = new Set()
  for (const workspace of changed) {
    const item = current.get(workspace)
    if (item && item.manifest.private !== true) selected.add(item.manifest.name)
  }

  // Include every publishable workspace that embeds an exact dependency on a
  // selected package, recursively. This is derived from manifests, not a list.
  let expanded = true
  while (expanded) {
    expanded = false
    for (const item of currentPackages) {
      if (item.manifest.private === true || selected.has(item.manifest.name)) continue
      const dependencies = DEPENDENCY_FIELDS.flatMap((field) =>
        Object.keys(item.manifest[field] ?? {}),
      )
      if (dependencies.some((name) => selected.has(name))) {
        selected.add(item.manifest.name)
        expanded = true
      }
    }
  }

  const versions = {}
  for (const item of currentPackages) {
    const manifest = item.manifest
    if (!selected.has(manifest.name)) continue
    const old = previous.get(item.workspace)
    if (!old) {
      versions[manifest.name] = manifest.version
      continue
    }
    if (old.name !== manifest.name) {
      throw new Error(`${item.workspace} changed package identity; manual release review is required.`)
    }
    const comparison = compareVersions(manifest.version, old.version, manifest.name)
    if (comparison < 0) {
      throw new Error(`${manifest.name} version ${manifest.version} is behind its base version ${old.version}.`)
    }
    versions[manifest.name] = comparison === 0 ? patch(manifest.version, manifest.name) : manifest.version
  }

  return { selected, versions }
}

export function applyAutomaticReleaseBumps({ currentPackages, lockfile, plan }) {
  for (const item of currentPackages) {
    const manifest = item.manifest
    if (!plan.selected.has(manifest.name)) continue
    manifest.version = plan.versions[manifest.name]
    for (const field of DEPENDENCY_FIELDS) {
      for (const dependencyName of Object.keys(manifest[field] ?? {})) {
        if (plan.versions[dependencyName]) manifest[field][dependencyName] = plan.versions[dependencyName]
      }
    }
  }

  // Keep npm's workspace lock records exactly aligned with the manifests.
  for (const item of currentPackages) {
    const manifest = item.manifest
    if (manifest.private === true) continue
    const locked = lockfile.packages?.[item.workspace]
    if (!locked) throw new Error(`package-lock.json is missing workspace ${item.workspace}.`)
    locked.version = manifest.version
    for (const field of DEPENDENCY_FIELDS) {
      if (manifest[field] && Object.keys(manifest[field]).length) {
        locked[field] = structuredClone(manifest[field])
      } else {
        delete locked[field]
      }
    }
  }
}

export function autoBumpChangedPackages(rootDirectory, baseRef) {
  const root = resolve(rootDirectory)
  const baseSha = git(root, ['rev-parse', '--verify', `${baseRef}^{commit}`]).trim()
  const changedPaths = git(root, ['diff', '--name-only', '-z', baseSha, '--', 'packages/'])
    .split('\\0').filter(Boolean)
  if (changedPaths.length === 0) return { changed: false, packages: [] }

  const currentPackages = readCurrentPackages(root)
  const previousPackages = readPreviousPackages(root, baseSha)
  const plan = planAutomaticReleaseBumps({ currentPackages, previousPackages, changedPaths })
  if (plan.selected.size === 0) return { changed: false, packages: [] }

  const lockfilePath = resolve(root, 'package-lock.json')
  const lockfile = JSON.parse(readFileSync(lockfilePath, 'utf8'))
  applyAutomaticReleaseBumps({ currentPackages, lockfile, plan })

  for (const item of currentPackages) {
    writeFileSync(item.path, `${JSON.stringify(item.manifest, null, 2)}\\n`)
  }
  writeFileSync(lockfilePath, `${JSON.stringify(lockfile, null, 2)}\\n`)

  return {
    changed: true,
    packages: [...plan.selected].sort().map((name) => ({ name, version: plan.versions[name] })),
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const baseIndex = process.argv.indexOf('--base')
  const baseRef = baseIndex >= 0 ? process.argv[baseIndex + 1] : null
  if (!baseRef) throw new Error('Pass --base with the target branch or base commit.')
  const result = autoBumpChangedPackages(process.cwd(), baseRef)
  if (!result.changed) {
    console.log('No changed publishable workspaces need a release bump.')
  } else {
    console.log(`Prepared release versions: ${result.packages.map((item) => `${item.name}@${item.version}`).join(', ')}`)
  }
}
