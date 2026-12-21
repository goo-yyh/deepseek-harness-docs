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
      .map(route => prefix + route)
    assert.deepEqual(routes, expected)
  }
})

test('a missing source locale cannot silently disappear from the audit', () => {
  const incomplete = structuredClone(seo)
  incomplete.pages['menu.start']['en-US'] = null
  assert.throws(() => publicPages(content, incomplete), /Missing metadata for \/en\/start/)
})

test('the local Chinese Cordis translation has its own route and retains the English source', () => {
  const page = content.target_pages.find(t => t.page_id === 'cordis-api.inherited')!
  assert.equal(page.local_translation?.source, 'en-US')
  assert.equal(page.local_translation?.locale, 'zh-CN')
  const links = alternateLinksByRoute(content, seo)
  const variants = links.get(page.neutral_route)!
  assert.deepEqual(links.get('/en' + page.neutral_route), variants)
  assert.ok(variants.some(l => l.hreflang === 'zh-CN' && l.href.endsWith('.com' + page.neutral_route)))
  if (publicLocales.includes('zh-TW')) assert.deepEqual(links.get('/zh-TW' + page.neutral_route), variants)
  const redirects = readJson<{ redirects: { source: string }[] }>(resolve(config, 'redirects.json'))
  assert.ok(!redirects.redirects.some(r => [page.neutral_route, '/zh-TW' + page.neutral_route].includes(r.source)))
})
