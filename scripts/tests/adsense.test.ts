import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { adConfig, client } from '../../src/integrations/adsense.ts'
import { SITE_ORIGIN } from '../projection-model.ts'
import copy from '../../config/site-info.json'
import locales from '../../config/docs-locales.json'

const enabled = { VERCEL_ENV: 'production', ADSENSE_ENABLED: 'true', ADSENSE_SLOT: '1234567890' }

test('AdSense verification is production-only and independent of ad delivery', () => {
  assert.equal(readFileSync('public/ads.txt', 'utf8').trim(), 'google.com, ' + client.slice(3) + ', DIRECT, f08c47fec0942fa0')
  for (const env of ['preview', 'development', undefined]) {
    assert.deepEqual(adConfig(true, { ...enabled, VERCEL_ENV: env }), { verify: false, slot: undefined })
  }
  assert.deepEqual(adConfig(false, enabled), { verify: false, slot: undefined })
  assert.deepEqual(adConfig(true, { VERCEL_ENV: 'production' }), { verify: true, slot: undefined })
  assert.throws(() => adConfig(true, { ...enabled, ADSENSE_SLOT: '' }), /ADSENSE_SLOT/)
  assert.equal(adConfig(true, enabled).slot, enabled.ADSENSE_SLOT)
})

test('even a production artifact cannot load ads off origin, in QA or on short pages', () => {
  const source = readFileSync('src/components/DocumentAd.astro', 'utf8').match(/<script [^>]*>([\s\S]*?)<\/script>/)![1]
  function render(origin: string, height = 1600, webdriver = false, userAgent = '') {
    const scripts: any[] = []
    const units: any[] = []
    const parentElement = {
      append: (unit: unknown) => units.push(unit),
      previousElementSibling: { classList: { contains: (name: string) => name === 'sl-markdown-content' }, offsetHeight: height },
    }
    const document = {
      currentScript: { parentElement }, createElement: () => ({ style: {}, dataset: {} }),
      head: { append: (script: unknown) => scripts.push(script) },
    }
    runInNewContext(source, {
      client, origin: SITE_ORIGIN, slot: enabled.ADSENSE_SLOT, location: { origin },
      document, window: {}, navigator: { webdriver, userAgent }, innerHeight: 800,
    })
    return { scripts, units }
  }
  for (const result of [render('http://localhost:5173'), render('http://127.0.0.1:4173'),
    render('https://example.vercel.app'), render(SITE_ORIGIN + '.example.org'), render(SITE_ORIGIN, 1599),
    render(SITE_ORIGIN, 1600, true), render(SITE_ORIGIN, 1600, false, 'HeadlessChrome')]) {
    assert.deepEqual(result, { scripts: [], units: [] })
  }
  const { scripts, units } = render(SITE_ORIGIN)
  assert.equal(scripts.length, 1)
  assert.equal(scripts[0].src, 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + client)
  assert.equal(units.length, 1)
  assert.equal(units[0].dataset.adSlot, enabled.ADSENSE_SLOT)
})

test('all site notices have complete localized text and privacy disclosures', () => {
  for (const lang of ['zh-CN', 'en-US', ...locales.map(item => item.locale)]) {
    const labels = copy[lang as keyof typeof copy]
    assert.deepEqual(Object.keys(labels), Object.keys(copy['en-US']))
    assert.ok(Object.values(labels).every(label => label.trim()))
    assert.match(labels.advertising, /Google AdSense/)
    assert.match(labels.analytics, /Vercel Web Analytics/)
  }
})
