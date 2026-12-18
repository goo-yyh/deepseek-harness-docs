import assert from 'node:assert/strict'
import test from 'node:test'
import { alternateLinksByRoute } from '../locale-alternates.ts'
import { SITE_ORIGIN } from '../projection-model.ts'

const contentMap = { target_pages: [{ page_id: 'example', neutral_route: '/example' }] }
const index = { indexability: 'index' }
const noindex = { indexability: 'noindex' }

test('native language versions share the same self-referencing group and Chinese default', () => {
  const links = alternateLinksByRoute(contentMap, { pages: { example: { 'zh-CN': index, 'en-US': index } } })
  const expected = [
    { hreflang: 'zh-CN', href: SITE_ORIGIN + '/example' },
    { hreflang: 'en-US', href: SITE_ORIGIN + '/en/example' },
    { hreflang: 'x-default', href: SITE_ORIGIN + '/example' },
  ]
  assert.deepEqual(links.get('/example'), expected)
  assert.deepEqual(links.get('/en/example'), expected)
})

test('English-only pages use their own default and omit redirected or noindex Chinese URLs', () => {
  for (const chinese of [null, noindex]) {
    const links = alternateLinksByRoute(contentMap, { pages: { example: { 'zh-CN': chinese, 'en-US': index } } })
    assert.equal(links.has('/example'), false)
    assert.deepEqual(links.get('/en/example'), [
      { hreflang: 'en-US', href: SITE_ORIGIN + '/en/example' },
      { hreflang: 'x-default', href: SITE_ORIGIN + '/en/example' },
    ])
  }
})

test('noindex pages have no language alternates or default', () => {
  const links = alternateLinksByRoute(contentMap, { pages: { example: { 'zh-CN': noindex, 'en-US': noindex } } })
  assert.equal(links.size, 0)
})
