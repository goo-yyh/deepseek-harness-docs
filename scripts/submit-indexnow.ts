import { expectedSitemaps, readSitemaps } from './sitemaps.ts'
import { publicPages } from './public-pages.ts'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SITE_ORIGIN, readJson, type ContentMap, type SeoMetadata } from './projection-model.ts'

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow'
const KEY_FILE = '3ad568e2babd4212b27130365f0c7a16.txt'
const root = resolve(import.meta.dirname, '..')
const publicKeyPath = resolve(root, 'public', KEY_FILE)
const distKeyPath = resolve(root, 'dist', KEY_FILE)
const sitemapPath = resolve(root, 'dist/sitemap.xml')
function fail(message: string): never { throw new Error(`indexnow: ${message}`) }
function urls(xml: string): string[] {
  const entries = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => (match[1] ?? '').replaceAll('&amp;', '&'))
  if (entries.length === 0 || new Set(entries).size !== entries.length) fail('sitemap is empty or contains duplicates')
  return entries
}
function key(path: string): string {
  if (!existsSync(path)) fail(`missing ${path.slice(root.length + 1)}`)
  const value = readFileSync(path, 'utf8').trim()
  if (`${value}.txt` !== KEY_FILE) fail('key filename and content differ')
  return value
}
async function verifyLive(localKey: string, files: Map<string, string>): Promise<void> {
  const keyResponse = await fetch(`${SITE_ORIGIN}/${KEY_FILE}`)
  if (!keyResponse.ok || (await keyResponse.text()).trim() !== localKey) fail('live key does not match')
  for (const [name, xml] of files) {
    const response = await fetch(SITE_ORIGIN + '/' + name, { redirect: 'error' })
    if (!response.ok || await response.text() !== xml) fail('live ' + name + ' does not match this build')
  }
}
const dryRun = process.argv.slice(2).length === 1 && process.argv[2] === '--dry-run'
if (process.argv.length > (dryRun ? 3 : 2)) fail('unsupported arguments')
if (!existsSync(sitemapPath)) fail('missing dist/sitemap.xml; run pnpm run build first')
const localKey = key(publicKeyPath)
if (key(distKeyPath) !== localKey) fail('built key differs from public key')
const content = readJson<ContentMap>(resolve(root, 'config/content-map.json'))
const seo = readJson<SeoMetadata>(resolve(root, 'config/seo-metadata.json'))
const { files, entries } = readSitemaps(resolve(root, 'dist'), expectedSitemaps(content, seo))
const sitemapUrls = urls(entries)
const allowedUrls = new Set(publicPages(content, seo).filter(page => page.metadata.indexability === 'index').map(page => SITE_ORIGIN + page.route))
for (const value of sitemapUrls) if (!allowedUrls.has(value)) fail(`invalid URL ${value}`)
if (sitemapUrls.length !== allowedUrls.size) fail('sitemap differs from active locale routes')
if (dryRun) {
  console.log(`indexnow: ${sitemapUrls.length} production URLs and the root key passed dry-run validation.`)
} else {
  await verifyLive(localKey, files)
  const response = await fetch(INDEXNOW_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(SITE_ORIGIN).host, key: localKey, keyLocation: `${SITE_ORIGIN}/${KEY_FILE}`, urlList: sitemapUrls }),
  })
  if (response.status !== 200 && response.status !== 202) fail(`submission returned HTTP ${response.status}: ${(await response.text()).slice(0, 500)}`)
  console.log(`IndexNow response (1/1): ${response.status}`)
  console.log(`Submitted ${sitemapUrls.length} URL(s) from the deployed sitemap to IndexNow.`)
}
