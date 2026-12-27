import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'

const manifest = JSON.parse(await readFile('dist/.vite/manifest.json', 'utf8'))
const initial = new Set()
function visit(key) {
  if (initial.has(key)) return
  initial.add(key)
  for (const dependency of manifest[key].imports ?? []) visit(dependency)
}
visit('index.html')

let total = 0
let compressed = 0
for (const key of initial) {
  const file = manifest[key].file
  if (!file.endsWith('.js')) continue
  const bytes = await readFile(`dist/${file}`)
  total += bytes.length
  compressed += gzipSync(bytes).length
}
console.log(`Initial JS: ${total} bytes (${compressed} gzip)`)
if (!total || total > 600000 || compressed > 190000) {
  throw new Error('Expected initial JavaScript within 600 kB raw and 190 kB gzip')
}

const [home, catalogue, app] = await Promise.all(
  ['index.html', '_catalogue.html', '_app.html'].map(file => readFile(`dist/${file}`, 'utf8'))
)
const landingPreload = `rel="modulepreload" crossorigin href="/${manifest['src/pages/Landing.tsx'].file}"`
const cataloguePreload = `rel="modulepreload" crossorigin href="/${manifest['src/pages/Courses.tsx'].file}"`
if (!home.includes(landingPreload) || home.includes(cataloguePreload)) {
  throw new Error('Expected index.html to preload the homepage route')
}
if (!catalogue.includes(cataloguePreload) || catalogue.includes(landingPreload)) {
  throw new Error('Expected _catalogue.html to preload the catalog route')
}
if (app.includes(landingPreload) || app.includes(cataloguePreload)) {
  throw new Error('Expected _app.html to omit the public-page preloads')
}
