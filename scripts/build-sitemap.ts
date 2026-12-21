import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { readJson, type ContentMap, type SeoMetadata } from './projection-model.ts'
import { expectedSitemaps } from './sitemaps.ts'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')
if (!existsSync(dist)) throw new Error('sitemap:build: dist is missing; run astro build first.')
const files = expectedSitemaps(
  readJson<ContentMap>(resolve(root, 'config/content-map.json')),
  readJson<SeoMetadata>(resolve(root, 'config/seo-metadata.json')),
)
for (const name of readdirSync(dist)) {
  if (/^sitemap[-_.].*\.xml$/.test(name) && !files.has(name)) rmSync(resolve(dist, name))
}
for (const [name, xml] of files) writeFileSync(resolve(dist, name), xml)
console.log('sitemap:build: wrote', files.size - 1, 'locale sitemaps and the root index.')
