import assert from 'node:assert/strict'
import test from 'node:test'
import { reportProjectionDrift } from '../report-projection-drift.ts'
import type { ContentMap, SegmentInventory, SourceSegment } from '../projection-model.ts'

const segment = (id: string, hash: string, heading: string): SourceSegment => ({
  segment_id: id, source_page_id: 'guide', locale: 'en-US', content_locale: 'en-US',
  source_path: 'docs/guide.md', source_blob: 'blob', source_sha256: 'source', kind: 'section',
  ordinal: 1, heading, heading_path: [heading], start_offset: 0, end_offset: 1,
  raw_sha256: hash, visible_text_sha256: hash, visible_characters: 1,
})
const inventory = (commit: string, segments: SourceSegment[]): SegmentInventory => ({
  schema_version: 1, upstream_commit: commit, source_page_count: 1,
  locale_page_counts: { 'zh-CN': 0, 'en-US': 1 }, segment_counts: { 'zh-CN': 0, 'en-US': segments.length }, segments,
})

test('flags ordinal reuse and suggests unchanged candidates without assigning an owner', () => {
  const before = inventory('old', [segment('guide#section-001', 'hash-a', 'A')])
  const after = inventory('new', [segment('guide#section-001', 'hash-b', 'B'), segment('guide#section-002', 'hash-a', 'A')])
  const map: ContentMap = { schema_version: 1, upstream_commit: 'old', target_pages: [{
    page_id: 'one', neutral_route: '/one', kind: 'topic', menu_id: 'start', order: 1,
    segments: ['guide#section-001'], source_page_ids: ['guide'], legacy_routes: [], indexing: 'index',
  }] }
  const report = reportProjectionDrift(before, after, map)
  assert.equal(report.status, 'review_required')
  assert.deepEqual(report.counts, { added: 1, removed: 0, changed: 1 })
  assert.deepEqual(report.changed[0]?.possible_unchanged_moves, ['guide#section-002'])
  assert.equal(report.added[0]?.previous_owner, null)
  assert.equal(report.changed[0]?.before.previous_owner, '/one')
})
