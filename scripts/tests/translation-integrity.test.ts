import { test } from 'node:test'
import assert from 'node:assert/strict'
import { markdownDifference, translationIssue } from '../audit-translations.ts'

test('translation preserves GFM structure and protected nodes', () => {
  const source = '# Start\n\nSee [guide](/guide) and ![image](/a.png)\n\n| Name |\n| --- |\n| Text |\n\n`cmd`'
  assert.equal(markdownDifference(source, source.replace('guide', 'Anleitung').replace('image', 'Bild')), undefined)
  for (const [before, after] of [['Text', 'A | B'], ['See', '1. See'], ['/guide', '/bad'], ['cmd', 'cmd2'], ['Start', '<script>']]) {
    assert.ok(markdownDifference(source, source.replace(before, after)), before)
  }
})

test('dictionary validation distinguishes review from placeholder corruption', () => {
  const key = 'Invoke ⟦0⟧ by passing the name of the file to ⟦1⟧.'
  assert.equal(translationIssue(key, key), 'review unchanged prose')
  assert.equal(translationIssue(key, '⟦1⟧ ⟦0⟧'), undefined)
  assert.equal(translationIssue(key, '⟦1⟧ ⟦1⟧'), 'placeholder mismatch')
  assert.equal(translationIssue(key, '⟦0⟧ ⟦1⟧ ⟦'), 'placeholder mismatch')
  assert.equal(translationIssue(key, '⟦0⟧ ⟦1⟧'), undefined)
})

test('type indexes retain API identifiers on the corresponding links', () => {
  const key = 'Types: ⟦0⟧Agent⟦1⟧ · ⟦2⟧Session⟦3⟧'
  assert.equal(translationIssue(key, 'Tipos: ⟦0⟧Agent⟦1⟧ · ⟦2⟧Session⟦3⟧'), undefined)
  assert.equal(translationIssue(key, 'Tipos: ⟦0⟧Agente⟦1⟧ · ⟦2⟧Session⟦3⟧'), 'API type link mismatch')
  assert.equal(translationIssue(key, 'Tipos: ⟦0⟧Session⟦1⟧ · ⟦2⟧Agent⟦3⟧'), 'API type link mismatch')
  assert.equal(translationIssue('Start an ⟦0⟧agent⟦1⟧', 'Iniciar un ⟦0⟧agente⟦1⟧'), undefined)
})

test('word order may move inline code without moving content between blocks', () => {
  assert.equal(markdownDifference('The `dsh` process calls `run`.', '`run` est appelé par le processus `dsh`.'), undefined)
  assert.notEqual(markdownDifference('Open [settings](/start).', 'Ouvrir les paramètres[](/start).'), undefined)
  assert.notEqual(markdownDifference('The `dsh` process.\n\nRun now.', 'Processus.\n\nLancez `dsh`.'), undefined)
})
