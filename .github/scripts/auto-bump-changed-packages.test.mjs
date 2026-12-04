import assert from 'node:assert/strict'
import test from 'node:test'

import {
  applyAutomaticReleaseBumps,
  planAutomaticReleaseBumps,
} from './auto-bump-changed-packages.mjs'

function pkg(workspace, manifest) {
  return { workspace, path: `/${workspace}/package.json`, manifest: structuredClone(manifest) }
}

test('bumps any changed publishable workspace without a hard-coded package list', () => {
  const currentPackages = [
    pkg('packages/cli', { name: '@thallylabs/cli', version: '0.8.153' }),
    pkg('packages/core', { name: '@thallylabs/core', version: '0.2.20' }),
  ]
  const previousPackages = currentPackages.map(({ workspace, manifest }) => ({
    workspace,
    manifest: { ...manifest },
  }))

  const plan = planAutomaticReleaseBumps({
    currentPackages,
    previousPackages,
    changedPaths: ['packages/cli/src/index.ts'],
  })

  assert.deepEqual(plan.versions, { '@thallylabs/cli': '0.8.154' })
})

test('repairs every independently changed workspace and the full dependant chain', () => {
  const currentPackages = [
    pkg('packages/core', { name: '@thallylabs/core', version: '0.2.20' }),
    pkg('packages/create-thally-docs', { name: 'create-thally-docs', version: '0.10.150' }),
    pkg('packages/mcp', {
      name: '@thallylabs/mcp',
      version: '0.10.151',
      dependencies: {
        '@thallylabs/core': '0.2.20',
        'create-thally-docs': '0.10.150',
      },
    }),
    pkg('packages/cli', {
      name: '@thallylabs/cli',
      version: '0.8.153',
      dependencies: { '@thallylabs/mcp': '0.10.151' },
    }),
  ]
  const previousPackages = currentPackages.map(({ workspace, manifest }) => ({
    workspace,
    manifest: structuredClone(manifest),
  }))

  const plan = planAutomaticReleaseBumps({
    currentPackages,
    previousPackages,
    changedPaths: [
      'packages/core/src/index.ts',
      'packages/create-thally-docs/src/release.ts',
    ],
  })

  assert.deepEqual(plan.versions, {
    '@thallylabs/core': '0.2.21',
    'create-thally-docs': '0.10.151',
    '@thallylabs/mcp': '0.10.152',
    '@thallylabs/cli': '0.8.154',
  })
})
 
test('discovers and bumps transitive publishable dependants and repins exact versions', () => {
  const currentPackages = [
    pkg('packages/create-thally-docs', { name: 'create-thally-docs', version: '1.2.0' }),
    pkg('packages/mcp', {
      name: '@thallylabs/mcp',
      version: '0.10.5',
      dependencies: { 'create-thally-docs': '1.2.0' },
    }),
    pkg('packages/cli', {
      name: '@thallylabs/cli',
      version: '0.8.153',
      dependencies: { '@thallylabs/mcp': '0.10.5' },
    }),
    pkg('packages/internal', {
      name: '@thallylabs/internal',
      version: '1.0.0',
      private: true,
      dependencies: { 'create-thally-docs': '*' },
    }),
  ]
  const previousPackages = currentPackages.map(({ workspace, manifest }) => ({
    workspace,
    manifest: { ...manifest, dependencies: manifest.dependencies ? { ...manifest.dependencies } : undefined },
  }))
  const plan = planAutomaticReleaseBumps({
    currentPackages,
    previousPackages,
    changedPaths: ['packages/create-thally-docs/src/record.ts'],
  })

  assert.deepEqual(plan.versions, {
    'create-thally-docs': '1.2.1',
    '@thallylabs/mcp': '0.10.6',
    '@thallylabs/cli': '0.8.154',
  })

  const lockfile = {
    packages: Object.fromEntries(currentPackages.map((item) => [
      item.workspace,
      {
        version: item.manifest.version,
        ...(item.manifest.dependencies ? { dependencies: { ...item.manifest.dependencies } } : {}),
        ...(item.manifest.optionalDependencies ? { optionalDependencies: { ...item.manifest.optionalDependencies } } : {}),
        ...(item.manifest.peerDependencies ? { peerDependencies: { ...item.manifest.peerDependencies } } : {}),
      },
    ])),
  }
  applyAutomaticReleaseBumps({ currentPackages, lockfile, plan })

  assert.equal(currentPackages[1].manifest.dependencies['create-thally-docs'], '1.2.1')
  assert.equal(currentPackages[2].manifest.dependencies['@thallylabs/mcp'], '0.10.6')
  assert.equal(lockfile.packages['packages/mcp'].version, '0.10.6')
  assert.equal(lockfile.packages['packages/mcp'].dependencies['create-thally-docs'], '1.2.1')
  assert.equal(currentPackages[3].manifest.version, '1.0.0')
})

test('preserves an intentional higher version and refuses a version downgrade', () => {
  const currentPackages = [
    pkg('packages/cli', { name: '@thallylabs/cli', version: '0.9.0' }),
  ]
  const previousPackages = [
    { workspace: 'packages/cli', manifest: { name: '@thallylabs/cli', version: '0.8.153' } },
  ]
  const plan = planAutomaticReleaseBumps({
    currentPackages,
    previousPackages,
    changedPaths: ['packages/cli/src/index.ts'],
  })
  assert.equal(plan.versions['@thallylabs/cli'], '0.9.0')

  currentPackages[0].manifest.version = '0.8.100'
  assert.throws(() => planAutomaticReleaseBumps({
    currentPackages,
    previousPackages,
    changedPaths: ['packages/cli/src/index.ts'],
  }), /behind its base version/)
})

test('repins private workspace consumers and their lockfile entries without releasing them', () => {
  const currentPackages = [
    pkg('packages/cli', { name: '@thallylabs/cli', version: '0.8.153' }),
    pkg('packages/internal', {
      name: '@thallylabs/internal',
      version: '1.0.0',
      private: true,
      dependencies: { '@thallylabs/cli': '0.8.153' },
    }),
  ]
  const previousPackages = currentPackages.map(({ workspace, manifest }) => ({
    workspace,
    manifest: structuredClone(manifest),
  }))
  const plan = planAutomaticReleaseBumps({
    currentPackages,
    previousPackages,
    changedPaths: ['packages/cli/src/index.ts'],
  })
  const lockfile = {
    packages: {
      'packages/cli': { version: '0.8.153' },
      'packages/internal': {
        version: '1.0.0',
        dependencies: { '@thallylabs/cli': '0.8.153' },
      },
    },
  }

  applyAutomaticReleaseBumps({ currentPackages, lockfile, plan })

  assert.equal(currentPackages[0].manifest.version, '0.8.154')
  assert.equal(currentPackages[1].manifest.version, '1.0.0')
  assert.equal(currentPackages[1].manifest.dependencies['@thallylabs/cli'], '0.8.154')
  assert.equal(lockfile.packages['packages/internal'].version, '1.0.0')
  assert.equal(lockfile.packages['packages/internal'].dependencies['@thallylabs/cli'], '0.8.154')
})

test('fails closed when a workspace lockfile entry is missing', () => {
  const currentPackages = [
    pkg('packages/cli', { name: '@thallylabs/cli', version: '0.8.153' }),
  ]
  const previousPackages = [
    { workspace: 'packages/cli', manifest: { name: '@thallylabs/cli', version: '0.8.153' } },
  ]
  const plan = planAutomaticReleaseBumps({
    currentPackages,
    previousPackages,
    changedPaths: ['packages/cli/src/index.ts'],
  })
  assert.throws(() => applyAutomaticReleaseBumps({
    currentPackages,
    lockfile: { packages: {} },
    plan,
  }), /missing workspace packages\/cli/)
})
