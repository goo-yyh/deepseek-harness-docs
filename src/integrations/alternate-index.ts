import contentMap from '../../config/content-map.json'
import seo from '../../config/seo-metadata.json'
import { alternateLinksByRoute } from '../../scripts/locale-alternates.ts'

// Build once per server module, instead of resolving all translations on every page.
export const alternateIndex = alternateLinksByRoute(contentMap, seo)
