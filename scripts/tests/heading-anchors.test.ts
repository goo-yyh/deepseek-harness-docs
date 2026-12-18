import assert from 'node:assert/strict'
import test from 'node:test'
import { createMarkdownProcessor } from '@astrojs/markdown-remark'
import rehypeHeadingAnchors from '../../src/integrations/rehype-heading-anchors.mjs'

test('keeps explicit source anchors and gives the outline unique nonempty targets', async () => {
  const renderer = await createMarkdownProcessor({ syntaxHighlight: false, rehypePlugins: [rehypeHeadingAnchors] })
  const result = await renderer.render([
    '<a id="api"></a>',
    '## API',
    '### `{}`',
    '## API heading',
    '### Section',
    '## 接口',
  ].join('\n\n'))
  assert.match(result.code, /<a id="api"><\/a>/)
  assert.match(result.code, /<h3 id="section-2"><code>\{\}<\/code><\/h3>/)
  const slugs = result.metadata.headings.map(heading => heading.slug)
  assert.deepEqual(slugs, ['api-heading-2', 'section-2', 'api-heading', 'section', '接口'])
  assert.deepEqual([...result.code.matchAll(/<h\d id="([^"]+)"/g)].map(match => match[1]), slugs)
})
