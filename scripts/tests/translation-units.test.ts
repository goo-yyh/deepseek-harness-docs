import assert from 'node:assert/strict'
import test from 'node:test'
import { transformBody, transformEnglishBody } from '../translation-units.ts'

test('localize prose, alt and links without changing technical literals', () => {
  const source = '## DeepSeek Harness\n\n[Read CLI](/en/start#run) `Read` ![Read](/assets/a.png)\n\n~~~sh\nRead\n~~~'
  const result = transformBody(source, text => text.replace('Read','Lire'), url => url.replace('/en/', '/fr/'))
  assert.equal(result, source.replace('[Read CLI](/en/', '[Lire CLI](/fr/').replace('![Read]', '![Lire]'))
})

test('preserve dsh package suffixes inside Markdown links', () => {
  const source = 'See [dsh-client-modules](/en/start).'
  assert.throws(() => transformEnglishBody(source, key => key.replace('-client-modules', '-Client-Module'), url => url),
    /Invalid translation/)
  assert.equal(transformEnglishBody(source, key => key.replace('See', 'Siehe'), url => url),
    'Siehe [dsh-client-modules](/en/start).')
})

test('reject missing or reordered protected literals', () => {
  assert.throws(() => transformBody('Use GitHub and MCP', () => '⟦1⟧ ⟦0⟧', url => url), /Invalid translation/)
})

test('translate a full line with inline code and link label as one unit', () => {
  const source = 'The `dsh` process uses the [model configuration guide](/en/start/models).'
  const result = transformEnglishBody(source, unit => {
    assert.equal(unit, 'The ⟦0⟧ process uses the ⟦1⟧model configuration guide⟦2⟧.')
    return 'La ⟦1⟧guía de configuración de modelos⟦2⟧ se usa en el proceso ⟦0⟧.'
  }, url => url.replace('/en/', '/es/'))
  assert.equal(result, 'La [guía de configuración de modelos](/es/start/models) se usa en el proceso `dsh`.')
})

test('keep the original heading anchor for a same-page link', () => {
  const source = 'See [details](#initiating-agent).\n\n## Initiating Agent'
  const fragments = new Set<string>()
  transformEnglishBody(source, key => key, url => {
    if (url.startsWith('#')) fragments.add(url.slice(1))
    return url
  })
  const actual = transformEnglishBody(source, key => key.replace('Initiating Agent', 'Agent initiateur'), url => url, fragments)
  assert.equal(actual, 'See [details](#initiating-agent).\n\n<a id="initiating-agent"></a>\n\n## Agent initiateur')
})
