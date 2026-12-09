import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { build, context } from 'esbuild-wasm'

const writeIndex = {
  name: 'dashboard-html',
  setup(plugin) {
    plugin.onEnd(async result => {
      if (result.errors.length) return
      const assets = Object.keys(result.metafile.outputs)
      const script = assets.find(name => /\/main-[^/]+\.js$/.test(name))
      const style = assets.find(name => /\/main-[^/]+\.css$/.test(name))
      const template = await readFile('index.html', 'utf8')
      const html = template
        .replace('</head>', `  <link rel="stylesheet" href="/assets/${basename(style)}" />\n  </head>`)
        .replace('/src/main.tsx', `/assets/${basename(script)}`)
      await writeFile('dist/index.html', html)
    })
  },
}

const options = {
  entryPoints: ['src/main.tsx'],
  outdir: 'dist/assets',
  entryNames: '[name]-[hash]',
  assetNames: '[name]-[hash]',
  bundle: true,
  minify: true,
  jsx: 'automatic',
  target: ['es2022'],
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.webp': 'file', '.woff2': 'file' },
  metafile: true,
  logLevel: 'info',
  plugins: [writeIndex],
}

if (process.argv.includes('--watch')) {
  const watcher = await context(options)
  await watcher.watch()
} else {
  await build(options)
}
