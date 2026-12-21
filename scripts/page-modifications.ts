import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import desktop from '../config/desktop-download.json'
import { derived } from './locales.ts'
import { publicPages } from './public-pages.ts'
import { sha256, type ContentMap, type SeoMetadata } from './projection-model.ts'
import { searchMetadata } from './search-metadata.ts'

export type ModificationHistory = Record<string, { date: string; sha256: string }>

export function validDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))
    && new Date(date).toISOString().slice(0, 10) === date
}

// A page can change in one locale while every other locale stays the same.
// Exclude build artefacts, the shared shell and unrelated upstream commit churn.
export function pageDigests(content: ContentMap, seo: SeoMetadata, docs = 'src/content/docs') {
  const routes = new Map(content.target_pages.map(t => [t.neutral_route, t]))
  const targets = new Map(content.target_pages.map(t => [t.page_id, t.neutral_route]))
  const hashes = new Map<string, string>()
  const assets = new Map<string, string>()
  function asset(path: string) {
    if (!assets.has(path)) assets.set(path, sha256(readFileSync(resolve('public', path.slice(1)))))
    return [path, assets.get(path)]
  }
  for (const { route, locale, metadata, kind } of publicPages(content, seo)) {
    if (metadata.indexability !== 'index') continue
    const translation = derived.find(item => item.locale === locale)
    const prefix = translation?.route_prefix ?? (locale === 'en-US' ? '/en' : '')
    const target = routes.get(route.slice(prefix.length))!
    const markdown = readFileSync(resolve(docs, route.slice(1) + '.md'), 'utf8')
    const boundary = markdown.indexOf('\n---\n')
    if (boundary < 0) throw new Error('Missing projected frontmatter for ' + route)
    const body = markdown.slice(boundary + 5).trim().replace(/(https:\/\/github\.com\/deepseek-ai\/deepseek-harness\/blob\/)\w{40}\//g, '$1')
    const images = [...body.matchAll(/!\[[^\]]*\]\((\/assets\/docs\/[^\s)?#]+)/g)].map(m => asset(decodeURI(m[1])))
    const links = target.related_page_ids?.map(id => {
      const destination = targets.get(id)
      if (!destination) throw new Error('Unknown related page ' + id)
      return prefix + destination
    }) ?? []
    let download
    if (kind === 'desktop-download') {
      const language = locale.startsWith('zh-') ? 'zh' : 'en'
      const labels = Object.values(desktop.labels).map(label =>
        locale === 'zh-CN' || locale === 'en-US' ? label[locale] : translation!.labels[label['en-US']])
      download = [desktop.mac, desktop.windows, desktop.source[language], labels]
      for (const view of ['trace', 'plugins']) images.push(asset('/images/desktop/feat-' + view + '-' + language + '.webp'))
    }
    const { title, description } = searchMetadata(metadata)
    hashes.set(route, sha256(JSON.stringify([body, metadata.title, title, description, kind, links, images, download])))
  }
  return hashes
}

export function recordChanges(digests: Map<string, string>, previous: ModificationHistory, date: string) {
  if (!validDate(date)) throw new Error('Expected the actual modification date (YYYY-MM-DD)')
  const updated: ModificationHistory = {}
  for (const route of [...digests.keys()].sort()) {
    const sha256 = digests.get(route)!
    const old = previous[route]
    if (old && (!validDate(old.date) || old.date > date)) throw new Error('Invalid or newer record for ' + route)
    updated[route] = old?.sha256 === sha256 ? old : { date, sha256 }
  }
  return updated
}

export function verifiedDates(digests: Map<string, string>, records: ModificationHistory) {
  const dates = new Map<string, string>()
  for (const [route, digest] of digests) {
    const row = records[route]
    if (!row || row.sha256 !== digest || !validDate(row.date)) {
      throw new Error('Stale lastmod for ' + route + '. After projection run pnpm run sitemap:record YYYY-MM-DD with the actual change date.')
    }
    dates.set(route, row.date)
  }
  return dates
}
