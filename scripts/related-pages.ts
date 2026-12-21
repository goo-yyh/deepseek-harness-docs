import type { TargetPage } from './projection-model.ts'

type Page = Pick<TargetPage, 'page_id' | 'neutral_route' | 'related_page_ids'> & { indexing: string }

/** Relations use stable page identities. A route change must never leave a stale href. */
export function buildRelatedRoutes(pages: readonly Page[]): Map<string, string[]> {
  const byId = new Map(pages.map(page => [page.page_id, page]))
  const routes = new Map<string, string[]>()
  for (const page of pages) {
    const ids = page.related_page_ids
    if (ids === undefined) continue
    if (!Array.isArray(ids) || page.indexing !== 'index' || new Set(ids).size !== ids.length) {
      throw new Error(`Invalid related_page_ids for ${page.page_id}`)
    }
    routes.set(page.neutral_route, ids.map(id => {
      const target = byId.get(id)
      if (!target || target.indexing !== 'index' || target.neutral_route === page.neutral_route) {
        throw new Error(`Invalid related page ${page.page_id} → ${id}`)
      }
      return target.neutral_route
    }))
  }
  return routes
}

type Entry =
  | { type: 'link'; href: string; label: string }
  | { type: 'group'; label: string; entries: Entry[] }

/** Use the active sidebar's localized labels, including its reviewed short titles. */
export function relatedLinks(sidebar: Entry[], hrefs: string[]) {
  if (!hrefs.length) return []
  const links = new Map<string, { href: string; group: string; label: string }>()
  function visit(entries: Entry[], group: string) {
    for (const entry of entries) {
      if (entry.type === 'group') visit(entry.entries, entry.label)
      else if (hrefs.includes(entry.href)) {
        links.set(entry.href, { href: entry.href, group, label: entry.label })
      }
    }
  }
  visit(sidebar, '')
  return hrefs.map(href => {
    const link = links.get(href)
    if (!link?.label.trim()) throw new Error(`Missing localized related page: ${href}`)
    return link
  })
}
