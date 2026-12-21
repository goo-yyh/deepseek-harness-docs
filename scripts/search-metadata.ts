import type { LocaleMetadata } from './projection-model.ts'

/** Select the same public copy for Starlight, social cards, structured data and SEO audits. */
export function searchMetadata<T extends Pick<LocaleMetadata, 'title' | 'description' | 'search'>>(metadata: T) {
  const { search } = metadata
  return search ? { ...metadata, title: search.title, description: search.description } : metadata
}
