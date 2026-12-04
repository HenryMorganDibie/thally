import { chmodSync, copyFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = process.cwd()
const result = spawnSync('git', ['rev-parse', '--git-path', 'hooks'], {
  cwd: root,
  encoding: 'utf8',
})
if (result.status !== 0) {
  throw new Error('Run setup:hooks from inside a Thally Git checkout.')
}

const hooksDirectory = resolve(root, result.stdout.trim())
const destination = resolve(hooksDirectory, 'pre-commit')
const source = resolve(root, '.githooks/pre-commit')

mkdirSync(dirname(destination), { recursive: true })
copyFileSync(source, destination)
chmodSync(destination, 0o755)
console.log(`Installed Thally release preflight at ${destination}`)
