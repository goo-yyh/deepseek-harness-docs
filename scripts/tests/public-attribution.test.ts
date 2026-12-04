import assert from 'node:assert/strict'
import test from 'node:test'
import { hasForbiddenPublicAttribution } from '../public-attribution.ts'

test('allows source terminology but rejects attribution markup and metadata', () => {
  assert.equal(hasForbiddenPublicAttribution('---\ntitle: Example\n---\n\nThe `source-attribution` option is available.\n'), false)
  assert.equal(hasForbiddenPublicAttribution('---\ntitle: Example\n---\n\n<div class="source-attribution">Source</div>\n'), true)
  assert.equal(hasForbiddenPublicAttribution('---\nhead: isBasedOn\n---\n\nText\n'), true)
  assert.equal(hasForbiddenPublicAttribution('---\ntitle: Example\n---\n\n```html\n<div class="source-attribution">\n```\n'), false)
})
