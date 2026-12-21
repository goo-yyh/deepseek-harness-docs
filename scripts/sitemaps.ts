import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { alternateLinksByRoute, type AlternateLink } from './locale-alternates.ts'
import { pageDigests, verifiedDates, type ModificationHistory } from './page-modifications.ts'
import { publicPages } from './public-pages.ts'
import { SITE_ORIGIN, readJson, type ContentMap, type SeoMetadata } from './projection-model.ts'

const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
const namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9'
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
type Page = { locale: string; route: string; metadata: { indexability: string } }

export function renderSitemaps(pages: Page[], alternates: Map<string, AlternateLink[]>, dates: Map<string, string>) {
  const groups = new Map<string, string[]>()
  const seen = new Set<string>()
  for (const { locale, route, metadata } of pages) {
    if (metadata.indexability !== 'index') continue
    if (!/^[a-z]{2}(?:-[A-Z]{2})?$/.test(locale)) throw new Error('Invalid sitemap locale ' + locale)
    const links = alternates.get(route)
    const date = dates.get(route)
    if (!links?.length || !date || seen.has(route)) throw new Error('Missing data or duplicate sitemap route ' + route)
    seen.add(route)
    const file = 'sitemap-' + locale + '.xml'
    const group = groups.get(file) ?? []
    group.push([
      '  <url>',
      '    <loc>' + escape(SITE_ORIGIN + route) + '</loc>',
      '    <lastmod>' + date + '</lastmod>',
      ...links.map(({ hreflang, href }) => '    <xhtml:link rel="alternate" hreflang="' + escape(hreflang) + '" href="' + escape(href) + '" />'),
      '  </url>',
    ].join('\n'))
    groups.set(file, group)
  }
  if (!groups.size) throw new Error('No indexable pages')
  const files = new Map<string, string>()
  const index = [xml + '<sitemapindex xmlns="' + namespace + '">']
  for (const [file, entries] of groups) {
    files.set(file, xml + '<urlset xmlns="' + namespace + '" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' + entries.join('\n') + '\n</urlset>\n')
    index.push('  <sitemap><loc>' + SITE_ORIGIN + '/' + file + '</loc></sitemap>')
  }
  files.set('sitemap.xml', index.join('\n') + '\n</sitemapindex>\n')
  return files
}

export function expectedSitemaps(content: ContentMap, seo: SeoMetadata) {
  const dates = verifiedDates(pageDigests(content, seo), readJson<ModificationHistory>('config/page-modifications.json'))
  return renderSitemaps(publicPages(content, seo), alternateLinksByRoute(content, seo), dates)
}

// Only the verified root index may select files. Never fetch or resolve arbitrary XML locations.
export function readSitemaps(dist: string, expected: Map<string, string>) {
  const files = new Map<string, string>()
  function load(name: string) {
    const value = readFileSync(resolve(dist, name), 'utf8')
    if (value !== expected.get(name)) throw new Error('Invalid or stale ' + name)
    files.set(name, value)
    return value
  }
  const index = load('sitemap.xml')
  const children: string[] = []
  for (const [, location] of index.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const name = location.slice(SITE_ORIGIN.length + 1)
    if (location !== SITE_ORIGIN + '/' + name || !expected.has(name) || files.has(name)) {
      throw new Error('Unrecognized or duplicate child sitemap ' + location)
    }
    children.push(load(name))
  }
  if (!children.length || files.size !== expected.size ||
      readdirSync(dist).some(name => /^sitemap[-_.].*\.xml$/.test(name) && !files.has(name))) {
    throw new Error('Sitemap files do not match active languages')
  }
  return { files, entries: children.join('\n') }
}
