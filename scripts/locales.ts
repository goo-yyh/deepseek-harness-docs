import type { LocaleMetadata } from './projection-model.ts'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export interface DerivedLocale {
  locale:string
  route_prefix:string
  native_label:string
  og_locale:string
  source:'zh-CN'|'en-US'
  labels: Record<string,string>
  pages: Record<string, LocaleMetadata>
}

// Frozen with the Markdown projection so in-progress translations never affect a build.
const file = resolve('.cache/projected-locales.json')
export const derived: DerivedLocale[] = existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : []
export function localizedMetadata(pageId:string, locale:string) {
  return derived.find(item=>item.locale===locale)?.pages[pageId] ?? null
}
