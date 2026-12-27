import { readFile, writeFile } from 'node:fs/promises'

const dist = new URL('../dist/', import.meta.url)
const manifest = JSON.parse(await readFile(new URL('.vite/manifest.json', dist), 'utf8'))
const appShell = new URL('_app.html', dist)
// Keep the original shell available when rerunning the script on the same build.
const html = await readFile(appShell, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error
  return readFile(new URL('index.html', dist), 'utf8')
})
const pages = [
  ['index.html', 'src/pages/Landing.tsx'],
  ['_catalogue.html', 'src/pages/Courses.tsx']
]

function moduleFiles(key, files = new Set()) {
  const chunk = manifest[key]
  if (!chunk) throw new Error(`Missing Vite manifest entry for ${key}`)
  if (files.has(chunk.file)) return files
  files.add(chunk.file)
  for (const dependency of chunk.imports ?? []) moduleFiles(dependency, files)
  return files
}

const initial = moduleFiles('index.html')
const headEnd = /^[ \t]*<\/head>/m
if (!headEnd.test(html)) throw new Error('The built HTML is missing a closing head tag')

// Vercel serves index.html directly for /, before applying rewrites.
await writeFile(appShell, html)
for (const [destination, entry] of pages) {
  const preloads = [...moduleFiles(entry)]
    .filter(file => file.endsWith('.js') && !initial.has(file))
    .map(file => `    <link rel="modulepreload" crossorigin href="/${file}" />`)
  if (!preloads.length) throw new Error(`No page preloads found for ${entry}`)
  await writeFile(new URL(destination, dist), html.replace(headEnd, tag => `${preloads.join('\n')}\n${tag}`))
}
