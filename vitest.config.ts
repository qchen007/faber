import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { include: ['tests/{contract,integration,unit}/**/*.test.ts', 'builtin/**/*.test.ts'] },
})
