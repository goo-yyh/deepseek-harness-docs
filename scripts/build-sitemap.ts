import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SITE_ORIGIN, readJson, type ContentMap, type SeoMetadata, type UpstreamLock } from './projection-model.ts'
import { alternateLinksByRoute } from './locale-alternates.ts'
import { publicPages } from './public-pages.ts'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')
const contentMap = readJson<ContentMap>(resolve(root, 'config/content-map.json'))
const seo = readJson<SeoMetadata>(resolve(root, 'config/seo-metadata.json'))
const upstream = readJson<UpstreamLock & { commit_time?: string }>(resolve(root, 'config/upstream-lock.json'))
if (!existsSync(dist)) throw new Error('sitemap:build: dist is missing; run astro build first.')
for (const file of readdirSync(dist).filter(name => /^sitemap(?:-|\.|_)/.test(name))) rmSync(resolve(dist, file), { force: true })

const escape = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const upstreamDate = upstream.commit_time?.slice(0, 10)
const alternatesByRoute = alternateLinksByRoute(contentMap, seo)
const urls: string[] = []
for (const { route, metadata, kind } of publicPages(contentMap, seo)) {
  if (metadata.indexability !== 'index') continue
  const alternates = alternatesByRoute.get(route)
  if (!alternates) throw new Error(`Missing sitemap alternates for ${route}`)
  // Upstream commits say nothing about changes to the standalone download page.
  const lastmod = kind === 'desktop-download' ? undefined : upstreamDate
  urls.push([
    '  <url>',
    `    <loc>${escape(SITE_ORIGIN + route)}</loc>`,
    ...alternates.map(({ hreflang, href }) => `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${escape(href)}" />`),
    ...(lastmod === undefined ? [] : [`    <lastmod>${lastmod}</lastmod>`]),
    '  </url>',
  ].join('\n'))
}
const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`
writeFileSync(resolve(dist, 'sitemap.xml'), xml)
console.log(`sitemap:build: wrote ${urls.length} canonical URLs to dist/sitemap.xml.`)
