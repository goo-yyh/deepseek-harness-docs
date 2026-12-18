import { LOCALES, SITE_ORIGIN, localizedRoute, type LocaleId, type TargetPage } from './projection-model.ts'
import { derived, localizedMetadata } from './locales.ts'

export interface AlternateLink {
  hreflang: string
  href: string
}

/** Only complete, indexable pages participate in a reciprocal language group. */
export function alternateLinksByRoute(
  contentMap: { target_pages: Pick<TargetPage, 'page_id' | 'neutral_route'>[] },
  seo: { pages: Record<string, Partial<Record<LocaleId, { indexability: string } | null>>> },
): Map<string, AlternateLink[]> {
  const index = new Map<string, AlternateLink[]>()
  for (const page of contentMap.target_pages) {
    const native = LOCALES
      .filter(locale => seo.pages[page.page_id]?.[locale]?.indexability === 'index')
      .map(locale => ({ locale, route: localizedRoute(page.neutral_route, locale) }))
    const translated = derived
      .filter(({ locale }) => localizedMetadata(page.page_id, locale)?.indexability === 'index')
      .map(({ locale, route_prefix }) => ({ locale, route: route_prefix + page.neutral_route }))
    const variants = [...native, ...translated]
    const preferred = native.find(item => item.locale === 'zh-CN') ?? native[0]
    if (!preferred) continue
    const links: AlternateLink[] = variants.map(({ locale, route }) => ({ hreflang: locale, href: SITE_ORIGIN + route }))
    links.push({ hreflang: 'x-default', href: SITE_ORIGIN + preferred.route })
    for (const { route } of variants) index.set(route, links)
  }
  return index
}
