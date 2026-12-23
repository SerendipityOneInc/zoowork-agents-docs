// @ts-check
// Fails when an internal link's #fragment has no matching id in the built target page.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'

const outputRoot = resolve('dist/docs')
const base = '/docs/'

/** @param {string} dir @returns {string[]} */
function htmlFiles(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) out.push(...htmlFiles(path))
    else if (path.endsWith('.html')) out.push(path)
  }
  return out
}

/** @type {Map<string, Set<string>>} */
const idCache = new Map()
/** @param {string} file */
function idsOf(file) {
  let ids = idCache.get(file)
  if (!ids) {
    const html = readFileSync(file, 'utf8')
    ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))
    idCache.set(file, ids)
  }
  return ids
}

/** @param {string} pagePath url path without fragment @returns {string | undefined} */
function resolveFile(pagePath) {
  const rel = pagePath.slice(base.length).replace(/\/$/, '')
  for (const candidate of [`${rel}.html`, join(rel, 'index.html'), rel]) {
    const file = join(outputRoot, candidate)
    if (file.endsWith('.html') && existsSync(file) && statSync(file).isFile()) return file
  }
}

const failures = []
for (const file of htmlFiles(outputRoot)) {
  const html = readFileSync(file, 'utf8')
  const pageUrl = '/docs/' + file.slice(outputRoot.length + 1).replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '')
  for (const match of html.matchAll(/<a\b[^>]*?\shref="([^"]*#[^"]*)"/g)) {
    const href = match[1].replace(/&amp;/g, '&')
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) continue
    const [rawPath, rawFragment] = href.split('#')
    if (!rawFragment) continue
    const fragment = decodeURIComponent(rawFragment)
    const target = rawPath
      ? resolveFile(rawPath.startsWith('/') ? rawPath : posix.join(posix.dirname(pageUrl), rawPath))
      : file
    if (!target) continue
    if (!idsOf(target).has(fragment)) failures.push(`${file.slice(outputRoot.length + 1)}: ${href} (no id "${fragment}")`)
  }
}

if (failures.length) {
  console.error(`Broken anchors (${failures.length}):\n${[...new Set(failures)].map((f) => `- ${f}`).join('\n')}`)
  process.exit(1)
}
console.log('Anchor check passed.')
