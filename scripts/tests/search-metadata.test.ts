import assert from 'node:assert/strict'
import test from 'node:test'
import { readJson, type ContentMap, type LocaleMetadata, type SeoMetadata } from '../projection-model.ts'
import { searchMetadata } from '../search-metadata.ts'

const map = readJson<ContentMap>('config/content-map.json')
const seo = readJson<SeoMetadata>('config/seo-metadata.json')

test('reviewed English titles and descriptions are unique and contain no Markdown or truncated source excerpts', () => {
  const titles = new Set<string>()
  const descriptions = new Set<string>()
  for (const { page_id } of map.target_pages) {
    const metadata = seo.pages[page_id]['en-US']!
    if (metadata.indexability !== 'index') continue
    assert.ok(metadata.search, page_id)
    const { title, description } = searchMetadata(metadata)
    assert.ok(title.trim() && description.trim(), page_id)
    assert.doesNotMatch(title + ' ' + description, /<[^>]*>|\/\*|\*\/|[…`\r\n]|\]\(|\| DeepSeek Harness Docs/, page_id)
    assert.ok(!titles.has(title.toLowerCase()), page_id)
    assert.ok(!descriptions.has(description.toLowerCase()), page_id)
    titles.add(title.toLowerCase())
    descriptions.add(description.toLowerCase())
  }
})

test('search copy preserves the navigation and translation inputs and cannot change indexability', () => {
  const original: LocaleMetadata = {
    title: 'Workspaces',
    description: 'Source description for the dictionary',
    indexability: 'noindex',
    search: { title: 'Workspace IDs', description: 'Reviewed English description' },
  }
  const selected = searchMetadata(Object.freeze(original))
  assert.equal(selected.title, original.search!.title)
  assert.equal(selected.description, original.search!.description)
  assert.equal(selected.indexability, 'noindex')
  assert.equal(original.title, 'Workspaces')
  assert.equal(original.description, 'Source description for the dictionary')
  const localized = { title: '工作区', description: '工作区说明', indexability: 'index' }
  assert.deepEqual(searchMetadata(localized), localized)
})
