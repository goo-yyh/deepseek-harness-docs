import type { Nodes } from 'mdast'
import { parseMarkdown } from './projection-model.ts'

export const placeholderPattern = /⟦\d+⟧/g

export function samePlaceholders(source: string, translated: string) {
  const placeholders = (value: string) => (value.match(/⟦\d+⟧|[⟦⟧]/g) ?? []).sort().join(',')
  return placeholders(source) === placeholders(translated)
}

// In a generated type index the link label is the API identifier. Binding it
// to its two markers also catches a label swapped onto another type's URL.
export function preservesTypeLinks(source: string, translated: string) {
  if (!source.startsWith('Types: ')) return true
  const links = source.match(/⟦\d+⟧[A-Za-z_]\w*⟦\d+⟧/g) ?? []
  return links.every(link => translated.includes(link))
}

// Existing dictionary keys protect the "dsh" prefix separately from the
// package suffix. Keep both parts together without invalidating those keys.
export function preservesPackages(source: string, translated: string, tokens: readonly string[]) {
  for (const match of source.matchAll(/⟦(\d+)⟧-[a-z0-9]+(?:-[a-z0-9]+)*/g)) {
    if (tokens[Number(match[1])] === 'dsh' && !translated.includes(match[0])) return false
  }
  return true
}

interface Span { start: number; end: number }
interface Edit extends Span { text: string }

const span = (node: Nodes): Span => ({
  start: node.position!.start.offset!,
  end: node.position!.end.offset!,
})

/** Translate each visible line in its inline Markdown context. */
export function transformContextualBody(
  body: string,
  translate: (text: string, tokens: readonly string[]) => string,
  localizeLink: (url: string) => string,
  literals: RegExp,
  aliases = new Set<string>(),
) {
  const edits: Edit[] = []
  const links: Edit[] = []

  function collectLinks(node: Nodes) {
    if ((node.type === 'link' || node.type === 'definition') && /^[\/#]/.test(node.url)) {
      const { start, end } = span(node)
      const offset = body.slice(start, end).lastIndexOf(node.url)
      if (offset >= 0) links.push({ start: start + offset, end: start + offset + node.url.length, text: localizeLink(node.url) })
    }
    if ('children' in node) node.children.forEach(collectLinks)
  }

  function translateInline(node: Nodes) {
    if (!('children' in node) || !node.children.length) return
    const visible: Span[] = []
    function findVisible(inline: Nodes) {
      const { start, end } = span(inline)
      if (inline.type === 'text') {
        visible.push({ start, end })
      } else if (inline.type === 'image') {
        const label = body.slice(start, end).match(/^!\[((?:[^\\\]]|\\.)*)\]/)?.[1]
        if (label) visible.push({ start: start + 2, end: start + 2 + label.length })
      } else if ('children' in inline && !(inline.type === 'link' && body[start] === '<')) {
        inline.children.forEach(findVisible)
      }
    }
    node.children.forEach(findVisible)
    const start = span(node.children[0]).start
    const end = span(node.children[node.children.length - 1]).end

    for (const line of body.slice(start, end).matchAll(/[^\r\n]+/g)) {
      const trimmed = line[0].trim()
      if (!trimmed) continue
      // Leave the blockquote marker on a continued source line outside the unit.
      const prefix = trimmed.match(/^(?:>\s*)+/)?.[0] ?? ''
      const left = start + line.index + line[0].indexOf(trimmed) + prefix.length
      const right = left + trimmed.length - prefix.length
      if (left >= right) continue
      const tokens: string[] = []
      function protect(value: string) {
        return '⟦' + (tokens.push(value) - 1) + '⟧'
      }
      function protectSyntax(from: number, to: number) {
        if (from >= to) return ''
        let raw = ''
        let cursor = from
        for (const link of links) {
          if (link.start < from || link.end > to) continue
          raw += body.slice(cursor, link.start) + link.text
          cursor = link.end
        }
        return protect(raw + body.slice(cursor, to))
      }

      let source = ''
      let cursor = left
      for (const range of visible) {
        const from = Math.max(left, range.start)
        const to = Math.min(right, range.end)
        if (from >= to) continue
        source += protectSyntax(cursor, from) + body.slice(from, to).replace(literals, protect)
        cursor = to
      }
      source += protectSyntax(cursor, right)
      if (!/\p{L}/u.test(source)) continue

      const translated = translate(source, tokens)
      if (!translated?.trim() || /[\r\n]/.test(translated) || !samePlaceholders(source, translated) ||
          !preservesTypeLinks(source, translated) || !preservesPackages(source, translated, tokens)) {
        throw new Error('Invalid translation: ' + source)
      }
      edits.push({ start: left, end: right, text: translated.replace(placeholderPattern, token => tokens[Number(token.slice(1, -1))]) })
    }
  }

  function visit(node: Nodes) {
    if (node.type === 'heading') {
      const { start, end } = span(node)
      const slug = body.slice(start, end).replace(/^#+ +/, '').toLowerCase().replace(/[,()]/g, '').replaceAll(' ', '-')
      if (aliases.has(slug) && !body.includes('id="' + slug + '"')) {
        edits.push({ start, end: start, text: '<a id="' + slug + '"></a>\n\n' })
        aliases.delete(slug)
      }
    }
    if (node.type === 'heading' || node.type === 'paragraph' || node.type === 'tableCell') {
      translateInline(node)
    } else if ('children' in node) {
      node.children.forEach(visit)
    }
  }

  const tree = parseMarkdown(body)
  collectLinks(tree)
  visit(tree)
  for (const link of links) {
    if (!edits.some(edit => edit.start <= link.start && edit.end >= link.end)) edits.push(link)
  }
  let output = ''
  let cursor = 0
  for (const edit of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (edit.start < cursor) throw new Error('Overlapping Markdown edits')
    output += body.slice(cursor, edit.start) + edit.text
    cursor = edit.end
  }
  return output + body.slice(cursor)
}
