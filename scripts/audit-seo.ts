import { reviewedSearch, searchMetadata } from './search-metadata.ts'
import { expectedSitemaps, readSitemaps } from './sitemaps.ts'
import { publicLocales, publicPages } from './public-pages.ts'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SITE_ORIGIN, readJson, stableJson, type ContentMap, type SeoMetadata } from './projection-model.ts'
import { alternateLinksByRoute, type AlternateLink } from './locale-alternates.ts'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')
const contentMap = readJson<ContentMap>(resolve(root, 'config/content-map.json'))
const seo = readJson<SeoMetadata>(resolve(root, 'config/seo-metadata.json'))
const { entries: sitemap } = readSitemaps(dist, expectedSitemaps(contentMap, seo))
const alternateIndex = alternateLinksByRoute(contentMap, seo)
const sitemapUrls = new Map<string, string>()
const errors: string[] = []
for (const [entry] of sitemap.matchAll(/<url>[\s\S]*?<\/url>/g)) {
  const locations = [...entry.matchAll(/<loc>([^<]+)<\/loc>/g)]
  const url = locations[0]?.[1]?.replaceAll('&amp;', '&')
  if (!url || locations.length !== 1) {
    errors.push('sitemap entry must have exactly one loc')
    continue
  }
  if (sitemapUrls.has(url)) errors.push('duplicate sitemap entry ' + url)
  sitemapUrls.set(url, entry)
}
let indexable = 0
let noindex = 0

function htmlPath(route: string): string {
  return resolve(dist, route.replace(/^\//, ''), 'index.html')
}
function decodeHtml(value: string): string {
  return value.replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_, code: string) =>
    String.fromCodePoint(code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code)))
    .replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
}
function attr(tag: string, name: string): string | undefined {
  const value = tag.match(new RegExp(`\\s${name}=(["'])(.*?)\\1`, 'i'))?.[2]
  return value === undefined ? undefined : decodeHtml(value)
}
function hasMeta(html: string, key: 'name' | 'property', value: string, content: string): boolean {
  const tags = html.match(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? []
  return tags.some(tag => attr(tag, key) === value && attr(tag, 'content') === content)
}
function hasAlternates(tags: string[], expected: AlternateLink[]): boolean {
  const links = tags.filter(tag => attr(tag, 'rel') === 'alternate' && attr(tag, 'hreflang') !== undefined)
  return links.length === expected.length && expected.every(({ hreflang, href }) =>
    links.some(link => attr(link, 'hreflang') === hreflang && attr(link, 'href') === href))
}

const titles = new Set<string>()
const descriptions = new Set<string>()
for (const { locale, route, metadata: source, ogLocale, kind } of publicPages(contentMap, seo)) {
  const metadata = searchMetadata(source)
  if (metadata.indexability === 'index') {
    reviewedSearch(source.search, route)
    const titleKey = locale + ':' + metadata.title.trim().toLocaleLowerCase(locale)
    if (titles.has(titleKey)) errors.push(`${route} has a duplicate title`)
    titles.add(titleKey)
    const descriptionKey = locale + ':' + metadata.description.trim().toLocaleLowerCase(locale)
    if (descriptions.has(descriptionKey)) errors.push(`${route} has a duplicate description`)
    descriptions.add(descriptionKey)
  }
  if (!metadata.title.trim() || !metadata.description.trim()) errors.push(`${route} has empty metadata`)
  const file = htmlPath(route)
  if (!existsSync(file)) {
    errors.push(`${route} was not built`)
    continue
  }
  const html = readFileSync(file, 'utf8')
  const canonical = `${SITE_ORIGIN}${route}`
  if (!new RegExp(`<html[^>]+lang=["']${locale}["']`, 'i').test(html)) errors.push(`${route} has wrong html lang`)
  if (decodeHtml(html.match(/<title>(.*?)<\/title>/)?.[1] ?? '') !== `${metadata.title} | DeepSeek Harness Docs`) errors.push(`${route} has wrong title`)
  if ((html.match(/<title>/g) ?? []).length !== 1 || (html.match(/<meta name="description"/g) ?? []).length !== 1) {
    errors.push(route + ' must have exactly one title and description')
  }
  if (!hasMeta(html, 'name', 'description', metadata.description)) errors.push(`${route} has wrong description`)
  const linkTags = html.match(/<link\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? []
  const canonicals = linkTags.filter(tag => attr(tag, 'rel') === 'canonical')
  if (canonicals.length !== 1 || attr(canonicals[0], 'href') !== canonical) errors.push(`${route} has wrong canonical`)
  const expected = alternateIndex.get(route) ?? []
  if (!hasAlternates(linkTags, expected)) errors.push(route + ' has incorrect HTML hreflang links')
  const shouldIndex = metadata.indexability === 'index'
  if (!hasMeta(html, 'name', 'robots', shouldIndex ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1' : 'noindex, follow')) errors.push(`${route} has wrong robots`)
  if (!hasMeta(html, 'property', 'og:locale', ogLocale)) errors.push(`${route} has wrong og:locale`)
  if (!hasMeta(html, 'property', 'og:url', canonical)) errors.push(`${route} has wrong og:url`)
  if (!hasMeta(html, 'property', 'og:title', metadata.title + ' | DeepSeek Harness Docs')
      || !hasMeta(html, 'name', 'twitter:title', metadata.title + ' | DeepSeek Harness Docs')
      || !hasMeta(html, 'property', 'og:description', metadata.description)) errors.push(route + ' has inconsistent social metadata')
  if (!hasMeta(html, 'name', 'twitter:description', metadata.description)) errors.push(`${route} has wrong Twitter description`)
  if (kind === 'desktop-download') {
    if (!shouldIndex || !hasMeta(html, 'property', 'og:type', 'website') ||
        !html.includes('"@type":"WebPage"')) errors.push(`${route} must be an indexable download page`)
    const image = (html.match(/<img\b[^>]+>/gi) ?? []).find(tag => attr(tag, 'src')?.startsWith('/images/desktop/feat-plugins-'))
    const alt = image && attr(image, 'alt')
    const url = SITE_ORIGIN + (image && attr(image, 'src'))
    if (!alt || !hasMeta(html, 'property', 'og:image', url) || !hasMeta(html, 'property', 'og:image:alt', alt)
      || !hasMeta(html, 'name', 'twitter:image', url) || !hasMeta(html, 'name', 'twitter:image:alt', alt)
      || !html.includes(`"image":"${url}"`)) errors.push(`${route} missing or mismatched download preview`)
  }
  if (!html.includes('application/ld+json') || !html.includes(`"inLanguage":"${locale}"`) || !html.includes(`"url":"${canonical}"`)) errors.push(`${route} has incomplete JSON-LD`)
  const structured = (html.match(/<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/s) ?? [])[1]
  if (!structured || JSON.parse(structured).name !== metadata.title || JSON.parse(structured).description !== metadata.description) {
    errors.push(route + ' has inconsistent structured metadata')
  }
  if (shouldIndex) {
    indexable += 1
    const entry = sitemapUrls.get(canonical)
    if (!entry) errors.push(route + ' is missing from sitemap')
    else if (!hasAlternates(entry.match(/<xhtml:link\b[^>]*>/gi) ?? [], expected)) errors.push(route + ' has incorrect sitemap hreflang links')
  } else {
    noindex += 1
    if (sitemapUrls.has(canonical)) errors.push(`${route} is noindex but appears in sitemap`)
  }
}
if (sitemapUrls.size !== indexable) errors.push('sitemap URL count differs from indexable pages')
// Starlight emits the error page separately from the projected documentation.
const notFound = readFileSync(resolve(dist, '404.html'), 'utf8')
if (!hasMeta(notFound, 'name', 'robots', 'noindex, follow')) errors.push('404 page must be noindex')
if (notFound.includes('data-pagefind-body') || sitemapUrls.has(`${SITE_ORIGIN}/404`)) {
  errors.push('404 page must be absent from Pagefind and the sitemap')
}
for (const url of sitemapUrls.keys()) {
  if (!url.startsWith(`${SITE_ORIGIN}/`) || !alternateIndex.has(url.slice(SITE_ORIGIN.length))) errors.push(`invalid sitemap URL ${url}`)
}
const report = { schema_version: 2, status: errors.length === 0 ? 'passed' : 'failed', indexable, noindex, sitemap_urls: sitemapUrls.size, locales: publicLocales, errors }
writeFileSync(resolve(root, 'reports/seo-audit.json'), stableJson(report))
if (errors.length > 0) throw new Error(`seo:audit failed with ${errors.length} issue(s):\n${errors.slice(0, 40).join('\n')}`)
console.log(`seo:audit: ${indexable} indexable and ${noindex} noindex pages across ${publicLocales.length} languages passed.`)
