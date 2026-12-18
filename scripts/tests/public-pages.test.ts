import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { readJson, type ContentMap, type SeoMetadata } from '../projection-model.ts'
import { publicPages, publicLocales } from '../public-pages.ts'
import { alternateLinksByRoute } from '../locale-alternates.ts'

const config = resolve(import.meta.dirname, '../../config')
const content = readJson<ContentMap>(resolve(config, 'content-map.json'))
const seo = readJson<SeoMetadata>(resolve(config, 'seo-metadata.json'))

test('public routes are unique, complete and match sitemap membership', () => {
  const pages = publicPages(content, seo)
  const sitemap = alternateLinksByRoute(content, seo)
  assert.equal(new Set(pages.map(page => page.route)).size, pages.length)
  assert.deepEqual(new Set(pages.filter(page => page.metadata.indexability === 'index').map(page => page.route)), new Set(sitemap.keys()))
  for (const locale of publicLocales) {
    const prefix = locale === 'zh-CN' ? '' : locale === 'en-US' ? '/en' : '/' + locale
    const routes = pages.filter(page => page.locale === locale).map(page => page.route)
    const expected = content.target_pages.map(page => page.neutral_route)
      .filter(route => route !== '/api/cordis/inherited' || !['zh-CN', 'zh-TW'].includes(locale))
      .map(route => prefix + route)
    assert.deepEqual(routes, expected)
  }
})

test('a missing source locale cannot silently disappear from the audit', () => {
  const incomplete = structuredClone(seo)
  incomplete.pages['menu.start']['en-US'] = null
  assert.throws(() => publicPages(content, incomplete), /Missing metadata for \/en\/start/)
})
