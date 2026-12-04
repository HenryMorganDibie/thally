/**
 * Pristine refresh of owner files.
 *
 * `.github/**` and similar paths are userOwnedNeverOverwrite, so a starter fix
 * to CI never reaches existing sites and their framework updates can fail
 * indefinitely. A release may mark such paths pristineRefreshEligible: the
 * updater then refreshes a file only while it is byte-identical to the recorded
 * starter's copy (or absent on both sides), and reports edited files instead.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'

import { STABLE_SCAFFOLD_RELEASE, type ScaffoldOwnershipContract } from '../release.js'
import {
  applyStarterRuntimeSyncPlan,
  isPristineRefreshPath,
  mergeStarterOwnershipContracts,
  parseStarterOwnershipContract,
  planStarterRuntimeSync,
} from '../starter-sync.js'

const directories: string[] = []

const BASE: ScaffoldOwnershipContract = {
  frameworkSyncEligible: ['src/components/**'],
  userOwnedNeverOverwrite: ['.github/**', 'src/content/**'],
  manualReview: [],
}

const REFRESHABLE: ScaffoldOwnershipContract = {
  ...BASE,
  pristineRefreshEligible: ['.github/workflows/ci.yml', '.github/scripts/**'],
}

function directory(prefix: string): string {
  const result = mkdtempSync(join(tmpdir(), prefix))
  directories.push(result)
  return result
}

function write(root: string, path: string, content: string): void {
  const target = join(root, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
}

function read(root: string, path: string): string {
  return readFileSync(join(root, path), 'utf8')
}

/** Old starter, new starter and a customer tree created from the old starter. */
function fixture() {
  const old = directory('thally-pristine-old-')
  const next = directory('thally-pristine-next-')
  const target = directory('thally-pristine-target-')
  for (const root of [old, target]) {
    write(root, '.github/workflows/ci.yml', 'ci: v1\n')
    write(root, '.github/scripts/verify.mjs', 'verify: v1\n')
  }
  write(next, '.github/workflows/ci.yml', 'ci: v2\n')
  write(next, '.github/scripts/verify.mjs', 'verify: v2\n')
  return { old, next, target }
}

afterEach(() => {
  for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true })
})

describe('pristine owner-file refresh', () => {
  it('leaves owner files untouched when no rule opts in (existing behaviour)', () => {
    const { old, next, target } = fixture()
    const plan = planStarterRuntimeSync(old, next, target, BASE)
    expect(plan.pristineRefreshPaths).toBeUndefined()
    expect(plan.ownerReviewPaths).toBeUndefined()
    applyStarterRuntimeSyncPlan(next, target, plan, BASE, { confirmed: true })
    expect(read(target, '.github/workflows/ci.yml')).toBe('ci: v1\n')
  })

  it('refreshes owner files that are byte-identical to the recorded starter', () => {
    const { old, next, target } = fixture()
    const plan = planStarterRuntimeSync(old, next, target, REFRESHABLE)
    expect(plan.pristineRefreshPaths).toEqual(['.github/scripts/verify.mjs', '.github/workflows/ci.yml'])
    expect(plan.copyPaths).toEqual([])
    // Plans cross the CLI boundary as ordinary JSON.
    applyStarterRuntimeSyncPlan(next, target, JSON.parse(JSON.stringify(plan)), REFRESHABLE, { confirmed: true })
    expect(read(target, '.github/workflows/ci.yml')).toBe('ci: v2\n')
    expect(read(target, '.github/scripts/verify.mjs')).toBe('verify: v2\n')
  })

  it('reports edited owner files and never writes them', () => {
    const { old, next, target } = fixture()
    write(target, '.github/workflows/ci.yml', 'ci: v1\ncustom: step\n')
    const plan = planStarterRuntimeSync(old, next, target, REFRESHABLE)
    expect(plan.pristineRefreshPaths).toEqual(['.github/scripts/verify.mjs'])
    expect(plan.ownerReviewPaths).toEqual(['.github/workflows/ci.yml'])
    applyStarterRuntimeSyncPlan(next, target, plan, REFRESHABLE, { confirmed: true })
    expect(read(target, '.github/workflows/ci.yml')).toBe('ci: v1\ncustom: step\n')
  })

  it('adds a new upstream owner file only when it is absent on both sides', () => {
    const { old, next, target } = fixture()
    write(next, '.github/scripts/new-check.mjs', 'new: v2\n')
    const plan = planStarterRuntimeSync(old, next, target, REFRESHABLE)
    expect(plan.pristineRefreshPaths).toContain('.github/scripts/new-check.mjs')
    applyStarterRuntimeSyncPlan(next, target, plan, REFRESHABLE, { confirmed: true })
    expect(read(target, '.github/scripts/new-check.mjs')).toBe('new: v2\n')
  })

  it('never deletes owner files and never recreates files the customer removed', () => {
    const { old, next, target } = fixture()
    rmSync(join(next, '.github/scripts/verify.mjs'))
    rmSync(join(target, '.github/workflows/ci.yml'))
    const plan = planStarterRuntimeSync(old, next, target, REFRESHABLE)
    expect(plan.pristineRefreshPaths).toBeUndefined()
    expect(plan.ownerReviewPaths).toEqual(['.github/workflows/ci.yml'])
    expect(plan.deletePaths).toEqual([])
    applyStarterRuntimeSyncPlan(next, target, plan, REFRESHABLE, { confirmed: true })
    expect(read(target, '.github/scripts/verify.mjs')).toBe('verify: v1\n')
    expect(existsSync(join(target, '.github/workflows/ci.yml'))).toBe(false)
  })

  it('ignores files outside the eligible rules, even in the same owner directory', () => {
    const { old, next, target } = fixture()
    for (const root of [old, target]) write(root, '.github/workflows/deploy.yml', 'deploy: v1\n')
    write(next, '.github/workflows/deploy.yml', 'deploy: v2\n')
    const plan = planStarterRuntimeSync(old, next, target, REFRESHABLE)
    expect(plan.pristineRefreshPaths).not.toContain('.github/workflows/deploy.yml')
    expect(plan.ownerReviewPaths).toBeUndefined()
  })

  it('refuses a plan that lists an ineligible owner path for refresh', () => {
    const { old, next, target } = fixture()
    write(old, 'src/content/index.mdx', 'mine\n')
    write(target, 'src/content/index.mdx', 'mine\n')
    write(next, 'src/content/index.mdx', 'theirs\n')
    const plan = planStarterRuntimeSync(old, next, target, REFRESHABLE)
    const tampered = {
      ...plan,
      pristineRefreshPaths: [...(plan.pristineRefreshPaths ?? []), 'src/content/index.mdx'],
      targetPreconditions: { ...plan.targetPreconditions, 'src/content/index.mdx': { kind: 'file' as const, sha256: 'x' } },
    }
    expect(() => applyStarterRuntimeSyncPlan(next, target, tampered, REFRESHABLE, { confirmed: true }))
      .toThrow('refused owner path src/content/index.mdx')
    expect(read(target, 'src/content/index.mdx')).toBe('mine\n')
    expect(read(target, '.github/workflows/ci.yml')).toBe('ci: v1\n')
  })

  it('aborts without writing when a pristine file changes after planning', () => {
    const { old, next, target } = fixture()
    const plan = planStarterRuntimeSync(old, next, target, REFRESHABLE)
    write(target, '.github/workflows/ci.yml', 'ci: v1\nedited meanwhile\n')
    expect(() => applyStarterRuntimeSyncPlan(next, target, plan, REFRESHABLE, { confirmed: true }))
      .toThrow('changed after planning')
    expect(read(target, '.github/workflows/ci.yml')).toBe('ci: v1\nedited meanwhile\n')
    expect(read(target, '.github/scripts/verify.mjs')).toBe('verify: v1\n')
  })

  it('never treats the provenance manifest as refreshable', () => {
    const contract = mergeStarterOwnershipContracts(REFRESHABLE, {
      ...REFRESHABLE,
      pristineRefreshEligible: [STABLE_SCAFFOLD_RELEASE.source.manifestPath],
    })
    expect(isPristineRefreshPath(STABLE_SCAFFOLD_RELEASE.source.manifestPath, contract)).toBe(false)
  })

  it('takes refresh eligibility from the target release only', () => {
    expect(mergeStarterOwnershipContracts(REFRESHABLE, BASE).pristineRefreshEligible).toBeUndefined()
    expect(mergeStarterOwnershipContracts(BASE, REFRESHABLE).pristineRefreshEligible)
      .toEqual(['.github/workflows/ci.yml', '.github/scripts/**'])
  })

  it('round-trips manifests with and without the optional field, and validates rules', () => {
    expect(parseStarterOwnershipContract(BASE)).toEqual(BASE)
    expect(parseStarterOwnershipContract(REFRESHABLE)).toEqual(REFRESHABLE)
    expect(() => parseStarterOwnershipContract({ ...BASE, pristineRefreshEligible: ['../ci.yml'] }))
      .toThrow('invalid pristineRefreshEligible')
  })
})
