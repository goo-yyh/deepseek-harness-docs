import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nodes } from 'mdast'
import { parseMarkdown } from './projection-model.ts'
import { transformEnglishBody } from './translation-units.ts'
import { preservesTypeLinks, samePlaceholders } from './contextual-translation.ts'
import map from '../config/content-map.json'

// Compare on neutral URLs before local route rewriting and heading alias insertion.
// Keep GFM alignment, list numbering, checkboxes, raw HTML, references and code.
function skeleton(markdown: string) {
  const rows: string[] = []
  function hasVisibleContent(node: Nodes): boolean {
    if (node.type === 'text' || node.type === 'inlineCode' || node.type === 'html') return !!node.value.trim()
    if (node.type === 'image' || node.type === 'imageReference') return true
    return 'children' in node && node.children.some(hasVisibleContent)
  }
  function inline(node: Nodes): string | undefined {
    const { position, ...data } = node
    if (data.type === 'text') return undefined
    if (data.type === 'image' || data.type === 'imageReference') data.alt = data.alt?.trim() ? 'present' : ''
    if ('children' in data) {
      const { children, ...properties } = data
      const hasLabel = (node.type === 'link' || node.type === 'linkReference') && hasVisibleContent(node)
      return JSON.stringify([properties, children.map(inline).filter(Boolean).sort(), hasLabel])
    }
    return JSON.stringify(data)
  }

  function visit(node: Nodes) {
    const { position, ...data } = node
    if ('children' in data) {
      const { children, ...properties } = data
      if (node.type === 'heading' || node.type === 'paragraph' || node.type === 'tableCell') {
        // Technical spans may move within a sentence as the language changes word order.
        rows.push(JSON.stringify([position?.start.line, properties, children.map(inline).filter(Boolean).sort()]))
      } else {
        rows.push(JSON.stringify([position?.start.line, properties, children.length]))
        children.forEach(visit)
      }
    } else {
      rows.push(JSON.stringify([position?.start.line, data]))
    }
  }
  visit(parseMarkdown(markdown))
  return rows
}

export function markdownDifference(source: string, translated: string) {
  const expected = skeleton(source)
  const actual = skeleton(translated)
  const mismatch = expected.findIndex((row, i) => row !== actual[i])
  if (mismatch !== -1) return [expected[mismatch], actual[mismatch]].map(row => row?.slice(0, 180)).join(' → ')
  if (actual.length !== expected.length) return 'Unexpected Markdown nodes'
}

export function translationIssue(key: string, value: unknown) {
  if (typeof value !== 'string' || !value.trim() || /[\r\n\u200B\u2060\uFEFF]/.test(value)) return 'invalid line'
  if (!samePlaceholders(key, value)) return 'placeholder mismatch'
  if (!preservesTypeLinks(key, value)) return 'API type link mismatch'
  if (value.trim().toLowerCase() === key.trim().toLowerCase() &&
      (key.match(/\b[a-z]{2,}\b/gi)?.length ?? 0) >= 7) return 'review unchanged prose'
}

// Partial dictionaries are audited in memory only. Missing entries remain English
// to expose interactions with neighboring Markdown while workers are still running.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const inputs = readdirSync('translations').filter(name => name.endsWith('.json')).sort().map(name => {
    const dictionary: Record<string, string> = JSON.parse(readFileSync(resolve('translations', name), 'utf8'))
    for (const [key, value] of Object.entries(dictionary)) {
      const issue = translationIssue(key, value)
      if (issue) {
        console.warn(name, issue, JSON.stringify(key.slice(0, 140)))
        if (!issue.startsWith('review')) process.exitCode = 1
      }
    }
    return { name, dictionary }
  })
  for (const { neutral_route } of map.target_pages) {
    const raw = readFileSync('src/content/docs/en' + neutral_route + '.md', 'utf8')
    const body = raw.slice(raw.indexOf('\n---\n') + 5)
    const keys = new Set<string>()
    transformEnglishBody(body, key => { keys.add(key); return key }, url => url)
    for (const { name, dictionary } of inputs) {
      if (![...keys].some(key => Object.hasOwn(dictionary, key))) continue
      try {
        const projected = transformEnglishBody(body, key => Object.hasOwn(dictionary, key) ? dictionary[key] : key, url => url)
        const difference = markdownDifference(body, projected)
        if (difference) throw new Error(difference)
      } catch (error) {
        console.error(name, neutral_route, String(error))
        process.exitCode = 1
      }
    }
  }
  console.log('Checked', inputs.length, 'dictionary snapshots against', map.target_pages.length, 'English pages')
}
