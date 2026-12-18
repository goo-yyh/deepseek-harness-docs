import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readJson } from '../projection-model.ts'

const { redirects } = readJson<{ redirects: Array<{ source: string; destination: string }> }>('config/redirects.json')
const destinations = new Map(redirects.map(rule => [rule.source, rule.destination]))

test('previous Japanese and Korean docs retain the same topic as the English migration', () => {
  // The original four-language release had 83 routes per locale, including the home page.
  for (const prefix of ['/ja', '/ko']) {
    const legacy = redirects.filter(({ source }) => source.startsWith(prefix + '/')
      && /^\/(?:$|(?:guide|develop|reference)\/)/.test(source.slice(prefix.length)))
    assert.ok(new Set(legacy.map(rule => rule.source.replace(/\/$/, ''))).size >= 83)
    for (const { source, destination } of legacy) {
      const english = destinations.get('/en' + source.slice(prefix.length))
      assert.ok(english && english.startsWith('/en/'), source)
      assert.equal(destination, prefix + english.slice(3), source)
    }
    assert.equal(destinations.get(prefix + '/reference/cordis-api/events'), prefix + '/api/cordis/events')
    assert.equal(destinations.get(prefix + '/reference/subsystems/workflow'), prefix + '/runtime/subagent')
  }
})

test('legacy directories and language roots accept both trailing-slash forms', () => {
  for (const { source, destination } of redirects) {
    if (source !== '/' && source.endsWith('/')) {
      assert.equal(destinations.get(source.slice(0, -1)), destination, source)
    }
  }
})
