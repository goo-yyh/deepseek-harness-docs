import { derived, localizedMetadata } from './locales.ts'
import { LOCALES, localizedRoute, type ContentMap, type SeoMetadata } from './projection-model.ts'

export const publicLocales = [...LOCALES, ...derived.map(item => item.locale)]

/** Enumerate all actual pages, including noindex pages, independently of the sitemap. */
export function publicPages(contentMap: ContentMap, seo: SeoMetadata) {
  return contentMap.target_pages.flatMap(target => {
    const originals = LOCALES.map(locale => ({
      locale,
      route: localizedRoute(target.neutral_route, locale),
      metadata: seo.pages[target.page_id]?.[locale],
      ogLocale: locale.replace('-', '_'),
    }))
    const translations = derived.map(item => ({
      locale: item.locale,
      route: item.route_prefix + target.neutral_route,
      metadata: localizedMetadata(target.page_id, item.locale),
      ogLocale: item.og_locale,
    }))
    return [...originals, ...translations].flatMap(({ metadata, ...page }) => {
      if (metadata == null) {
        if (page.locale !== 'zh-CN' && page.locale !== 'zh-TW' || target.neutral_route !== '/api/cordis/inherited') {
          throw new Error(`Missing metadata for ${page.route}`)
        }
        return []
      }
      return [{ ...page, metadata, kind: target.kind }]
    })
  })
}
