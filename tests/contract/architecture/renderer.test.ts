import { readdirSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { parseSync } from 'vite'
import { expect, test } from 'vitest'

const root = resolve('app/desktop/src/renderer')
const packages = new Set([
  'react',
  'react-markdown',
  'remark-gfm',
  'rehype-highlight',
  'react-dom/client',
  'antd',
  'antd/locale/zh_CN',
  '@ant-design/icons',
  '@faber/sdk',
  '@faber/commands',
  '@faber/artifacts',
])

function allowed(file: string, source: string) {
  if (!source.startsWith('.')) return packages.has(source)
  const target = relative(root, resolve(root, dirname(file), source))
  const [from, feature] = file.split(sep)
  const [to, other] = target.split(sep)
  if (to === '..') return false
  if (from === 'state') return to === 'state'
  if (from === 'shared') return to === 'shared' || to === 'state'
  if (from === 'features')
    return to === 'shared' || to === 'state' || (to === 'features' && feature === other)
  return true
}

test('渲染进程仅通过允许的公共入口访问框架，功能之间经应用外壳组合', () => {
  const violations: string[] = []
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file)) continue
    const code = readFileSync(resolve(root, file), 'utf8')
    const { module, errors } = parseSync(file, code)
    expect(errors, file).toEqual([])
    const sources = [
      ...module.staticImports.map((item) => item.moduleRequest.value),
      ...module.staticExports.flatMap((item) =>
        item.entries.flatMap((entry) => entry.moduleRequest?.value ?? []),
      ),
      ...module.dynamicImports.map(({ moduleRequest: { start, end } }) =>
        code.slice(start, end).slice(1, -1),
      ),
    ]
    for (const source of sources) {
      if (!allowed(file, source)) violations.push(`${file} → ${source}`)
    }
    if (file !== `state${sep}client.ts` && /window\.agent\b/.test(code))
      violations.push(`${file} → window.agent`)
  }
  expect(violations).toEqual([])
})
