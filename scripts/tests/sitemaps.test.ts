import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { recordChanges, validDate, verifiedDates } from '../page-modifications.ts'
import { readSitemaps, renderSitemaps } from '../sitemaps.ts'
import { SITE_ORIGIN, sha256 } from '../projection-model.ts'

const pages = [
  { locale: 'zh-CN', route: '/start', metadata: { indexability: 'index' } },
  { locale: 'en-US', route: '/en/start', metadata: { indexability: 'index' } },
  { locale: 'zh-TW', route: '/zh-TW/start', metadata: { indexability: 'index' } },
  { locale: 'en-US', route: '/en/versions', metadata: { indexability: 'noindex' } },
]
const visible = pages.slice(0, 3)
const alternates = visible.map(p => ({ hreflang: p.locale, href: SITE_ORIGIN + p.route }))
const links = new Map(visible.map(p => [p.route, alternates]))
const dates = new Map(visible.map(p => [p.route, '2026-12-18']))

test('dates stay local to the changed page and locale across rebuilds, additions and removals', () => {
  const digests = new Map(visible.map(p => [p.route, sha256(p.route)]))
  const baseline = recordChanges(digests, {}, '2026-12-18')
  assert.deepEqual(recordChanges(digests, baseline, '2026-12-19'), baseline)
  digests.set('/en/start', sha256('edited'))
  digests.delete('/zh-TW/start')
  digests.set('/fr/start', sha256('translated'))
  assert.throws(() => verifiedDates(digests, baseline), /Stale lastmod/)
  const next = recordChanges(digests, baseline, '2026-12-20')
  assert.deepEqual(Object.fromEntries(verifiedDates(digests, next)), {
    '/start': '2026-12-18', '/en/start': '2026-12-20', '/fr/start': '2026-12-20',
  })
  assert(!('/zh-TW/start' in next))
  assert.throws(() => recordChanges(digests, next, '2026-12-19'), /newer/)
  assert(!validDate('2026-02-29'))
  assert(!validDate('2026-12-31T18:30:00Z'))
})

test('the root lists locale files, each canonical appears once, with alternate links and a date', () => {
  const files = renderSitemaps(pages, links, dates)
  assert.equal(files.size, 4)
  for (const { locale, route } of visible) {
    const file = 'sitemap-' + locale + '.xml'
    assert.ok(files.get('sitemap.xml')!.includes('<loc>' + SITE_ORIGIN + '/' + file + '</loc>'))
    const xml = files.get(file)!
    assert.equal(xml.match(/<loc>/g)?.length, 1)
    assert.ok(xml.includes('<loc>' + SITE_ORIGIN + route + '</loc>'))
    assert.equal(xml.match(/<xhtml:link /g)?.length, 3)
    assert.match(xml, /<\/loc>\s*<lastmod>2026-12-18<\/lastmod>\s*<xhtml:link /)
    assert(!xml.includes('/versions'))
  }
  assert.throws(() => renderSitemaps([...pages, pages[0]], links, dates), /duplicate/)
  assert.throws(() => renderSitemaps(pages, links, new Map()), /Missing/)
})

test('a changed index, wrong child, missing file or stale language blocks verification', t => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-sitemaps-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const files = renderSitemaps(pages, links, dates)
  const reset = () => { for (const [name, xml] of files) writeFileSync(join(dir, name), xml) }
  reset()
  const entries = readSitemaps(dir, files).entries
  assert.equal(entries.match(/<loc>/g)?.length, 3)
  assert(!entries.includes('.xml</loc>'))
  writeFileSync(join(dir, 'sitemap.xml'), files.get('sitemap.xml')!.replace(SITE_ORIGIN, 'https://example.org'))
  assert.throws(() => readSitemaps(dir, files), /Invalid or stale/)
  reset()
  writeFileSync(join(dir, 'sitemap-en-US.xml'), files.get('sitemap-zh-TW.xml')!)
  assert.throws(() => readSitemaps(dir, files), /Invalid or stale/)
  rmSync(join(dir, 'sitemap-en-US.xml'))
  assert.throws(() => readSitemaps(dir, files), /ENOENT/)
  reset()
  writeFileSync(join(dir, 'sitemap-ja.xml'), '<urlset/>')
  assert.throws(() => readSitemaps(dir, files), /active languages/)
})
