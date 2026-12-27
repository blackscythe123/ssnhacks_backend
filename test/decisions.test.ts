import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(p, 'utf8')
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]))

// Locked decisions from the 27-28 Dec 2026 planning. See docs/decisions.md.
describe('locked decisions', () => {
  it('login_uses_cognito_not_firebase', () => {
    const pkg = JSON.parse(read('package.json'))
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
    expect(deps.filter((d) => /firebase/i.test(d))).toEqual([])
    for (const f of files('src')) expect(read(f), f).not.toMatch(/firebase/i)
  })

  it('aws_sdk_is_not_bundled_into_the_lambda', () => {
    expect(JSON.parse(read('package.json')).scripts.build).toContain('--external:@aws-sdk/*')
  })
})
