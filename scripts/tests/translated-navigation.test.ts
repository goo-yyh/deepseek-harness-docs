import assert from 'node:assert/strict'
import test from 'node:test'
import { buildStarlightSidebar, type NavigationConfig } from '../navigation-model.ts'
import { readJson, type ContentMap, type SeoMetadata } from '../projection-model.ts'

const map = readJson<ContentMap>('config/content-map.json')
const navigation = readJson<NavigationConfig>('config/navigation.json')
const seo = readJson<SeoMetadata>('config/seo-metadata.json')

test('translated navigation covers groups and page labels without changing route identities', () => {
  const original = buildStarlightSidebar(navigation, map, seo)
  const labels: Record<string, string> = {}
  function translate(items: typeof original): typeof original {
    return items.map(item => {
      const english = item.translations['en-US']
      labels[english] = '譯 ' + english
      return {
        ...item,
        translations: { ...item.translations, 'zh-TW': labels[english] },
        ...('items' in item ? { items: translate(item.items) } : {}),
      }
    })
  }
  const expected = translate(original)
  const translated = () => buildStarlightSidebar(navigation, map, seo, [{ locale: 'zh-TW', labels }])
  assert.deepEqual(translated(), expected)
  delete labels[original[0].translations['en-US']]
  assert.throws(translated, /Missing zh-TW navigation label/)
})
