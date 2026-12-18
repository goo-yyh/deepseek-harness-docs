/** Report segment drift without changing ownership or projection inputs. */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ignoresUpstreamDiff, type ContentMap, type SegmentInventory, type SourceSegment } from './projection-model.ts'

const key = (segment: SourceSegment) => `${segment.locale}:${segment.segment_id}`

export function reportProjectionDrift(before: SegmentInventory, after: SegmentInventory, map: ContentMap) {
  const oldByKey = new Map(before.segments.map(segment => [key(segment), segment]))
  const newByKey = new Map(after.segments.map(segment => [key(segment), segment]))
  const owners = new Map(map.target_pages.filter(page => !ignoresUpstreamDiff(page))
    .flatMap(page => page.segments.map(id => [id, page.neutral_route] as const)))
  const describe = (segment: SourceSegment) => ({
    segment_id: segment.segment_id,
    locale: segment.locale,
    source_path: segment.source_path,
    kind: segment.kind,
    heading: segment.heading,
    raw_sha256: segment.raw_sha256,
    previous_owner: owners.get(segment.segment_id) ?? null,
  })
  const added = after.segments.filter(segment => !oldByKey.has(key(segment)))
  const removed = before.segments.filter(segment => !newByKey.has(key(segment)))
  const changed = after.segments.flatMap((segment) => {
    const old = oldByKey.get(key(segment))
    if (!old || old.raw_sha256 === segment.raw_sha256) return []
    const possibleMoves = after.segments.filter(candidate => candidate.locale === old.locale
      && candidate.source_page_id === old.source_page_id && candidate.raw_sha256 === old.raw_sha256
      && candidate.segment_id !== old.segment_id).map(candidate => candidate.segment_id)
    return [{ before: describe(old), after: describe(segment), possible_unchanged_moves: possibleMoves }]
  })
  return {
    schema_version: 1,
    status: 'review_required',
    baseline_commit: before.upstream_commit,
    upstream_commit: after.upstream_commit,
    counts: { added: added.length, removed: removed.length, changed: changed.length },
    added: added.map(describe),
    removed: removed.map(describe),
    changed,
  }
}

function main() {
  const [beforePath, afterPath, mapPath, outputPath, ...extra] = process.argv.slice(2)
  if (!beforePath || !afterPath || !mapPath || !outputPath || extra.length) {
    throw new Error('Usage: tsx scripts/report-projection-drift.ts <before.json> <after.json> <content-map.json> <report.json>')
  }
  const read = <T>(path: string) => JSON.parse(readFileSync(resolve(path), 'utf8')) as T
  const report = reportProjectionDrift(read(beforePath), read(afterPath), read(mapPath))
  writeFileSync(resolve(outputPath), `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' })
  console.log(`projection drift: ${report.counts.added} added, ${report.counts.removed} removed, ${report.counts.changed} changed; review required.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main()
