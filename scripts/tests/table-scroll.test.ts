import assert from 'node:assert/strict'
import test from 'node:test'
import rehypeTableScroll from '../../src/integrations/rehype-table-scroll.mjs'
import { updateScrollRegion } from '../../src/integrations/table-scroll.ts'

test('wraps tables without changing their semantic contents and localizes the scroll region', () => {
  const table = { type: 'element', tagName: 'table', properties: {}, children: [{ type: 'element', tagName: 'thead', children: [] }] }
  const tree: any = { type: 'root', children: [table] }
  rehypeTableScroll()(tree, { data: { astro: { frontmatter: { head: [{ attrs: { property: 'og:locale', content: 'en_US' } }] } } } })
  const wrapper = tree.children[0]
  assert.equal(wrapper.tagName, 'div')
  assert.equal(wrapper.properties.role, 'region')
  assert.equal(wrapper.properties.tabIndex, 0)
  assert.equal(wrapper.properties.ariaLabel, 'Scrollable table')
  assert.equal(wrapper.properties['data-scroll-label'], 'Scrollable table')
  assert.equal(wrapper.children[0], table)
  const chinese: any = { type: 'root', children: [table] }
  rehypeTableScroll()(chinese, { data: { astro: { frontmatter: {} } } })
  assert.equal(chinese.children[0].properties.ariaLabel, '可横向滚动的表格')
})

test('only overflowing tables remain keyboard-focusable and named', () => {
  const attrs = new Map<string, string>()
  const region = {
    scrollWidth: 500,
    clientWidth: 300,
    dataset: { scrollLabel: 'Scrollable table' },
    setAttribute: (name: string, value: string) => attrs.set(name, value),
    removeAttribute: (name: string) => attrs.delete(name),
  } as unknown as HTMLElement
  updateScrollRegion(region)
  assert.equal(attrs.get('tabindex'), '0')
  assert.equal(attrs.get('aria-label'), 'Scrollable table')
  Object.defineProperty(region, 'clientWidth', { value: 500 })
  updateScrollRegion(region)
  assert.equal(attrs.has('tabindex'), false)
  assert.equal(attrs.has('aria-label'), false)
  assert.equal(attrs.has('role'), false)
})
