/** Keep semantic tables intact while providing a keyboard-scrollable surface. */
export default function rehypeTableScroll() {
  return (tree, file) => {
    const head = file.data?.astro?.frontmatter?.head
    const english = Array.isArray(head)
      ? head.some(entry => entry?.attrs?.property === 'og:locale' && entry.attrs.content === 'en_US')
      : /(?:^|\/)en\//.test((file.path ?? '').replaceAll('\\', '/'))
    const label = english ? 'Scrollable table' : '可横向滚动的表格'

    function visit(node) {
      if (!Array.isArray(node.children)) return
      node.children = node.children.map((child) => {
        if (child.type === 'element' && child.tagName === 'table') {
          return {
            type: 'element',
            tagName: 'div',
            properties: { className: ['docs-table-scroll'], role: 'region', tabIndex: 0, ariaLabel: label, 'data-scroll-label': label },
            children: [child],
          }
        }
        visit(child)
        return child
      })
    }
    visit(tree)
  }
}
