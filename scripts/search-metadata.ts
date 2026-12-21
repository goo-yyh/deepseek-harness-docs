import { readJson, type LocaleMetadata } from './projection-model.ts'

type Copy = NonNullable<LocaleMetadata['search']>
type SearchInput = Pick<LocaleMetadata, 'title' | 'description' | 'search'>

/** Select the same public copy for Starlight, social cards, structured data and SEO audits. */
export function searchMetadata<T extends SearchInput>(metadata: T) {
  const { search } = metadata
  return search ? { ...metadata, title: search.title, description: search.description } : metadata
}

export function reviewedSearch(copy: Copy | undefined, route: string): Copy {
  if (!copy || typeof copy.title !== 'string' || typeof copy.description !== 'string'
      || !copy.title.trim() || !copy.description.trim() || copy.title !== copy.title.trim()
      || copy.description !== copy.description.trim()
      || /[…`<>⟦⟧\r\n]|\.\.\.|\/\*|\*\/|\]\(|\| DeepSeek Harness Docs/.test(copy.title + ' ' + copy.description)) {
    throw new Error('Missing or malformed localized search copy for ' + route)
  }
  return { title: copy.title, description: copy.description }
}

export function readSearchCopy(locale: string) {
  return readJson<Record<string, Copy>>('translations/search/' + locale + '.json')
}
