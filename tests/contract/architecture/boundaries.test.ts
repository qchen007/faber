import { readdirSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { expect, test } from 'vitest'

// These are source dependencies. Runtime calls through injected ports can go the other way.
const allowed: Record<string, string[]> = {
  actions: [], artifacts: [], commands: [], kernel: [], sources: [], automation: [],
  extensions: ['commands'],
  runtime: ['actions', 'artifacts', 'commands', 'extensions'],
  protocol: ['runtime/domain', 'runtime/events', 'artifacts'],
  sdk: ['protocol', 'artifacts'],
  adapters: ['runtime', 'runtime/domain', 'runtime/events', 'artifacts'],
}

test('框架只依赖允许的公共入口，不反向引用桌面和内置资源', () => {
  const violations: string[] = []
  const root = resolve('packages')
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts')) continue
    const module = file.split(sep)[0]!
    const path = resolve(root, file)
    const code = readFileSync(path, 'utf8')
    for (const [, source] of code.matchAll(/(?:from\s+|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      if (!source) continue
      if (source.startsWith('.')) {
        const target = relative(root, resolve(dirname(path), source))
        if (target.split(sep)[0] !== module) violations.push(file + ' → ' + source)
      } else if (source.startsWith('@faber/')) {
        if (!allowed[module]?.includes(source.slice(7))) violations.push(file + ' → ' + source)
      } else if (/^@(desktop|builtin)\//.test(source) || source === 'electron') {
        violations.push(file + ' → ' + source)
      }
    }
  }
  expect(violations).toEqual([])
})
