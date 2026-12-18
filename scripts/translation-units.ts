import { readFileSync } from 'node:fs'
import { parseMarkdown } from './projection-model.ts'
import type { Nodes } from 'mdast'
import { transformContextualBody } from './contextual-translation.ts'
import navigation from '../config/navigation.json'
import seo from '../config/seo-metadata.json'
import map from '../config/content-map.json'

export function navigationLabels() {
  const labels = new Map<string,string>()
  function visit(node: { labels?: Record<string,string>, items?: unknown[] }) {
    if (node.labels) labels.set(node.labels['en-US'], node.labels['zh-CN'])
    node.items?.forEach(item => visit(item as typeof node))
  }
  navigation.menus.forEach(visit)
  for (const meta of Object.values(seo.pages)) {
    labels.set(meta['en-US'].title, meta['zh-CN']?.title ?? meta['en-US'].title)
  }
  return labels
}

// Keep Markdown syntax and technical literals outside the translation dictionary.
const literal = /(?:https?:\/\/[^\s<>]+|\\.|&(?:#?\w+);|\b(?:DeepSeek Harness|DeepSeek|DSH|OpenAI|ChatGPT|GitHub|Codex|Slack|Figma|Linear|Sentry|JSON-RPC|JSONL?|STDIO|OAuth|CLI|IDE|TUI|SDK|MCP server|MCP|HTTP|CSV|API key|PEM bundle|CA bundle|AGENTS\.md|SKILL\.md|PLANS\.md|config\.toml|dsh|v?\d+\.\d+(?:\.\d+)*)\b)/g
export function transformBody(body:string, translate:(value:string)=>string, link:(url:string)=>string, aliases = new Set<string>()) {
  const edits: [number,number,string][] = []
  function visit(node:Nodes) {
    const start = node.position!.start.offset!, end = node.position!.end.offset!
    const raw = body.slice(start,end)
    // Preserve deep links that originally depended on GitHub's implicit heading slug.
    if (node.type === 'heading' && aliases.size) {
      const slug = raw.replace(/^#+ +/, '').toLowerCase().replace(/[,()]/g, '').replaceAll(' ', '-')
      if (aliases.has(slug) && !body.includes('id="'+slug+'"')) {
        edits.push([start,start,'<a id="'+slug+'"></a>\n\n'])
        aliases.delete(slug)
      }
    }
    if (node.type === 'link' || node.type === 'definition') {
      const pos = raw.lastIndexOf(node.url)
      if (pos >= 0 && node.url.startsWith('/')) edits.push([start+pos,start+pos+node.url.length,link(node.url)])
    }
    if (node.type === 'text' || node.type === 'image') {
      const text = node.type === 'image' ? raw.match(/^!\[([^\]]*)\]/)?.[1] ?? '' : raw
      const offset = start + (node.type === 'image' ? 2 : 0)
      for (const match of text.matchAll(/[^\r\n]+/g)) {
        const line = match[0].trim()
        const at = offset + match.index + match[0].indexOf(line)
        const tokens:string[] = []
        const key = line.replace(literal, token => '⟦'+(tokens.push(token)-1)+'⟧')
        if (!/\p{L}/u.test(key)) continue
        const result = translate(key)
        if (!result?.trim() || /[\r\n]/.test(result) || String(result.match(/⟦\d+⟧/g)) !== String(key.match(/⟦\d+⟧/g))) throw Error('Invalid translation: '+key)
        edits.push([at,at+line.length,result.replace(/⟦(\d+)⟧/g,(_,i)=>tokens[Number(i)])])
      }
    } else if ('children' in node && !(node.type === 'link' && raw.startsWith('<'))) node.children.forEach(visit)
  }
  visit(parseMarkdown(body))
  let output = '', cursor = 0
  for (const [start,end,value] of edits.sort((a,b)=>a[0]-b[0])) {
    if(start<cursor) throw Error('Overlapping Markdown edits')
    output += body.slice(cursor,start)+value
    cursor=end
  }
  return output+body.slice(cursor)
}

export function transformEnglishBody(
  body: string,
  translate: (text: string, tokens: readonly string[]) => string,
  link: (url: string) => string,
  aliases?: Set<string>,
) {
  return transformContextualBody(body, translate, link, literal, aliases)
}

export function units(
  fragments = new Map<string, Set<string>>(),
  context?: Map<string, readonly string[]>,
): string[] {
  const entries = new Set(navigationLabels().keys())
  for (const target of map.target_pages) {
    const raw = readFileSync('src/content/docs/en'+target.neutral_route+'.md','utf8')
    entries.add(JSON.parse(raw.split('\n')[2].slice(13)))
    transformEnglishBody(raw.slice(raw.indexOf('\n---\n')+5), (key, tokens) => {
      entries.add(key)
      if (tokens.length && context && !context.has(key)) context.set(key, tokens)
      return key
    }, url => {
      const [path, fragment] = url.split('#')
      if (fragment && (path === '' || path.startsWith('/en/'))) {
        const route = path === '' ? target.neutral_route : path.slice(3)
        if (!fragments.has(route)) fragments.set(route, new Set())
        fragments.get(route)!.add(fragment)
      }
      return url
    })
  }
  return [...entries]
}
