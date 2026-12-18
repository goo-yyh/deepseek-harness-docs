import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import desktop from '../../config/desktop-download.json'
import locales from '../../config/docs-locales.json'
import { ignoresUpstreamDiff, readJson, type ContentMap, type SeoMetadata } from '../projection-model.ts'
import { buildStarlightSidebar, findNavigationPath, type NavigationConfig } from '../navigation-model.ts'
import { navigationLabels } from '../translation-units.ts'

const map = readJson<ContentMap>('config/content-map.json')
const navigation = readJson<NavigationConfig>('config/navigation.json')
const seo = readJson<SeoMetadata>('config/seo-metadata.json')

test('the desktop download is a standalone UI immediately before Web UI in Essentials', () => {
  const pages = map.target_pages.filter(page => page.kind === 'desktop-download')
  assert.equal(pages.length, 1)
  assert.deepEqual(pages[0].segments, [])
  assert.deepEqual(pages[0].source_page_ids, [])
  assert.deepEqual(findNavigationPath(navigation, pages[0].page_id), ['start', 'start-essentials'])
  const start = buildStarlightSidebar(navigation, map, seo)[0]
  assert.ok('items' in start)
  const essentials = start.items[1]
  assert.ok('items' in essentials)
  assert.deepEqual(essentials.items.slice(0, 2).map(item => 'slug' in item && item.slug), ['start/desktop', 'start/web-ui'])
})

test('desktop installers use the official latest releases and both screenshot sets are present', () => {
  assert.equal(desktop.mac, 'https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg')
  assert.equal(desktop.windows, 'https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe')
  for (const language of ['zh', 'en']) {
    for (const view of ['plugins', 'trace']) {
      assert.ok(existsSync(`public/images/desktop/feat-${view}-${language}.webp`))
    }
  }
})

test('only the standalone download UI can be skipped in upstream diffs', () => {
  const ignored = map.target_pages.filter(ignoresUpstreamDiff)
  assert.deepEqual(ignored.map(page => page.neutral_route), ['/start/desktop'])
  const uninstall = map.target_pages.find(page => page.neutral_route === '/start/desktop-uninstall-cleanup')!
  assert.ok(uninstall.segments.length)
  assert.throws(() => ignoresUpstreamDiff({ ...uninstall, upstream_diff: 'ignore' }))
  assert.throws(() => ignoresUpstreamDiff({ ...ignored[0], segments: uninstall.segments }))
  assert.throws(() => ignoresUpstreamDiff({ ...ignored[0], upstream_diff: undefined }))
  const docs = navigationLabels(false)
  assert.ok(!docs.has('Download DSH Desktop'))
  assert.ok(!docs.has(seo.pages['desktop-download']['en-US']!.title))
  assert.ok(docs.has(seo.pages[uninstall.page_id]['en-US']!.title))
})

test('download controls and metadata are translated in every English-derived locale', () => {
  const labels = navigationLabels()
  const metadata = seo.pages['desktop-download']['en-US']!
  for (const pair of Object.values(desktop.labels)) assert.equal(labels.get(pair['en-US']), pair['zh-CN'])
  for (const { locale, source } of locales) {
    if (source !== 'en-US') continue
    const dictionary = readJson<Record<string, string>>(`translations/${locale}.json`)
    for (const key of [metadata.title, metadata.description, ...Object.values(desktop.labels).map(pair => pair['en-US'])]) {
      assert.ok(dictionary[key]?.trim(), `${locale} missing ${key}`)
    }
  }
})
