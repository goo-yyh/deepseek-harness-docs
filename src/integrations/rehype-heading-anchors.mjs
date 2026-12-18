import { rehypeHeadingIds } from '@astrojs/markdown-remark'

/** Reserve explicit source anchors before Starlight builds its outline. */
export default function rehypeHeadingAnchors() {
  const assignIds = rehypeHeadingIds()
  return (tree, file) => {
    assignIds(tree, file)
    const anchors = new Set()
    const headings = []
    function collect(node) {
      // At this stage inline HTML is still raw, including standalone <a id> markers.
      if (node.type === 'raw') {
        for (const match of node.value.matchAll(/<a\s+id=["']([^"']+)["']\s*>/gi)) anchors.add(match[1])
      }
      if (node.type === 'element' && /^h[1-6]$/.test(node.tagName)) headings.push(node)
      node.children?.forEach(collect)
    }
    collect(tree)
    const reserved = new Set([...anchors, ...headings.map(node => node.properties.id)])
    for (const heading of headings) {
      const id = heading.properties.id
      if (id && !anchors.has(id)) continue
      // Punctuation-only headings (such as `{}`) have an empty GitHub slug.
      const base = id ? `${id}-heading` : 'section'
      let candidate = base
      for (let n = 2; reserved.has(candidate); n++) candidate = `${base}-${n}`
      heading.properties.id = candidate
      reserved.add(candidate)
    }
    // Astro's subsequent heading pass retains these IDs and records them for the outline.
  }
}
