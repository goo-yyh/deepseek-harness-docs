import { parseMarkdown } from './projection-model.ts'

/** Detect generated attribution markup and metadata without rejecting source prose. */
export function hasForbiddenPublicAttribution(markdown: string): boolean {
  const frontmatter = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(markdown)?.[0] ?? ''
  if (/isBasedOn|(?:\\?"|\b)citation(?:\\?"|\b)/.test(frontmatter)) return true
  const tree = parseMarkdown(markdown.slice(frontmatter.length))
  function visit(node: any): boolean {
    if (node.type === 'html' && /\bdata-source-commit\s*=|\bclass\s*=\s*["'][^"']*\bsource-attribution\b/i.test(node.value)) return true
    return Array.isArray(node.children) && node.children.some(visit)
  }
  return visit(tree)
}
