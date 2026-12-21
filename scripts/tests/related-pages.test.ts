import assert from 'node:assert/strict'
import { test } from 'node:test'
import contentMap from '../../config/content-map.json'
import { buildRelatedRoutes, relatedLinks } from '../related-pages.ts'

test('high-traffic pages connect to the reviewed topics in reading order', () => {
  const related = buildRelatedRoutes(contentMap.target_pages)
  assert.deepEqual(related.get('/runtime/workspace'), ['/start/web-ui', '/runtime/session', '/concepts/api-gateway'])
  assert.deepEqual(related.get('/start/desktop'), ['/runtime/workspace', '/start/computer-use', '/start/plugin-market'])
  assert.deepEqual(related.get('/runtime/tools'), ['/build/tool', '/api/catalogs/tool-catalog', '/runtime/approval'])
  assert.equal(related.has('/versions'), false)
})

test('unknown, repeated, self and excluded related pages fail closed', () => {
  const page = { page_id: 'a', neutral_route: '/a', indexing: 'index' }
  const target = { page_id: 'b', neutral_route: '/b', indexing: 'index' }
  const resolve = (ids: string[], b = target) => buildRelatedRoutes([{ ...page, related_page_ids: ids }, b])
  for (const ids of [['missing'], ['b', 'b'], ['a']]) assert.throws(() => resolve(ids), /Invalid related/)
  assert.throws(() => resolve(['b'], { ...target, indexing: 'noindex' }), /Invalid related/)
  assert.deepEqual(resolve(['b'], { ...target, neutral_route: '/moved' }).get('/a'), ['/moved'])
})

test('related labels follow the localized sidebar even when the manifest order differs', () => {
  const sidebar = [{
    type: 'group' as const, label: '入門', entries: [
      { type: 'link' as const, href: '/zh-TW/start', label: '概覽' },
      { type: 'group' as const, label: '設定', entries: [
        { type: 'link' as const, href: '/zh-TW/start/models', label: '模型' },
      ] },
    ],
  }]
  assert.deepEqual(relatedLinks(sidebar, ['/zh-TW/start/models', '/zh-TW/start']), [
    { href: '/zh-TW/start/models', group: '設定', label: '模型' },
    { href: '/zh-TW/start', group: '入門', label: '概覽' },
  ])
  assert.throws(() => relatedLinks(sidebar, ['/zh-tw/start']), /Missing localized/)
})
