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
