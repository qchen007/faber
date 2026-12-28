import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const src = resolve('app/desktop/src')
const paths = { tsconfigPaths: true }

export default defineConfig({
  main: {
    resolve: paths,
    build: {
      rolldownOptions: {
        input: {
          index: resolve(src, 'main/index.ts'),
          worker: resolve(src, 'runtime/worker.ts'),
        },
      },
    },
  },
  preload: {
    resolve: paths,
    build: {
      // Sandboxed preload scripts cannot require arbitrary npm packages.
      externalizeDeps: false,
      rolldownOptions: {
        input: resolve(src, 'preload/index.ts'),
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: resolve(src, 'renderer'),
    resolve: paths,
    plugins: [react()],
    server: { fs: { allow: [resolve('.')] } },
    build: { rolldownOptions: { input: resolve(src, 'renderer/index.html') } },
  },
})
